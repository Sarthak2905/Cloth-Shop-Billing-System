import { useCallback, useEffect, useState } from 'react'
import FormField from '../components/FormField'
import LoanAddForm from '../components/LoanAddForm'
import LoanDetails from '../components/LoanDetails'
import { dangerButton, inputClass, primaryButton, secondaryButton } from '../components/styles'
import { cancelLoanPayment, createLoan, listLoans, payLoan, updateLoan } from '../owner/accountsApi'
import { METHODS, dateKey, methodLabel, rupeesToPaise } from '../owner/expenseUtils'
import { rupees } from '../owner/format'
import { deleteLoan, listHiddenLoans, restoreLoan } from '../owner/loanApi'
import { LOAN_CATEGORIES, categoryName } from '../owner/loanUtils'

const emptyLoan = { name: '', lender: '', outstanding: '', emi: '', emiDay: '5' }

// Days until the next EMI day (0 = today)
export function daysToEmi(emiDay, now = new Date()) {
    const next = new Date(now.getFullYear(), now.getMonth(), emiDay)
    if (next < new Date(now.getFullYear(), now.getMonth(), now.getDate())) next.setMonth(next.getMonth() + 1)
    return Math.round((next - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000)
}

export default function OwnerLoansPage() {
    const [loans, setLoans] = useState(null)
    const [error, setError] = useState('')
    const [category, setCategory] = useState('simple')
    const [openId, setOpenId] = useState(null)
    const [form, setForm] = useState(emptyLoan)
    const [formError, setFormError] = useState('')
    const [payFor, setPayFor] = useState(null)
    const [pay, setPay] = useState({ date: dateKey(), principal: '', interest: '', method: 'bank' })
    const [payError, setPayError] = useState('')
    const [cancelId, setCancelId] = useState(null)
    const [reason, setReason] = useState('')
    const [deleteId, setDeleteId] = useState(null)
    const [showHidden, setShowHidden] = useState(false)
    const [hidden, setHidden] = useState([])

    const load = useCallback(async () => {
        try {
            setLoans((await listLoans()).items)
        } catch (err) {
            setError(err.message || 'Could not load the loans')
        }
    }, [])
    useEffect(() => {
        load()
    }, [load])

    const loadHidden = useCallback(async () => {
        try {
            setHidden((await listHiddenLoans()).items)
        } catch (err) {
            setError(err.message || 'Could not load the loans')
        }
    }, [])
    useEffect(() => {
        if (showHidden) loadHidden()
    }, [showHidden, loadHidden])

    async function confirmDelete(id) {
        try {
            await deleteLoan(id)
            setDeleteId(null)
            await load()
            if (showHidden) await loadHidden()
        } catch (err) {
            setDeleteId(null)
            setError(err.message || 'Could not delete the loan')
        }
    }

    async function restore(id) {
        try {
            await restoreLoan(id)
            await load()
            await loadHidden()
        } catch (err) {
            setError(err.message || 'Could not bring the loan back')
        }
    }

    async function add(event) {
        event.preventDefault()
        const outstanding = rupeesToPaise(form.outstanding, { allowZero: true })
        const emi = form.emi.trim() ? rupeesToPaise(form.emi, { allowZero: true }) : 0
        const day = Number(form.emiDay)
        if (outstanding === null || emi === null || !(day >= 1 && day <= 28)) {
            return setFormError('Enter the amounts as numbers and an EMI day from 1 to 28')
        }
        setFormError('')
        try {
            await createLoan({ name: form.name.trim(), lender: form.lender.trim(), outstandingPaise: outstanding, emiPaise: emi, emiDay: day })
            setForm(emptyLoan)
            await load()
        } catch (err) {
            setFormError(err.message || 'Could not save the loan')
        }
    }

    async function submitPay(event) {
        event.preventDefault()
        const principal = rupeesToPaise(pay.principal || '0', { allowZero: true })
        const interest = rupeesToPaise(pay.interest || '0', { allowZero: true })
        if (principal === null || interest === null || principal + interest === 0) return setPayError('Enter the amount paid')
        setPayError('')
        try {
            await payLoan(payFor, { date: pay.date, principalPaise: principal, interestPaise: interest, method: pay.method })
            setPay({ date: dateKey(), principal: '', interest: '', method: 'bank' })
            setPayFor(null)
            await load()
        } catch (err) {
            setPayError(err.message || 'Could not save the payment')
        }
    }

    async function confirmCancel(id) {
        try {
            await cancelLoanPayment(id, reason.trim())
            setCancelId(null)
            setReason('')
            await load()
        } catch (err) {
            setError(err.message || 'Could not cancel')
        }
    }

    const setF = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
    const owed = (loans ?? []).filter((l) => l.status === 'active').reduce((s, l) => s + l.outstandingPaise, 0)

    if (openId) {
        return (
            <div data-testid="owner-loans">
                <LoanDetails loanId={openId} onBack={() => { setOpenId(null); load() }} onChanged={load} />
            </div>
        )
    }

    return (
        <div className="space-y-4" data-testid="owner-loans">
            <div className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">Add a loan</h3>
                <FormField label="Kind of loan" htmlFor="loan-kind">
                    <select id="loan-kind" className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
                        {LOAN_CATEGORIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                </FormField>
                {category !== 'simple' && (
                    <LoanAddForm key={category} category={category} onCreated={(loan) => { load(); setOpenId(loan.id) }} />
                )}
                {category === 'simple' && (
                    <form onSubmit={add} className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                            <FormField label="Name" htmlFor="loan-name"><input id="loan-name" className={inputClass} value={form.name} onChange={setF('name')} placeholder="e.g. Shop loan" /></FormField>
                            <FormField label="Bank / lender" htmlFor="loan-lender"><input id="loan-lender" className={inputClass} value={form.lender} onChange={setF('lender')} /></FormField>
                            <FormField label="Still owed today (₹)" htmlFor="loan-out"><input id="loan-out" inputMode="decimal" className={inputClass} value={form.outstanding} onChange={setF('outstanding')} /></FormField>
                            <FormField label="EMI (₹)" htmlFor="loan-emi"><input id="loan-emi" inputMode="decimal" className={inputClass} value={form.emi} onChange={setF('emi')} /></FormField>
                            <FormField label="EMI day of month" htmlFor="loan-day"><input id="loan-day" inputMode="numeric" className={inputClass} value={form.emiDay} onChange={setF('emiDay')} /></FormField>
                        </div>
                        {formError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{formError}</p>}
                        <button type="submit" className={primaryButton} disabled={!form.name.trim()}>Add loan</button>
                    </form>
                )}
            </div>

            <section className="space-y-2 rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">Loans</h3>
                {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
                {loans && <p className="text-sm text-slate-600">Total still owed: <strong data-testid="loans-total">{rupees(owed)}</strong></p>}
                {loans && loans.length === 0 && <p className="text-sm text-slate-500">No loans added.</p>}
                <ul className="space-y-2">
                    {(loans ?? []).map((l) => {
                        const modern = l.category && l.category !== 'simple'
                        const days = !modern && l.status === 'active' && l.emiPaise > 0 ? daysToEmi(l.emiDay) : null
                        return (
                            <li key={l.id} className="rounded-lg border border-slate-200 p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <p className="font-medium">{l.name}{l.lender ? ` · ${l.lender}` : ''}{l.status === 'closed' ? ' (closed)' : ''}</p>
                                        {modern ? (
                                            <p className="text-xs text-slate-500"><span>{categoryName(l.category)}</span>{l.emiPaise > 0 && <span> · EMI {rupees(l.emiPaise)}</span>}</p>
                                        ) : (
                                            <p className="text-xs text-slate-500">
                                                EMI {rupees(l.emiPaise)} on day {l.emiDay}
                                                {days !== null && <span className={days <= 3 ? ' font-semibold text-red-600' : ''}> · next in {days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'}`}</span>}
                                            </p>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className="font-semibold">Owed {rupees(l.outstandingPaise)}</span>
                                        {modern && <button type="button" className={primaryButton} onClick={() => setOpenId(l.id)}>Open</button>}
                                        {!modern && l.status === 'active' && <button type="button" className={primaryButton} onClick={() => { setPayFor(payFor === l.id ? null : l.id); setPayError('') }}>Pay EMI</button>}
                                        {!modern && <button type="button" className={secondaryButton} onClick={async () => { await updateLoan(l.id, { status: l.status === 'active' ? 'closed' : 'active' }); load() }}>{l.status === 'active' ? 'Close' : 'Reopen'}</button>}
                                        {(l.status === 'closed' || l.payments.length === 0) && (deleteId === l.id ? (
                                            <span className="flex items-center gap-2">
                                                <span className="text-xs text-slate-600">{l.payments.length === 0 ? 'Delete this loan?' : 'Hide this closed loan? Its payments stay in your reports.'}</span>
                                                <button type="button" className={dangerButton} onClick={() => confirmDelete(l.id)}>Yes, delete</button>
                                                <button type="button" className={secondaryButton} onClick={() => setDeleteId(null)}>No</button>
                                            </span>
                                        ) : <button type="button" className={dangerButton} onClick={() => setDeleteId(l.id)}>Delete</button>)}
                                    </div>
                                </div>
                                {!modern && payFor === l.id && (
                                    <form onSubmit={submitPay} className="mt-2 grid gap-2 sm:grid-cols-5">
                                        <input aria-label="EMI date" type="date" className={inputClass} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} />
                                        <input aria-label="Principal paid" inputMode="decimal" placeholder="Principal ₹" className={inputClass} value={pay.principal} onChange={(e) => setPay({ ...pay, principal: e.target.value })} />
                                        <input aria-label="Interest paid" inputMode="decimal" placeholder="Interest ₹" className={inputClass} value={pay.interest} onChange={(e) => setPay({ ...pay, interest: e.target.value })} />
                                        <select aria-label="Paid by" className={inputClass} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{METHODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                                        <button type="submit" className={primaryButton}>Save</button>
                                        {payError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700 sm:col-span-5">{payError}</p>}
                                    </form>
                                )}
                                {!modern && l.payments.length > 0 && (
                                    <ul className="mt-2 text-sm">
                                        {l.payments.map((p) => (
                                            <li key={p.id} className={`flex flex-wrap items-center justify-between gap-2 py-0.5 ${p.status === 'cancelled' ? 'text-slate-400 line-through' : ''}`}>
                                                <span>{p.date} · principal {rupees(p.principalPaise)} + interest {rupees(p.interestPaise)} · {methodLabel(p.method)}</span>
                                                {p.status === 'active' && (cancelId === p.id ? (
                                                    <span className="flex gap-2">
                                                        <input aria-label="Reason for cancelling" className={inputClass} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
                                                        <button type="button" className={dangerButton} disabled={reason.trim().length < 3} onClick={() => confirmCancel(p.id)}>Confirm</button>
                                                    </span>
                                                ) : <button type="button" className={dangerButton} onClick={() => { setCancelId(p.id); setReason('') }}>Cancel</button>)}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </li>
                        )
                    })}
                </ul>
                <label className="flex items-center gap-2 pt-2 text-sm text-slate-600">
                    <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Show deleted loans
                </label>
                {showHidden && hidden.length === 0 && <p className="text-sm text-slate-500">No deleted loans.</p>}
                {showHidden && (
                    <ul className="space-y-1 text-sm text-slate-500">
                        {hidden.map((l) => (
                            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-2">
                                <span>{l.name}{l.lender ? ` · ${l.lender}` : ''}</span>
                                <button type="button" className={secondaryButton} onClick={() => restore(l.id)}>Bring back</button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    )
}