import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import FormField from '../components/FormField'
import ReceiveDuePanel from '../components/ReceiveDuePanel'
import { inputClass, primaryButton, secondaryButton } from '../components/styles'
import { listDueSales, receiveForCustomer } from '../db/paymentRepo'
import { AppError } from '../lib/errors'
import { parseMoneyInput } from '../lib/entryInput'
import { formatDateTime } from '../lib/format'
import { formatINR, paiseToRupees } from '../lib/money'
import { duePaise } from '../lib/payments'
import { groupDues, groupMatches, totalDue } from '../lib/udhari'

// One customer who owes money: take a payment for all his bills (oldest bill first),
// or open one bill to take its payment.
function CustomerDues({ group }) {
    const [open, setOpen] = useState(false)
    const [amount, setAmount] = useState(paiseToRupees(group.totalDuePaise))
    const [method, setMethod] = useState('cash')
    const [error, setError] = useState('')
    const [message, setMessage] = useState('')
    const [busy, setBusy] = useState(false)

    async function receive(amountPaise) {
        if (busy) return
        setBusy(true)
        setError('')
        setMessage('')
        try {
            await receiveForCustomer({
                saleIds: group.bills.map((b) => b.id),
                amountPaise,
                method,
            })
            setMessage('Payment received.')
        } catch (err) {
            if (!(err instanceof AppError)) console.error(err)
            setError(err instanceof AppError ? err.message : 'Could not save. Please try again.')
        } finally {
            setBusy(false)
        }
    }

    function handleSubmit(e) {
        e.preventDefault()
        const paise = parseMoneyInput(amount)
        if (paise === null || paise <= 0) {
            setError('Enter the amount received like 100 or 100.50')
            return
        }
        receive(paise)
    }

    const title = group.name || group.phone || 'No name'

    return (
        <li data-testid="udhari-customer" className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="flex w-full items-center justify-between gap-3 p-4 text-left"
            >
                <span className="min-w-0">
                    <span className="block truncate font-bold text-slate-900">{title}</span>
                    <span className="block text-sm text-slate-500">
                        {group.phone && group.name ? `${group.phone} · ` : ''}
                        {group.bills.length} {group.bills.length === 1 ? 'bill' : 'bills'} · since{' '}
                        {formatDateTime(group.oldestAt)}
                    </span>
                </span>
                <span className="shrink-0 text-lg font-bold text-amber-700">{formatINR(group.totalDuePaise)}</span>
            </button>

            {open && (
                <div className="space-y-3 border-t border-slate-200 p-4">
                    {group.phone && (
                        <a href={`tel:${group.phone}`} className="text-sm text-blue-600 underline">
                            Call {group.phone}
                        </a>
                    )}

                    {group.bills.length > 1 && (
                        <form onSubmit={handleSubmit} className="space-y-2 rounded-lg bg-slate-50 p-3" noValidate>
                            <p className="text-sm font-semibold">Payment for all bills (oldest bill is paid first)</p>
                            <div className="grid grid-cols-2 gap-2">
                                <FormField label="Amount received" htmlFor={`ud-amount-${group.key}`}>
                                    <input
                                        id={`ud-amount-${group.key}`}
                                        inputMode="decimal"
                                        autoComplete="off"
                                        className={`${inputClass} text-right`}
                                        value={amount}
                                        onChange={(e) => {
                                            setAmount(e.target.value)
                                            setError('')
                                        }}
                                    />
                                </FormField>
                                <FormField label="Paid by" htmlFor={`ud-method-${group.key}`}>
                                    <select
                                        id={`ud-method-${group.key}`}
                                        className={inputClass}
                                        value={method}
                                        onChange={(e) => setMethod(e.target.value)}
                                    >
                                        <option value="cash">Cash</option>
                                        <option value="upi">UPI</option>
                                        <option value="card">Card</option>
                                    </select>
                                </FormField>
                            </div>
                            {error && (
                                <p role="alert" className="text-sm text-red-600">
                                    {error}
                                </p>
                            )}
                            {message && (
                                <p role="status" className="rounded-lg bg-green-100 p-2 text-sm text-green-800">
                                    {message}
                                </p>
                            )}
                            <div className="flex flex-wrap gap-2">
                                <button type="submit" className={primaryButton} disabled={busy}>
                                    Receive this amount
                                </button>
                                <button
                                    type="button"
                                    className={secondaryButton}
                                    disabled={busy}
                                    onClick={() => receive(group.totalDuePaise)}
                                >
                                    Everything received ({formatINR(group.totalDuePaise)})
                                </button>
                            </div>
                        </form>
                    )}

                    <ul className="space-y-3">
                        {group.bills.map((sale) => (
                            <li key={sale.id} className="space-y-2">
                                <p className="text-sm">
                                    <Link to={`/sales/${sale.id}`} className="font-semibold text-blue-600 underline">
                                        {sale.invoiceNumber}
                                    </Link>{' '}
                                    · {formatDateTime(sale.createdAt)} · bill {formatINR(sale.totalPaise)} · owes{' '}
                                    <span className="font-semibold text-amber-700">{formatINR(duePaise(sale))}</span>
                                </p>
                                <ReceiveDuePanel sale={sale} />
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </li>
    )
}

export default function UdhariPage() {
    const sales = useLiveQuery(() => listDueSales(), [])
    const [search, setSearch] = useState('')

    if (sales === undefined) return <p className="text-slate-500">Loading...</p>

    const groups = groupDues(sales)
    const shown = groups.filter((g) => groupMatches(g, search))

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h2 className="text-xl font-bold">Udhari</h2>
                    <p className="text-sm text-slate-500">Customers who still have to pay. Open a name to receive money.</p>
                </div>
                <div data-testid="udhari-total" className="rounded-xl bg-amber-100 px-4 py-2 text-right">
                    <p className="text-xs font-medium uppercase text-amber-900">Total to receive</p>
                    <p className="text-xl font-bold text-amber-900">{formatINR(totalDue(groups))}</p>
                </div>
            </div>

            <input
                className={inputClass}
                placeholder="Search by name, mobile number or invoice number"
                aria-label="Search udhari"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
            />

            {groups.length === 0 ? (
                <p className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">Nobody owes anything. All bills are paid.</p>
            ) : shown.length === 0 ? (
                <p className="text-slate-600">Nobody matches.</p>
            ) : (
                <ul className="space-y-2">
                    {shown.map((group) => (
                        <CustomerDues key={group.key} group={group} />
                    ))}
                </ul>
            )}
        </div>
    )
}