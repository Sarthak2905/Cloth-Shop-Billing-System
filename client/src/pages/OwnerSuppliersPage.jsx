import { useCallback, useEffect, useState } from 'react'
import FormField from '../components/FormField'
import { dangerButton, inputClass, primaryButton, secondaryButton } from '../components/styles'
import { METHODS, dateKey, methodLabel, rupeesToPaise } from '../owner/expenseUtils'
import { rupees } from '../owner/format'
import {
    cancelSupplierPayment,
    createSupplier,
    getSupplier,
    listSuppliers,
    paySupplier,
    updateSupplier,
} from '../owner/supplierApi'

const emptyForm = { name: '', phone: '', address: '', gstin: '', opening: '' }

export default function OwnerSuppliersPage() {
    const [list, setList] = useState(null)
    const [showInactive, setShowInactive] = useState(false)
    const [error, setError] = useState('')
    const [form, setForm] = useState(emptyForm)
    const [formError, setFormError] = useState('')
    const [openId, setOpenId] = useState(null)
    const [detail, setDetail] = useState(null)
    const [pay, setPay] = useState({ date: dateKey(), amount: '', method: 'cash', note: '' })
    const [payError, setPayError] = useState('')
    const [cancelId, setCancelId] = useState(null)
    const [reason, setReason] = useState('')

    const load = useCallback(async () => {
        setError('')
        try {
            setList(await listSuppliers({ status: showInactive ? 'all' : 'active' }))
        } catch (err) {
            setError(err.message || 'Could not load the suppliers')
        }
    }, [showInactive])
    useEffect(() => {
        load()
    }, [load])

    const loadDetail = useCallback(async (id) => {
        try {
            setDetail(await getSupplier(id))
        } catch (err) {
            setError(err.message || 'Could not load this supplier')
        }
    }, [])
    useEffect(() => {
        if (openId) loadDetail(openId)
        else setDetail(null)
    }, [openId, loadDetail])

    const setF = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

    async function addSupplier(event) {
        event.preventDefault()
        let opening = 0
        if (form.opening.trim()) {
            opening = rupeesToPaise(form.opening)
            if (opening === null) return setFormError('Enter the old balance as a number, or leave it empty')
        }
        setFormError('')
        try {
            await createSupplier({
                name: form.name.trim(),
                phone: form.phone.trim(),
                address: form.address.trim(),
                gstin: form.gstin.trim(),
                openingBalancePaise: opening,
            })
            setForm(emptyForm)
            await load()
        } catch (err) {
            setFormError(err.message || 'Could not save the supplier')
        }
    }

    async function submitPay(event) {
        event.preventDefault()
        const amountPaise = rupeesToPaise(pay.amount)
        if (amountPaise === null) return setPayError('Enter a valid amount')
        setPayError('')
        try {
            await paySupplier(openId, { date: pay.date, amountPaise, method: pay.method, note: pay.note.trim() })
            setPay({ date: dateKey(), amount: '', method: 'cash', note: '' })
            await Promise.all([loadDetail(openId), load()])
        } catch (err) {
            setPayError(err.message || 'Could not save the payment')
        }
    }

    async function confirmCancel(id) {
        try {
            await cancelSupplierPayment(id, reason.trim())
            setCancelId(null)
            setReason('')
            await Promise.all([loadDetail(openId), load()])
        } catch (err) {
            setPayError(err.message || 'Could not cancel the payment')
        }
    }

    async function toggleActive(s) {
        try {
            await updateSupplier(s.id, { status: s.status === 'active' ? 'inactive' : 'active' })
            await load()
        } catch (err) {
            setError(err.message || 'Could not change the supplier')
        }
    }

    const owed = (list?.items ?? []).reduce((sum, s) => sum + Math.max(0, s.balancePaise ?? 0), 0)

    return (
        <div className="space-y-4" data-testid="owner-suppliers">
            <form onSubmit={addSupplier} className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">Add a supplier</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField label="Name" htmlFor="sup-name">
                        <input id="sup-name" className={inputClass} value={form.name} onChange={setF('name')} />
                    </FormField>
                    <FormField label="Phone" htmlFor="sup-phone">
                        <input id="sup-phone" className={inputClass} value={form.phone} onChange={setF('phone')} />
                    </FormField>
                    <FormField label="GST number (optional)" htmlFor="sup-gst">
                        <input id="sup-gst" className={inputClass} value={form.gstin} onChange={setF('gstin')} />
                    </FormField>
                    <FormField label="Address (optional)" htmlFor="sup-addr">
                        <input id="sup-addr" className={inputClass} value={form.address} onChange={setF('address')} />
                    </FormField>
                    <FormField label="Old balance we owe (₹)" htmlFor="sup-open">
                        <input id="sup-open" inputMode="decimal" className={inputClass} value={form.opening} onChange={setF('opening')} placeholder="0" />
                    </FormField>
                </div>
                {formError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{formError}</p>}
                <button type="submit" className={primaryButton} disabled={!form.name.trim()}>Add supplier</button>
            </form>

            <section className="space-y-2 rounded-xl bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold">Suppliers</h3>
                    <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
                        Show inactive
                    </label>
                </div>
                {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
                {list && <p className="text-sm text-slate-600">We owe suppliers in total: <strong data-testid="payable-total">{rupees(owed)}</strong></p>}
                {list && list.items.length === 0 && <p className="text-sm text-slate-500">No suppliers yet.</p>}
                <ul className="space-y-2">
                    {(list?.items ?? []).map((s) => (
                        <li key={s.id} className="rounded-lg border border-slate-200 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <p className="font-medium">{s.name}{s.status === 'inactive' ? ' (inactive)' : ''}</p>
                                    <p className="text-xs text-slate-500">{s.phone}</p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className={`font-semibold ${s.balancePaise > 0 ? 'text-red-600' : 'text-slate-700'}`}>
                                        {s.balancePaise > 0 ? 'We owe ' : s.balancePaise < 0 ? 'Advance ' : ''}{rupees(Math.abs(s.balancePaise))}
                                    </span>
                                    <button type="button" className={secondaryButton} onClick={() => setOpenId(openId === s.id ? null : s.id)}>
                                        {openId === s.id ? 'Close' : 'Open'}
                                    </button>
                                    <button type="button" className={secondaryButton} onClick={() => toggleActive(s)}>
                                        {s.status === 'active' ? 'Make inactive' : 'Make active'}
                                    </button>
                                </div>
                            </div>

                            {openId === s.id && detail && (
                                <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
                                    <form onSubmit={submitPay} className="grid gap-2 sm:grid-cols-5">
                                        <input aria-label="Payment date" type="date" className={inputClass} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} />
                                        <input aria-label="Payment amount" inputMode="decimal" placeholder="Amount ₹" className={inputClass} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
                                        <select aria-label="Paid by" className={inputClass} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                                            {METHODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                                        </select>
                                        <input aria-label="Payment note" placeholder="Note" className={inputClass} value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} />
                                        <button type="submit" className={primaryButton}>Pay supplier</button>
                                    </form>
                                    {payError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{payError}</p>}

                                    <div>
                                        <p className="text-sm font-medium">Payments</p>
                                        {detail.payments.length === 0 && <p className="text-xs text-slate-500">None yet.</p>}
                                        <ul className="text-sm">
                                            {detail.payments.map((p) => (
                                                <li key={p.id} className={`flex flex-wrap items-center justify-between gap-2 py-1 ${p.status === 'cancelled' ? 'text-slate-400 line-through' : ''}`}>
                                                    <span>{p.date} · {rupees(p.amountPaise)} · {methodLabel(p.method)}{p.note ? ` · ${p.note}` : ''}</span>
                                                    {p.status === 'active' && (cancelId === p.id ? (
                                                        <span className="flex gap-2">
                                                            <input aria-label="Reason for cancelling" className={inputClass} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
                                                            <button type="button" className={dangerButton} disabled={reason.trim().length < 3} onClick={() => confirmCancel(p.id)}>Confirm</button>
                                                        </span>
                                                    ) : (
                                                        <button type="button" className={dangerButton} onClick={() => { setCancelId(p.id); setReason('') }}>Cancel</button>
                                                    ))}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                    <div>
                                        <p className="text-sm font-medium">Purchases</p>
                                        {detail.purchases.length === 0 && <p className="text-xs text-slate-500">None yet. Add one in the Purchases tab.</p>}
                                        <ul className="text-sm">
                                            {detail.purchases.map((p) => (
                                                <li key={p.id} className={p.status === 'cancelled' ? 'text-slate-400 line-through' : ''}>
                                                    {p.date} · bill {p.billNo || '-'} · {rupees(p.totalPaise)} · due {rupees(p.duePaise)}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    )
}