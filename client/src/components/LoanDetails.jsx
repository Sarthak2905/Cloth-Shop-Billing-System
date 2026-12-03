import { useCallback, useEffect, useRef, useState } from 'react'
import { getLoan, getLoanReceipt, getLoanSchedule, listLoanPayments, payLoanV2, previewLoanPayment, reverseLoanPayment } from '../owner/loanApi'
import { METHODS, methodLabel } from '../owner/expenseUtils'
import { rupees } from '../owner/format'
import { ALLOCATIONS, categoryName, emptyPayForm, kindName, payKinds, previewQuery, readPayment, rowStatusClass, rowStatusLabel } from '../owner/loanUtils'
import { newRequestId } from '../owner/loanUtils'
import FormField from './FormField'
import { dangerButton, inputClass, primaryButton, secondaryButton } from './styles'

const FILTERS = [['all', 'All'], ['pending', 'Due'], ['overdue', 'Overdue'], ['paid', 'Paid']]

function Stat({ label, value, testId }) {
    return (
        <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-base font-semibold" data-testid={testId}>{value}</p>
        </div>
    )
}

// One loan: its numbers, EMI schedule, a payment form that shows how the payment will be split
// before it is saved, and the payments made (a wrong payment is reversed, never deleted).
export default function LoanDetails({ loanId, onBack, onChanged }) {
    const [loan, setLoan] = useState(null)
    const [sched, setSched] = useState(null)
    const [payments, setPayments] = useState([])
    const [version, setVersion] = useState('')
    const [filter, setFilter] = useState('all')
    const [error, setError] = useState('')
    const [form, setForm] = useState(emptyPayForm)
    const [formError, setFormError] = useState('')
    const [preview, setPreview] = useState(null)
    const [previewError, setPreviewError] = useState('')
    const [busy, setBusy] = useState(false)
    const [reverseId, setReverseId] = useState(null)
    const [reason, setReason] = useState('')
    const [receipt, setReceipt] = useState(null)
    // one id per payment form: pressing Save twice cannot record the payment twice
    const requestId = useRef(newRequestId())

    const load = useCallback(async () => {
        try {
            const [l, s, p] = await Promise.all([getLoan(loanId), getLoanSchedule(loanId, version ? { version } : {}), listLoanPayments(loanId)])
            setLoan(l.loan)
            setSched(s)
            setPayments(p.items)
            setError('')
        } catch (err) {
            setError(err.message || 'Could not load the loan')
        }
    }, [loanId, version])
    useEffect(() => {
        load()
    }, [load])

    const category = loan?.category
    const kinds = payKinds(category)
    const read = loan ? readPayment(form, category) : { error: 'wait' }

    // an interest-free borrowing has no EMI: its first payment type is "Repayment"
    useEffect(() => {
        if (loan && !payKinds(loan.category).some(([k]) => k === form.kind)) {
            setForm((f) => ({ ...f, kind: payKinds(loan.category)[0][0] }))
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loan?.category])

    // Show how the payment would be split, a moment after the owner stops typing.
    useEffect(() => {
        setPreview(null)
        setPreviewError('')
        if (!loan || loan.status === 'closed' || read.error) return undefined
        const timer = setTimeout(async () => {
            try {
                setPreview(await previewLoanPayment(loanId, previewQuery(read.values)))
            } catch (err) {
                setPreviewError(err.message || 'Could not work this out')
            }
        }, 300)
        return () => clearTimeout(timer)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loanId, loan?.status, JSON.stringify(read.values ?? null), read.error])

    const setF = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

    async function submit(event) {
        event.preventDefault()
        if (read.error) return setFormError(read.error)
        setFormError('')
        setBusy(true)
        try {
            await payLoanV2(loanId, { ...read.values, reference: form.reference.trim() || undefined, note: form.note.trim() || undefined, requestId: requestId.current })
            requestId.current = newRequestId()
            setForm({ ...emptyPayForm(), method: form.method, kind: form.kind === 'closure' ? 'emi' : form.kind })
            await load()
            onChanged?.()
        } catch (err) {
            setFormError(err.message || 'Could not save the payment')
        } finally {
            setBusy(false)
        }
    }

    async function confirmReverse(id) {
        try {
            await reverseLoanPayment(id, reason.trim())
            setReverseId(null)
            setReason('')
            await load()
            onChanged?.()
        } catch (err) {
            setError(err.message || 'Could not reverse the payment')
        }
    }

    async function showReceipt(id) {
        if (receipt?.payment.id === id) return setReceipt(null)
        try {
            setReceipt(await getLoanReceipt(id))
        } catch (err) {
            setError(err.message || 'Could not open the receipt')
        }
    }

    if (!loan) {
        return (
            <div className="space-y-3">
                <button type="button" className={secondaryButton} onClick={onBack}>← Back to loans</button>
                {error ? <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p> : <p className="text-sm text-slate-500">Loading…</p>}
            </div>
        )
    }

    const rows = sched?.rows ?? []
    const shown = rows.filter((r) => filter === 'all' || (filter === 'pending' ? r.status === 'pending' || r.status === 'partially_paid' : r.status === filter))
    const next = rows.find((r) => r.remainingPaise > 0 && r.status !== 'cancelled')
    const t = sched?.totals
    const closed = loan.status === 'closed'
    const noSchedule = !rows.length

    return (
        <div className="space-y-4" data-testid="loan-details">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" className={secondaryButton} onClick={onBack}>← Back to loans</button>
                {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
            </div>

            <section className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
                <div>
                    <h3 className="text-lg font-semibold">{loan.name}{closed ? ' (closed)' : ''}</h3>
                    <p className="text-sm text-slate-500">
                        {categoryName(category)}{loan.lender ? ` · ${loan.lender}` : ''}{loan.accountNumber ? ` · A/c ${loan.accountNumber}` : ''}
                    </p>
                    {loan.purpose && <p className="text-sm text-slate-500">{loan.purpose}</p>}
                </div>
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                    <Stat label="Loan amount" value={rupees(loan.principalPaise)} />
                    <Stat label="Still owed" value={rupees(loan.outstandingPaise)} testId="loan-owed" />
                    {category !== 'interest_free' && <Stat label="Interest rate" value={`${loan.annualRateBp / 100}% a year`} />}
                    {category !== 'interest_free' && loan.emiPaise > 0 && <Stat label="EMI" value={rupees(loan.emiPaise)} />}
                    {t && category !== 'reducing_daily' && <Stat label="Total interest" value={rupees(t.totalInterestPaise)} />}
                    {t && category !== 'reducing_daily' && <Stat label="EMIs paid" value={`${t.paidInstallments} of ${t.installments}`} />}
                    {next && !closed && <Stat label="Next EMI" value={`${rupees(next.remainingPaise)} on ${next.dueDate}`} testId="loan-next" />}
                    {category === 'interest_free' && loan.expectedClosureDate && <Stat label="Expected to repay by" value={loan.expectedClosureDate} />}
                </div>
                {category === 'reducing_daily' && <p className="text-sm text-slate-600">Interest is counted day by day on what is still owed. Enter the payment date and amount below to see the interest due.</p>}
            </section>

            {!noSchedule && (
                <section className="space-y-2 rounded-xl bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-base font-semibold">{loan.scheduleIndicative ? 'EMI schedule (estimate)' : 'EMI schedule'}</h3>
                        <div className="flex flex-wrap gap-2">
                            {sched.versions?.length > 1 && (
                                <select aria-label="Schedule version" className={inputClass} value={version || String(sched.version)} onChange={(e) => setVersion(e.target.value)}>
                                    {sched.versions.map((v) => <option key={v.version} value={v.version}>{`Version ${v.version}${v.current ? ' (now)' : ''}`}</option>)}
                                </select>
                            )}
                            <select aria-label="Show EMIs" className={inputClass} value={filter} onChange={(e) => setFilter(e.target.value)}>
                                {FILTERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                            </select>
                        </div>
                    </div>
                    {sched.versions?.find((v) => v.version === sched.version)?.reason && sched.versions.length > 1 && (
                        <p className="text-xs text-slate-500">{sched.versions.find((v) => v.version === sched.version).reason}</p>
                    )}
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm" data-testid="loan-schedule">
                            <thead className="text-xs text-slate-500">
                                <tr><th className="py-1 pr-3">No.</th><th className="pr-3">Due date</th><th className="pr-3">EMI</th><th className="pr-3">Principal</th><th className="pr-3">Interest</th><th className="pr-3">Left to pay</th><th>Status</th></tr>
                            </thead>
                            <tbody>
                                {shown.map((r) => (
                                    <tr key={r.no} className="border-t border-slate-100">
                                        <td className="py-1 pr-3">{r.no}</td><td className="pr-3">{r.dueDate}</td><td className="pr-3">{rupees(r.emiPaise)}</td>
                                        <td className="pr-3">{rupees(r.principalPaise)}</td><td className="pr-3">{rupees(r.interestPaise)}</td><td className="pr-3">{rupees(r.remainingPaise)}</td>
                                        <td className={rowStatusClass(r.status)}>{rowStatusLabel(r.status)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}

            {!closed && (
                <form onSubmit={submit} className="space-y-3 rounded-xl bg-white p-4 shadow-sm" data-testid="loan-pay-form">
                    <h3 className="text-base font-semibold">Record a payment</h3>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <FormField label="Payment type" htmlFor="lp-kind">
                            <select id="lp-kind" className={inputClass} value={form.kind} onChange={setF('kind')}>{kinds.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                        </FormField>
                        {form.kind !== 'closure' && !(form.allocationMethod === 'manual' && form.kind === 'emi') && (
                            <FormField label="Amount paid (₹)" htmlFor="lp-amount"><input id="lp-amount" inputMode="decimal" className={inputClass} value={form.amount} onChange={setF('amount')} /></FormField>
                        )}
                        {form.allocationMethod === 'manual' && form.kind === 'emi' && (
                            <>
                                <FormField label="Principal part (₹)" htmlFor="lp-mp"><input id="lp-mp" inputMode="decimal" className={inputClass} value={form.manualPrincipal} onChange={setF('manualPrincipal')} /></FormField>
                                <FormField label="Interest part (₹)" htmlFor="lp-mi"><input id="lp-mi" inputMode="decimal" className={inputClass} value={form.manualInterest} onChange={setF('manualInterest')} /></FormField>
                            </>
                        )}
                        <FormField label="Date paid" htmlFor="lp-date"><input id="lp-date" type="date" className={inputClass} value={form.date} onChange={setF('date')} /></FormField>
                        <FormField label="Paid by" htmlFor="lp-method">
                            <select id="lp-method" className={inputClass} value={form.method} onChange={setF('method')}>{METHODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                        </FormField>
                        {category !== 'interest_free' && (
                            <FormField label="Late fee included (₹)" htmlFor="lp-late" hint={preview?.suggestedLateFeePaise > 0 ? `Suggested: ${rupees(preview.suggestedLateFeePaise)}` : undefined}>
                                <input id="lp-late" inputMode="decimal" className={inputClass} value={form.lateFee} onChange={setF('lateFee')} placeholder="0" />
                            </FormField>
                        )}
                        {form.kind === 'closure' && (
                            <FormField label="Prepayment charge (%)" htmlFor="lp-charge"><input id="lp-charge" inputMode="decimal" className={inputClass} value={form.chargePercent} onChange={setF('chargePercent')} placeholder="0" /></FormField>
                        )}
                        {form.kind === 'extra_principal' && category === 'reducing_monthly' && (
                            <FormField label="After the extra payment" htmlFor="lp-resched">
                                <select id="lp-resched" className={inputClass} value={form.reschedule} onChange={setF('reschedule')}>
                                    <option value="reduce_tenure">Finish sooner (same EMI)</option>
                                    <option value="reduce_emi">Lower EMI (same end date)</option>
                                </select>
                            </FormField>
                        )}
                        <FormField label="Reference (UPI / cheque no.)" htmlFor="lp-ref"><input id="lp-ref" className={inputClass} value={form.reference} onChange={setF('reference')} /></FormField>
                        <FormField label="Note" htmlFor="lp-note"><input id="lp-note" className={inputClass} value={form.note} onChange={setF('note')} /></FormField>
                        {form.kind === 'emi' && category !== 'interest_free' && (
                            <FormField label="How this payment is split" htmlFor="lp-alloc">
                                <select id="lp-alloc" className={inputClass} value={form.allocationMethod} onChange={setF('allocationMethod')}>{ALLOCATIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                            </FormField>
                        )}
                    </div>

                    {preview && (
                        <div className="rounded-lg bg-blue-50 p-3 text-sm" data-testid="pay-preview">
                            <p className="font-medium text-blue-900">This payment will be split like this</p>
                            <ul className="mt-1 grid gap-x-6 sm:grid-cols-2">
                                <li>Principal: <strong>{rupees(preview.principalPaise)}</strong></li>
                                <li>Interest: <strong>{rupees(preview.interestPaise)}</strong></li>
                                {preview.lateFeePaise > 0 && <li>Late fee: <strong>{rupees(preview.lateFeePaise)}</strong></li>}
                                {preview.chargesPaise > 0 && <li>Charges: <strong>{rupees(preview.chargesPaise)}</strong></li>}
                                <li>Total to pay: <strong data-testid="preview-total">{rupees(preview.totalPaise)}</strong></li>
                                <li>Still owed after: <strong>{rupees(preview.outstandingAfterPaise)}</strong></li>
                            </ul>
                            {preview.makesNewSchedule && <p className="mt-1 text-blue-900">The EMI schedule will be made again. The old one is kept.</p>}
                            {preview.closesLoan && <p className="mt-1 font-medium text-blue-900">This closes the loan.</p>}
                        </div>
                    )}
                    {previewError && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">{previewError}</p>}
                    {formError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{formError}</p>}
                    <button type="submit" className={primaryButton} disabled={busy}>{busy ? 'Saving…' : form.kind === 'closure' ? 'Close the loan' : 'Save payment'}</button>
                </form>
            )}

            <section className="space-y-2 rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">Payments made</h3>
                {payments.length === 0 && <p className="text-sm text-slate-500">No payments yet.</p>}
                <ul className="space-y-1 text-sm" data-testid="loan-payments">
                    {payments.map((p) => (
                        <li key={p.id} className={`rounded-lg border border-slate-100 p-2 ${p.status === 'reversed' ? 'text-slate-400' : ''}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className={p.status === 'reversed' ? 'line-through' : ''}>
                                    {p.date} · {kindName(p.kind)} · {rupees(p.totalPaise)}
                                    {p.lateFeePaise > 0 ? ` (late fee ${rupees(p.lateFeePaise)})` : ''} · {methodLabel(p.method)}{p.receiptNo ? ` · ${p.receiptNo}` : ''}
                                </span>
                                <span className="flex flex-wrap items-center gap-2">
                                    {p.status === 'reversed' && <span className="text-xs font-semibold">Reversed: {p.cancelReason}</span>}
                                    {p.status === 'active' && p.receiptNo && <button type="button" className={secondaryButton} onClick={() => showReceipt(p.id)}>Receipt</button>}
                                    {p.status === 'active' && p.kind !== 'payment' && (reverseId === p.id ? (
                                        <span className="flex gap-2">
                                            <input aria-label="Reason for reversing" className={inputClass} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
                                            <button type="button" className={dangerButton} disabled={reason.trim().length < 3} onClick={() => confirmReverse(p.id)}>Confirm</button>
                                        </span>
                                    ) : <button type="button" className={dangerButton} onClick={() => { setReverseId(p.id); setReason('') }}>Reverse</button>)}
                                </span>
                            </div>
                            {receipt?.payment.id === p.id && (
                                <div className="mt-2 rounded-lg border border-dashed border-slate-300 p-3 text-slate-700" data-testid="loan-receipt">
                                    <p className="font-semibold">Loan payment receipt {receipt.receiptNo}</p>
                                    <p>{receipt.loan.name}{receipt.loan.lender ? ` · ${receipt.loan.lender}` : ''}</p>
                                    <p>Date: {receipt.payment.date} · Paid by {methodLabel(receipt.payment.method)}{receipt.payment.reference ? ` · Ref ${receipt.payment.reference}` : ''}</p>
                                    <p>Principal {rupees(receipt.payment.principalPaise)} · Interest {rupees(receipt.payment.interestPaise)}{receipt.payment.lateFeePaise > 0 ? ` · Late fee ${rupees(receipt.payment.lateFeePaise)}` : ''}{receipt.payment.chargesPaise > 0 ? ` · Charges ${rupees(receipt.payment.chargesPaise)}` : ''}</p>
                                    <p className="font-semibold">Total paid {rupees(receipt.payment.totalPaise)} · Still owed {rupees(receipt.payment.balanceAfterPaise)}</p>
                                    <button type="button" className={`${secondaryButton} mt-2 print:hidden`} onClick={() => window.print()}>Print</button>
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    )
}