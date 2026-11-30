import TargetCard from '../components/TargetCard'
import { useCallback, useEffect, useRef, useState } from 'react'
import { SkeletonBlock, SkeletonTiles } from '../components/Skeleton'
import { getCachedDashboard, loadDashboard } from '../owner/dashboardCache'
import { change, dayName, rupees } from '../owner/format'

const TONES = { bad: 'text-red-600', good: 'text-emerald-600', default: 'text-slate-900' }

function Tile({ label, value, sub, tone = 'default', testId }) {
    return (
        <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid={testId}>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${TONES[tone]}`}>{value}</p>
            {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
        </div>
    )
}

function Group({ title, children }) {
    return (
        <section className="space-y-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>
        </section>
    )
}

function Trend({ now, before, label }) {
    const c = change(now, before)
    if (!c) return <span>{label}</span>
    return (
        <span>
            <span className={c.up ? 'text-emerald-600' : 'text-red-600'}>{c.text}</span> {label}
        </span>
    )
}

const profitTone = (paise) => (paise < 0 ? 'bad' : 'good')

export default function OwnerDashboardPage() {
    // What was loaded before is shown at once; fresh numbers replace it when they arrive.
    const [data, setData] = useState(() => getCachedDashboard()?.data ?? null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const alive = useRef(true)

    const load = useCallback(async (force) => {
        setLoading(true)
        setError('')
        try {
            const next = await loadDashboard({ force })
            if (alive.current) setData(next)
        } catch (err) {
            if (alive.current) setError(err.message || 'Could not load the dashboard')
        } finally {
            if (alive.current) setLoading(false)
        }
    }, [])

    useEffect(() => {
        alive.current = true
        load(false)
        return () => {
            alive.current = false
        }
    }, [load])

    const maxDay = Math.max(1, ...(data?.last7Days ?? []).map((d) => d.totalPaise))

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                    <h2 className="text-xl font-bold text-slate-900">Dashboard</h2>
                    <p className="text-xs text-slate-500">
                        {data
                            ? `Updated ${new Date(data.generatedAt).toLocaleTimeString('en-IN')} · cancelled bills are not counted`
                            : 'Your shop at a glance'}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => load(true)}
                    disabled={loading}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                    {loading ? 'Updating…' : 'Refresh'}
                </button>
            </div>

            {error && (
                <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                    {error}
                    {data && ' The numbers below are from the last time they loaded.'}
                </p>
            )}

            {!data && !error && (
                <div role="status" aria-label="Loading" className="space-y-5">
                    <SkeletonBlock className="h-4 w-24" />
                    <SkeletonTiles />
                    <SkeletonBlock className="h-4 w-24" />
                    <SkeletonTiles />
                    <SkeletonTiles />
                </div>
            )}

            {data && (
                <>
                    {data.stock.noCost.count > 0 && (
                        <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200" data-testid="no-cost-warning">
                            <p className="font-medium">
                                {data.stock.noCost.count} items in stock have no cost price, so profit looks higher than it is.
                            </p>
                            <details className="mt-1">
                                <summary className="cursor-pointer text-xs underline">Show the items</summary>
                                <ul className="mt-1 list-disc pl-5 text-xs">
                                    {data.stock.noCost.items.map((i) => (
                                        <li key={i.barcode}>
                                            {i.name} {i.size && `· ${i.size}`} · {i.barcode} · stock {i.stock}
                                        </li>
                                    ))}
                                </ul>
                                {data.stock.noCost.count > data.stock.noCost.items.length && (
                                    <p className="mt-1 text-xs">Showing the first {data.stock.noCost.items.length}.</p>
                                )}
                            </details>
                        </div>
                    )}
                    <TargetCard monthSalesPaise={data.month.totalPaise} />

                    <Group title="Today">
                        <Tile
                            testId="today-sales"
                            label="Sales"
                            value={rupees(data.today.totalPaise)}
                            sub={
                                <>
                                    {data.today.bills} bills ·{' '}
                                    <Trend now={data.today.totalPaise} before={data.yesterday.totalPaise} label="vs yesterday" />
                                </>
                            }
                        />
                        <Tile
                            testId="today-profit"
                            label="Profit"
                            value={rupees(data.today.profitPaise)}
                            tone={profitTone(data.today.profitPaise)}
                            sub="Before expenses, GST left out"
                        />
                        <Tile testId="today-expense" label="Expenses" value={rupees(data.today.expensePaise)} sub="Entered under Expenses" />
                        <Tile
                            testId="today-net"
                            label="Net profit"
                            value={rupees(data.today.netProfitPaise)}
                            tone={profitTone(data.today.netProfitPaise)}
                            sub="Profit minus expenses"
                        />
                    </Group>

                    <Group title="This month">
                        <Tile
                            testId="month-sales"
                            label="Sales"
                            value={rupees(data.month.totalPaise)}
                            sub={
                                <>
                                    {data.month.bills} bills ·{' '}
                                    <Trend now={data.month.totalPaise} before={data.lastMonth.totalPaise} label="vs last month" />
                                </>
                            }
                        />
                        <Tile
                            testId="month-profit"
                            label="Profit"
                            value={rupees(data.month.profitPaise)}
                            tone={profitTone(data.month.profitPaise)}
                            sub="Before expenses, GST left out"
                        />
                        <Tile testId="month-expense" label="Expenses" value={rupees(data.month.expensePaise)} sub="Entered under Expenses" />
                        <Tile
                            testId="month-net"
                            label="Net profit"
                            value={rupees(data.month.netProfitPaise)}
                            tone={profitTone(data.month.netProfitPaise)}
                            sub="Profit minus expenses"
                        />
                    </Group>

                    <Group title="Stock and dues">
                        <Tile
                            testId="stock-value"
                            label="Stock value (cost)"
                            value={rupees(data.stock.totalCostValuePaise)}
                            sub={`At selling price ${rupees(data.stock.totalSellValuePaise)}`}
                        />
                        <Tile
                            label="Items in stock"
                            value={data.stock.totalPieces.toLocaleString('en-IN')}
                            sub={`${data.stock.lowStockCount} running low`}
                        />
                        <Tile
                            testId="customer-dues"
                            label="Customers owe you"
                            value={rupees(data.customerDues.totalPaise)}
                            tone={data.customerDues.totalPaise > 0 ? 'bad' : 'default'}
                            sub={`${data.customerDues.count} pending ${data.customerDues.count === 1 ? 'bill' : 'bills'}`}
                        />
                        <Tile
                            label="Last month's profit"
                            value={rupees(data.lastMonth.profitPaise)}
                            sub={`Sales ${rupees(data.lastMonth.totalPaise)}`}
                        />
                    </Group>

                    <div className="grid gap-4 lg:grid-cols-2">
                        <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                            <h3 className="text-sm font-semibold text-slate-700">Last 7 days</h3>
                            <div className="mt-3 flex h-36 items-end gap-2">
                                {data.last7Days.map((d) => (
                                    <div key={d.date} className="flex flex-1 flex-col items-center justify-end gap-1">
                                        <span className="text-[10px] text-slate-500">{d.totalPaise ? rupees(d.totalPaise) : ''}</span>
                                        <div
                                            className="w-full rounded-t bg-emerald-500"
                                            style={{ height: `${Math.max(2, (d.totalPaise / maxDay) * 80)}px` }}
                                        />
                                        <span className="text-xs text-slate-600">{dayName(d.date)}</span>
                                    </div>
                                ))}
                            </div>
                        </section>

                        <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                            <h3 className="text-sm font-semibold text-slate-700">Stock by category</h3>
                            {data.stock.byCategory.length === 0 ? (
                                <p className="mt-2 text-sm text-slate-500">No stock yet.</p>
                            ) : (
                                <div className="mt-2 max-h-56 overflow-auto">
                                    <table className="w-full text-sm">
                                        <thead className="sticky top-0 bg-white">
                                            <tr className="text-left text-xs text-slate-500">
                                                <th className="py-1 pr-2 font-medium">Category</th>
                                                <th className="py-1 pr-2 text-right font-medium">Items</th>
                                                <th className="py-1 pr-2 text-right font-medium">Cost value</th>
                                                <th className="py-1 text-right font-medium">Low</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {data.stock.byCategory.map((c) => (
                                                <tr key={c.category} className="border-t border-slate-100">
                                                    <td className="py-1.5 pr-2">{c.category}</td>
                                                    <td className="py-1.5 pr-2 text-right tabular-nums">{c.pieces.toLocaleString('en-IN')}</td>
                                                    <td className="py-1.5 pr-2 text-right tabular-nums">{rupees(c.costValuePaise)}</td>
                                                    <td className={`py-1.5 text-right ${c.lowStock ? 'font-medium text-red-600' : ''}`}>
                                                        {c.lowStock}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </section>
                    </div>
                </>
            )}
        </div>
    )
}