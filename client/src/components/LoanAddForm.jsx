import { useRef, useState } from 'react'
import { createLoanV2 } from '../owner/loanApi'
import { ALLOCATIONS, DAY_COUNTS, FREQUENCIES, RECEIVED, buildLoanPayload, emptyLoanForm, newRequestId } from '../owner/loanUtils'
import { inputClass, primaryButton } from './styles'
import FormField from './FormField'

// Adds a bank loan, a flat-rate loan, a daily-reducing loan or an interest-free borrowing.
// (The simple "just the balance" loan keeps its own small form on the Loans page.)
export default function LoanAddForm({ category, onCreated }) {
    const [form, setForm] = useState(emptyLoanForm)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    // One id per form: pressing Save twice, or a retry after a bad connection, cannot make two loans.
    const requestId = useRef(newRequestId())
    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
    const free = category === 'interest_free'
    const daily = category === 'reducing_daily'

    async function submit(event) {
        event.preventDefault()
        const built = buildLoanPayload(form, category, requestId.current)
        if (built.error) return setError(built.error)
        setError('')
        setBusy(true)
        try {
            const res = await createLoanV2(built.payload)
            requestId.current = newRequestId()
            setForm(emptyLoanForm())
            onCreated?.(res.loan)
        } catch (err) {
            setError(err.message || 'Could not save the loan')
        } finally {
            setBusy(false)
        }
    }

    return (
        <form onSubmit={submit} className="space-y-3" data-testid="loan-add-form">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <FormField label="Loan name" htmlFor="nl-name"><input id="nl-name" className={inputClass} value={form.name} onChange={set('name')} placeholder="e.g. Shop loan" /></FormField>
                <FormField label={free ? 'Borrowed from' : 'Bank / lender'} htmlFor="nl-lender"><input id="nl-lender" className={inputClass} value={form.lender} onChange={set('lender')} /></FormField>
                <FormField label="Loan amount (₹)" htmlFor="nl-principal"><input id="nl-principal" inputMode="decimal" className={inputClass} value={form.principal} onChange={set('principal')} /></FormField>
                <FormField label="Date the loan was taken" htmlFor="nl-taken"><input id="nl-taken" type="date" className={inputClass} value={form.loanTakenDate} onChange={set('loanTakenDate')} /></FormField>
                {!free && (
                    <>
                        <FormField label="Yearly interest rate (%)" htmlFor="nl-rate"><input id="nl-rate" inputMode="decimal" className={inputClass} value={form.rate} onChange={set('rate')} placeholder="e.g. 12" /></FormField>
                        <FormField label="Number of installments" htmlFor="nl-inst"><input id="nl-inst" inputMode="numeric" className={inputClass} value={form.installments} onChange={set('installments')} /></FormField>
                        <FormField label={daily ? 'First EMI date (optional)' : 'First EMI date'} htmlFor="nl-first" hint={daily ? 'Only for an estimated schedule. Real interest is counted from the payment dates.' : undefined}>
                            <input id="nl-first" type="date" className={inputClass} value={form.firstDueDate} onChange={set('firstDueDate')} />
                        </FormField>
                    </>
                )}
                {category === 'flat' && (
                    <FormField label="Repaid" htmlFor="nl-freq">
                        <select id="nl-freq" className={inputClass} value={form.frequency} onChange={set('frequency')}>{FREQUENCIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                    </FormField>
                )}
                {daily && (
                    <FormField label="Days counted as" htmlFor="nl-daycount">
                        <select id="nl-daycount" className={inputClass} value={form.dayCount} onChange={set('dayCount')}>{DAY_COUNTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                    </FormField>
                )}
                {free && (
                    <FormField label="Expected closing date (optional)" htmlFor="nl-expect"><input id="nl-expect" type="date" className={inputClass} value={form.expectedClosureDate} onChange={set('expectedClosureDate')} /></FormField>
                )}
                <FormField label="Money received in" htmlFor="nl-received" hint="Choose where the borrowed money went. It is then added to your cash or bank book.">
                    <select id="nl-received" className={inputClass} value={form.receivedMethod} onChange={set('receivedMethod')}>{RECEIVED.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                </FormField>
            </div>

            <details className="rounded-lg border border-slate-200 p-3">
                <summary className="cursor-pointer text-sm font-medium text-slate-700">More options</summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <FormField label="Account / loan number" htmlFor="nl-acc"><input id="nl-acc" className={inputClass} value={form.accountNumber} onChange={set('accountNumber')} /></FormField>
                    <FormField label="Purpose" htmlFor="nl-purpose"><input id="nl-purpose" className={inputClass} value={form.purpose} onChange={set('purpose')} /></FormField>
                    <FormField label="Note" htmlFor="nl-note"><input id="nl-note" className={inputClass} value={form.note} onChange={set('note')} /></FormField>
                    {!free && category !== 'flat' && (
                        <FormField label="EMI given by the lender (₹)" htmlFor="nl-emi" hint="Leave empty to calculate it."><input id="nl-emi" inputMode="decimal" className={inputClass} value={form.emi} onChange={set('emi')} /></FormField>
                    )}
                    {!free && (
                        <>
                            <FormField label="How a payment is split" htmlFor="nl-alloc">
                                <select id="nl-alloc" className={inputClass} value={form.allocationMethod} onChange={set('allocationMethod')}>{ALLOCATIONS.filter(([id]) => id).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                            </FormField>
                            <FormField label="Grace days" htmlFor="nl-grace"><input id="nl-grace" inputMode="numeric" className={inputClass} value={form.graceDays} onChange={set('graceDays')} placeholder="0" /></FormField>
                            <FormField label="Late fee per late EMI (₹)" htmlFor="nl-late"><input id="nl-late" inputMode="decimal" className={inputClass} value={form.lateFee} onChange={set('lateFee')} placeholder="0" /></FormField>
                        </>
                    )}
                </div>
            </details>

            {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
            <button type="submit" className={primaryButton} disabled={busy}>{busy ? 'Saving…' : 'Add loan'}</button>
        </form>
    )
}