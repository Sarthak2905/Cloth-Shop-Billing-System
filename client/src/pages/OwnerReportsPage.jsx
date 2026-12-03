import { useCallback, useEffect, useState } from 'react'
import FormField from '../components/FormField'
import { inputClass, primaryButton, secondaryButton } from '../components/styles'
import { getAccountConfig, getBalance, getCashBook, getGst, getProfitLoss, saveAccountConfig } from '../owner/accountsApi'
import { categoryLabel, defaultPeriodValue, rupeesToPaise } from '../owner/expenseUtils'
import { rupees } from '../owner/format'
import { reportRange, reportRows, saveTextFile, toCsv } from '../owner/reportUtils'

const Row = ({ label, value, strong }) => (
    <div className={`flex justify-between py-1 ${strong ? 'border-t border-slate-200 font-bold' : ''}`}>
        <span>{label}</span>
        <span>{value}</span>
    </div>
)

const SOURCE = { sales: 'Sales', expenses: 'Expenses', purchases: 'Stock purchases', suppliers: 'Supplier payments', loans: 'Loan payments', 'old udhari': 'Old udhari received' }

export default function OwnerReportsPage() {
    const [period, setPeriod] = useState('month')
    const [value, setValue] = useState(() => defaultPeriodValue('month'))
    const [data, setData] = useState(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [cfg, setCfg] = useState({ date: '', cash: '', bank: '' })
    const [cfgError, setCfgError] = useState('')

    const load = useCallback(async () => {
        if (!value) return
        setLoading(true)
        setError('')
        try {
            const range = reportRange(period, value)
            const [pl, gst, book, balance] = await Promise.all([getProfitLoss(range), getGst(range), getCashBook(range), getBalance()])
            setData({ range, pl, gst, book, balance })
        } catch (err) {
            setError(err.message || 'Could not load the report')
        } finally {
            setLoading(false)
        }
    }, [period, value])
    useEffect(() => {
        load()
    }, [load])

    function changePeriod(next) {
        setPeriod(next)
        setValue(defaultPeriodValue(next))
    }

    async function saveConfig(event) {
        event.preventDefault()
        const cash = rupeesToPaise(cfg.cash || '0', { allowZero: true })
        const bank = rupeesToPaise(cfg.bank || '0', { allowZero: true })
        if (!cfg.date || cash === null || bank === null) return setCfgError('Choose the date and enter the amounts as numbers')
        setCfgError('')
        try {
            await saveAccountConfig({ startDate: cfg.date, openingCashPaise: cash, openingBankPaise: bank })
            await load()
        } catch (err) {
            setCfgError(err.message || 'Could not save')
        }
    }

    function download() {
        saveTextFile(`report-${data.range.from}-to-${data.range.to}.csv`, toCsv(reportRows(data)))
    }

    const d = data

    return (
        <div className="space-y-4" data-testid="owner-reports">
            <style>{`@media print { body * { visibility: hidden } #report-print, #report-print * { visibility: visible } #report-print { position: absolute; left: 0; top: 0; width: 100% } }`}</style>
            <section className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-4 shadow-sm">
                <FormField label="Show" htmlFor="rep-period">
                    <select id="rep-period" className={inputClass} value={period} onChange={(e) => changePeriod(e.target.value)}>
                        <option value="day">One day</option>
                        <option value="month">One month</option>
                        <option value="year">One year</option>
                    </select>
                </FormField>
                <FormField label={period === 'day' ? 'Day' : period === 'month' ? 'Month' : 'Year'} htmlFor="rep-value">
                    <input
                        id="rep-value"
                        type={period === 'day' ? 'date' : period === 'month' ? 'month' : 'number'}
                        className={inputClass}
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                    />
                </FormField>
                <button type="button" className={secondaryButton} onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
                <button type="button" className={primaryButton} onClick={download} disabled={!d}>Download for Excel</button>
                <button type="button" className={secondaryButton} onClick={() => window.print()} disabled={!d}>Print / Save as PDF</button>
            </section>
            {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}

            {d && (
                <div id="report-print" className="space-y-4">
                    <h2 className="text-lg font-bold">Report: {d.range.from} to {d.range.to}</h2>

                    <section className="rounded-xl bg-white p-4 shadow-sm" data-testid="report-pl">
                        <h3 className="text-base font-semibold">Profit and loss</h3>
                        <div className="mt-1 text-sm">
                            <Row label={`Sales (${d.pl.bills} bills, GST not counted)`} value={rupees(d.pl.salesPaise)} />
                            <Row label="Cost of items sold" value={`− ${rupees(d.pl.costPaise)}`} />
                            <Row label="Gross profit" value={rupees(d.pl.grossProfitPaise)} strong />
                            {d.pl.expenseByCategory.map((e) => (
                                <Row key={e.category} label={categoryLabel(e.category)} value={`− ${rupees(e.totalPaise)}`} />
                            ))}
                            {d.pl.loanInterestPaise > 0 && <Row label="Loan interest" value={`− ${rupees(d.pl.loanInterestPaise)}`} />}
                            {d.pl.loanFeesPaise > 0 && <Row label="Loan fees" value={`− ${rupees(d.pl.loanFeesPaise)}`} />}
                            <Row label="Net profit" value={<span data-testid="net-profit">{rupees(d.pl.netProfitPaise)}</span>} strong />
                        </div>
                        <p className="mt-2 text-xs text-slate-500">Stock bought in this period: {rupees(d.pl.purchasesPaise)} (not a cost until it is sold).</p>
                    </section>

                    <section className="rounded-xl bg-white p-4 shadow-sm" data-testid="report-gst">
                        <h3 className="text-base font-semibold">GST collected on sales</h3>
                        <table className="mt-1 w-full text-sm">
                            <thead><tr className="text-left text-slate-500"><th>Rate</th><th className="text-right">Taxable</th><th className="text-right">GST</th></tr></thead>
                            <tbody>
                                {d.gst.byRate.map((g) => (
                                    <tr key={g.ratePercent}><td>{g.ratePercent}%</td><td className="text-right">{rupees(g.taxablePaise)}</td><td className="text-right">{rupees(g.taxPaise)}</td></tr>
                                ))}
                                <tr className="border-t border-slate-200 font-bold"><td>Total</td><td className="text-right">{rupees(d.gst.taxablePaise)}</td><td className="text-right">{rupees(d.gst.taxPaise)}</td></tr>
                            </tbody>
                        </table>
                    </section>

                    <section className="rounded-xl bg-white p-4 shadow-sm" data-testid="report-cash">
                        <h3 className="text-base font-semibold">Cash and bank book</h3>
                        {!d.book.configured ? (
                            <form onSubmit={saveConfig} className="mt-2 space-y-2">
                                <p className="text-sm text-slate-600">Tell me what you had on the day you start using the books. Money before that day is ignored.</p>
                                <div className="grid gap-3 sm:grid-cols-3">
                                    <FormField label="Start day" htmlFor="cfg-date"><input id="cfg-date" type="date" className={inputClass} value={cfg.date} onChange={(e) => setCfg({ ...cfg, date: e.target.value })} /></FormField>
                                    <FormField label="Cash in hand (₹)" htmlFor="cfg-cash"><input id="cfg-cash" inputMode="decimal" className={inputClass} value={cfg.cash} onChange={(e) => setCfg({ ...cfg, cash: e.target.value })} /></FormField>
                                    <FormField label="Bank balance (₹)" htmlFor="cfg-bank"><input id="cfg-bank" inputMode="decimal" className={inputClass} value={cfg.bank} onChange={(e) => setCfg({ ...cfg, bank: e.target.value })} /></FormField>
                                </div>
                                {cfgError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{cfgError}</p>}
                                <button type="submit" className={primaryButton}>Start the books</button>
                            </form>
                        ) : (
                            <div className="mt-2 grid gap-4 sm:grid-cols-2">
                                {Object.entries(d.book.accounts).map(([name, a]) => (
                                    <div key={name} className="text-sm">
                                        <p className="font-medium">{name === 'cash' ? 'Cash' : 'Bank / UPI / card'}</p>
                                        <Row label="Opening" value={rupees(a.openingPaise)} />
                                        {Object.entries(a.bySource).map(([src, v]) => (
                                            <Row key={src} label={SOURCE[src] ?? src} value={`${v.inPaise ? `+ ${rupees(v.inPaise)}` : ''}${v.outPaise ? `− ${rupees(v.outPaise)}` : ''}`} />
                                        ))}
                                        <Row label="Closing" value={<span data-testid={`close-${name}`}>{rupees(a.closingPaise)}</span>} strong />
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>

                    <section className="rounded-xl bg-white p-4 shadow-sm" data-testid="report-balance">
                        <h3 className="text-base font-semibold">What the shop has and owes today</h3>
                        <div className="mt-1 text-sm">
                            <Row label="Cash" value={d.balance.assets.cashPaise === null ? 'start the books' : rupees(d.balance.assets.cashPaise)} />
                            <Row label="Bank" value={d.balance.assets.bankPaise === null ? 'start the books' : rupees(d.balance.assets.bankPaise)} />
                            <Row label="Stock (at cost price)" value={rupees(d.balance.assets.stockAtCostPaise)} />
                            <Row label="Customers owe us" value={rupees(d.balance.assets.customerDuesPaise)} />
                            <Row label="Furniture and other things (Assets tab)" value={rupees(d.balance.assets.otherAssetsPaise)} />
                            <Row label="Total we have" value={rupees(d.balance.assets.totalPaise)} strong />
                            <Row label="We owe suppliers" value={rupees(d.balance.liabilities.supplierPayablePaise)} />
                            <Row label="Loans" value={rupees(d.balance.liabilities.loansPaise)} />
                            <Row label="Total we owe" value={rupees(d.balance.liabilities.totalPaise)} strong />
                            <Row label="Shop's worth (have − owe)" value={rupees(d.balance.netWorthPaise)} strong />
                        </div>
                    </section>
                </div>
            )}
        </div>
    )
}