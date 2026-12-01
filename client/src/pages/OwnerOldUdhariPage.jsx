import { useCallback, useEffect, useState } from 'react'
import FormField from '../components/FormField'
import { dangerButton, inputClass, primaryButton, secondaryButton } from '../components/styles'
import { METHODS, dateKey, methodLabel, paiseToInput, rupeesToPaise } from '../owner/expenseUtils'
import { rupees } from '../owner/format'
import {
    cancelOldDue,
    cancelOldDueReceipt,
    createOldDue,
    listOldDues,
    receiveOldDue,
    waiveOldDue,
} from '../owner/oldDueApi'

const emptyForm = () => ({ name: '', phone: '', address: '', amount: '', date: dateKey(), note: '' })

// Old udhari: money customers owed BEFORE the shop started using the software.
// There is no bill and no stock. Money received later is written here.
export default function OwnerOldUdhariPage() {
    const [list, setList] = useState(null)
    const [status, setStatus] = useState('open')
    const [search, setSearch] = useState('')
    const [error, setError] = useState('')
    const [form, setForm] = useState(emptyForm)
    const [formError, setFormError] = useState('')
    const [openId, setOpenId] = useState(null)
    const [rec, setRec] = useState({ date: dateKey(), amount: '', method: 'cash', note: '' })
    const [recError, setRecError] = useState('')
    const [action, setAction] = useState(null) // { kind: 'waive' | 'cancel' | 'receipt', receiptId? }
    const [reason, setReason] = useState('')

    const load = useCallback(async () => {
        setError('')
        try {
            setList(await listOldDues({ status, q: search.trim() }))
        } catch (err) {
            setError(err.message || 'Could not load the old udhari')
        }
    }, [status, search])
    useEffect(() => {
        load()
    }, [load])

    const setF = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

    async function addEntry(event) {
        event.preventDefault()
        const amountPaise = rupeesToPaise(form.amount)
        if (amountPaise === null) return setFormError('Enter the amount like 1500 or 1500.50')
        setFormError('')
        try {
            await createOldDue({
                customerName: form.name.trim(),
                phone: form.phone.trim(),
                address: form.address.trim(),
                amountPaise,
                date: form.date,
                note: form.note.trim(),
            })
            setForm(emptyForm())
            await load()
        } catch (err) {
            setFormError(err.message || 'Could not save')
        }
    }

    function openEntry(entry) {
        if (openId === entry.id) return setOpenId(null)
        setOpenId(entry.id)
        setRec({ date: dateKey(), amount: paiseToInput(entry.duePaise), method: 'cash', note: '' })
        setRecError('')
        setAction(null)
    }

    async function receive(entry, amountPaise) {
        setRecError('')
        try {
            await receiveOldDue(entry.id, {
                amountPaise,
                method: rec.method,
                date: rec.date,
                note: rec.note.trim(),
            })
            setRec((r) => ({ ...r, amount: '', note: '' }))
            await load()
        } catch (err) {
            setRecError(err.message || 'Could not save the payment')
        }
    }

    function submitReceipt(event, entry) {
        event.preventDefault()
        const paise = rupeesToPaise(rec.amount)
        if (paise === null) return setRecError('Enter the amount received like 500 or 500.50')
        receive(entry, paise)
    }

    async function confirmAction(entry) {
        setRecError('')
        try {
            if (action.kind === 'waive') await waiveOldDue(entry.id, reason.trim())
            else if (action.kind === 'cancel') await cancelOldDue(entry.id, reason.trim())
            else await cancelOldDueReceipt(entry.id, action.receiptId, reason.trim())
            setAction(null)
            setReason('')
            await load()
        } catch (err) {
            setRecError(err.message || 'Could not save')
        }
    }

    const startAction = (a) => {
        setAction(a)
        setReason('')
    }

    return (
        <div className="space-y-4" data-testid="owner-old-udhari">
            <form onSubmit={addEntry} className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">Add an old udhari</h3>
                <p className="text-sm text-slate-600">
                    For money a customer owed before you started using this software. No bill is made and the stock does not change.
                </p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField label="Customer name" htmlFor="od-name">
                        <input id="od-name" className={inputClass} value={form.name} onChange={setF('name')} />
                    </FormField>
                    <FormField label="Mobile number (optional)" htmlFor="od-phone">
                        <input id="od-phone" inputMode="tel" className={inputClass} value={form.phone} onChange={setF('phone')} />
                    </FormField>
                    <FormField label="Address (optional)" htmlFor="od-address">
                        <input id="od-address" className={inputClass} maxLength={200} value={form.address} onChange={setF('address')} />
                    </FormField>
                    <FormField label="Amount he owes (₹)" htmlFor="od-amount">
                        <input id="od-amount" inputMode="decimal" className={inputClass} value={form.amount} onChange={setF('amount')} />
                    </FormField>
                    <FormField label="Date of the udhari" htmlFor="od-date">
                        <input id="od-date" type="date" className={inputClass} value={form.date} onChange={setF('date')} />
                    </FormField>
                    <FormField label="Note (optional)" htmlFor="od-note">
                        <input id="od-note" className={inputClass} maxLength={200} value={form.note} onChange={setF('note')} />
                    </FormField>
                </div>
                {formError && (
                    <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">
                        {formError}
                    </p>
                )}
                <button type="submit" className={primaryButton} disabled={!form.name.trim() || !form.amount.trim()}>
                    Add old udhari
                </button>
            </form>

            <section className="space-y-2 rounded-xl bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold">Old udhari list</h3>
                    <select aria-label="Show" className={inputClass + ' max-w-40'} value={status} onChange={(e) => setStatus(e.target.value)}>
                        <option value="open">Still to receive</option>
                        <option value="closed">Fully received</option>
                        <option value="all">All</option>
                    </select>
                </div>
                <input
                    aria-label="Search old udhari"
                    className={inputClass}
                    placeholder="Search by name, mobile number or address"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
                {error && (
                    <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">
                        {error}
                    </p>
                )}
                {list && (
                    <p className="text-sm text-slate-600">
                        Still to receive: <strong data-testid="old-due-total">{rupees(list.totalDuePaise)}</strong>
                    </p>
                )}
                {list && list.items.length === 0 && <p className="text-sm text-slate-500">Nothing here.</p>}

                <ul className="space-y-2">
                    {(list?.items ?? []).map((entry) => (
                        <li key={entry.id} className="rounded-lg border border-slate-200 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <p className="font-medium">{entry.customerName}</p>
                                    <p className="text-xs text-slate-500">
                                        {entry.phone ? `${entry.phone} · ` : ''}
                                        {entry.address ? `${entry.address} · ` : ''}since {entry.date} · old amount {rupees(entry.amountPaise)}
                                        {entry.note ? ` · ${entry.note}` : ''}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className={`font-semibold ${entry.duePaise > 0 ? 'text-amber-700' : 'text-green-700'}`}>
                                        {entry.duePaise > 0 ? `Owes ${rupees(entry.duePaise)}` : 'Fully received'}
                                    </span>
                                    <button type="button" className={secondaryButton} onClick={() => openEntry(entry)}>
                                        {openId === entry.id ? 'Close' : 'Open'}
                                    </button>
                                </div>
                            </div>

                            {openId === entry.id && (
                                <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
                                    {entry.duePaise > 0 && (
                                        <form onSubmit={(e) => submitReceipt(e, entry)} className="space-y-2">
                                            <div className="grid gap-2 sm:grid-cols-4">
                                                <input aria-label="Date received" type="date" className={inputClass} value={rec.date} onChange={(e) => setRec({ ...rec, date: e.target.value })} />
                                                <input aria-label="Amount received" inputMode="decimal" placeholder="Amount ₹" className={inputClass} value={rec.amount} onChange={(e) => setRec({ ...rec, amount: e.target.value })} />
                                                <select aria-label="Received by" className={inputClass} value={rec.method} onChange={(e) => setRec({ ...rec, method: e.target.value })}>
                                                    {METHODS.map(([id, label]) => (
                                                        <option key={id} value={id}>
                                                            {label}
                                                        </option>
                                                    ))}
                                                </select>
                                                <input aria-label="Receipt note" placeholder="Note" className={inputClass} value={rec.note} onChange={(e) => setRec({ ...rec, note: e.target.value })} />
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                <button type="submit" className={primaryButton}>
                                                    Receive this amount
                                                </button>
                                                <button type="button" className={secondaryButton} onClick={() => receive(entry, entry.duePaise)}>
                                                    Full payment received ({rupees(entry.duePaise)})
                                                </button>
                                            </div>
                                        </form>
                                    )}
                                    {recError && (
                                        <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">
                                            {recError}
                                        </p>
                                    )}

                                    <div>
                                        <p className="text-sm font-medium">Received so far: {rupees(entry.receivedPaise)}</p>
                                        {entry.waivedPaise > 0 && (
                                            <p className="text-xs text-slate-500">
                                                Let go: {rupees(entry.waivedPaise)} ({entry.waiveReason})
                                            </p>
                                        )}
                                        <ul className="text-sm">
                                            {entry.receipts.map((r) => (
                                                <li key={r.id} className={`flex flex-wrap items-center justify-between gap-2 py-1 ${r.status === 'cancelled' ? 'text-slate-400 line-through' : ''}`}>
                                                    <span>
                                                        {r.date} · {rupees(r.amountPaise)} · {methodLabel(r.method)}
                                                        {r.note ? ` · ${r.note}` : ''}
                                                    </span>
                                                    {r.status === 'active' && (
                                                        <button type="button" className={dangerButton} onClick={() => startAction({ kind: 'receipt', receiptId: r.id })}>
                                                            Cancel
                                                        </button>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>

                                    <div className="flex flex-wrap gap-3 text-sm">
                                        {entry.duePaise > 0 && (
                                            <button type="button" className="underline" onClick={() => startAction({ kind: 'waive' })}>
                                                He will not pay the rest (let it go)
                                            </button>
                                        )}
                                        {entry.receivedPaise === 0 && (
                                            <button type="button" className="text-red-600 underline" onClick={() => startAction({ kind: 'cancel' })}>
                                                This entry was a mistake (cancel it)
                                            </button>
                                        )}
                                    </div>

                                    {action && (
                                        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2">
                                            <span className="text-sm">
                                                {action.kind === 'waive' ? `Let the remaining ${rupees(entry.duePaise)} go?` : action.kind === 'cancel' ? 'Cancel this entry?' : 'Cancel this receipt?'}
                                            </span>
                                            <input aria-label="Reason" className={inputClass + ' max-w-60'} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
                                            <button type="button" className={dangerButton} disabled={reason.trim().length < 3} onClick={() => confirmAction(entry)}>
                                                Confirm
                                            </button>
                                            <button type="button" className={secondaryButton} onClick={() => setAction(null)}>
                                                No
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    )
}