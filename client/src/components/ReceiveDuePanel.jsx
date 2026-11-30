import { useState } from 'react'
import FormField from './FormField'
import { inputClass, primaryButton, secondaryButton } from './styles'
import { receivePayment, waiveDue } from '../db/paymentRepo'
import { AppError } from '../lib/errors'
import { parseMoneyInput } from '../lib/entryInput'
import { formatINR, paiseToRupees } from '../lib/money'
import { duePaise } from '../lib/payments'

// The customer pays (part of) what he owes on one bill, or the shop lets the rest go.
// This only changes the shop's payment records. Nothing is printed.
export default function ReceiveDuePanel({ sale, onDone }) {
    const due = duePaise(sale)
    const [amount, setAmount] = useState(paiseToRupees(due))
    const [method, setMethod] = useState('cash')
    const [reference, setReference] = useState('')
    const [error, setError] = useState('')
    const [message, setMessage] = useState('')
    const [busy, setBusy] = useState(false)
    const [confirmWaive, setConfirmWaive] = useState(false)

    if (due <= 0) return null

    async function run(job, doneText) {
        if (busy) return
        setBusy(true)
        setError('')
        setMessage('')
        try {
            await job()
            setMessage(doneText)
            setConfirmWaive(false)
            onDone?.()
        } catch (err) {
            if (!(err instanceof AppError)) console.error(err)
            setError(err instanceof AppError ? err.message : 'Could not save. Please try again.')
        } finally {
            setBusy(false)
        }
    }

    function receive(amountPaise) {
        return run(
            () => receivePayment({ saleId: sale.id, amountPaise, method, reference }),
            amountPaise >= due ? 'Full payment received. This bill is clear.' : 'Payment received.',
        )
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

    return (
        <form
            onSubmit={handleSubmit}
            data-testid="receive-due-panel"
            className="space-y-3 rounded-xl border-l-4 border-amber-500 bg-white p-4 shadow-sm"
            noValidate
        >
            <div>
                <p className="font-semibold">Udhari: {formatINR(due)} to receive</p>
                <p className="text-xs text-slate-500">
                    {sale.invoiceNumber} · bill {formatINR(sale.totalPaise)} · received{' '}
                    {formatINR(sale.receivedPaise ?? 0)}
                </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
                <FormField label="Amount received now" htmlFor={`rd-amount-${sale.id}`}>
                    <input
                        id={`rd-amount-${sale.id}`}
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
                <FormField label="Paid by" htmlFor={`rd-method-${sale.id}`}>
                    <select
                        id={`rd-method-${sale.id}`}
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
            {method === 'upi' && (
                <FormField label="UPI reference (optional)" htmlFor={`rd-ref-${sale.id}`}>
                    <input
                        id={`rd-ref-${sale.id}`}
                        className={inputClass}
                        maxLength={40}
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                    />
                </FormField>
            )}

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
                <button type="button" className={secondaryButton} disabled={busy} onClick={() => receive(due)}>
                    Full payment received ({formatINR(due)})
                </button>
            </div>

            {sale.paymentStatus !== 'pending' &&
                (confirmWaive ? (
                    <div className="space-y-2 rounded-lg bg-slate-50 p-2 text-sm">
                        <p>Let the remaining {formatINR(due)} go? It will no longer be counted as udhari.</p>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                className={secondaryButton}
                                disabled={busy}
                                onClick={() => run(() => waiveDue({ saleId: sale.id }), 'The remaining amount was let go.')}
                            >
                                Yes, let it go
                            </button>
                            <button type="button" className={secondaryButton} onClick={() => setConfirmWaive(false)}>
                                No
                            </button>
                        </div>
                    </div>
                ) : (
                    <button type="button" className="text-sm text-slate-600 underline" onClick={() => setConfirmWaive(true)}>
                        Customer will not pay the rest (let it go)
                    </button>
                ))}
        </form>
    )
}