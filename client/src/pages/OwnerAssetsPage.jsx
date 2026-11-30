import { useCallback, useEffect, useState } from 'react'
import FormField from '../components/FormField'
import { inputClass, primaryButton, secondaryButton } from '../components/styles'
import { createAsset, listAssets, updateAsset } from '../owner/accountsApi'
import { dateKey, rupeesToPaise } from '../owner/expenseUtils'
import { rupees } from '../owner/format'

export default function OwnerAssetsPage() {
    const [items, setItems] = useState(null)
    const [error, setError] = useState('')
    const [form, setForm] = useState({ name: '', value: '', date: dateKey() })
    const [formError, setFormError] = useState('')

    const load = useCallback(async () => {
        try {
            setItems((await listAssets()).items)
        } catch (err) {
            setError(err.message || 'Could not load the assets')
        }
    }, [])
    useEffect(() => {
        load()
    }, [load])

    async function add(event) {
        event.preventDefault()
        const valuePaise = rupeesToPaise(form.value, { allowZero: true })
        if (valuePaise === null) return setFormError('Enter the value as a number')
        setFormError('')
        try {
            await createAsset({ name: form.name.trim(), valuePaise, boughtOn: form.date })
            setForm({ name: '', value: '', date: dateKey() })
            await load()
        } catch (err) {
            setFormError(err.message || 'Could not save')
        }
    }

    const total = (items ?? []).filter((a) => a.status === 'active').reduce((s, a) => s + a.valuePaise, 0)

    return (
        <div className="space-y-4" data-testid="owner-assets">
            <form onSubmit={add} className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">Add furniture or equipment</h3>
                <div className="grid gap-3 sm:grid-cols-3">
                    <FormField label="Name" htmlFor="as-name"><input id="as-name" className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Display racks" /></FormField>
                    <FormField label="Value (₹)" htmlFor="as-value"><input id="as-value" inputMode="decimal" className={inputClass} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></FormField>
                    <FormField label="Bought on" htmlFor="as-date"><input id="as-date" type="date" className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></FormField>
                </div>
                {formError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{formError}</p>}
                <button type="submit" className={primaryButton} disabled={!form.name.trim()}>Add</button>
            </form>
            <section className="rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">Your assets</h3>
                {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
                {items && <p className="text-sm text-slate-600">Total value: <strong data-testid="assets-total">{rupees(total)}</strong></p>}
                {items && items.length === 0 && <p className="mt-2 text-sm text-slate-500">Nothing added yet.</p>}
                <ul className="mt-2 space-y-2">
                    {(items ?? []).map((a) => (
                        <li key={a.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 ${a.status === 'gone' ? 'bg-slate-50 text-slate-400 line-through' : ''}`}>
                            <span>{a.name} · {rupees(a.valuePaise)}{a.boughtOn ? ` · ${a.boughtOn}` : ''}</span>
                            <button type="button" className={secondaryButton} onClick={async () => { await updateAsset(a.id, { status: a.status === 'active' ? 'gone' : 'active' }); load() }}>
                                {a.status === 'active' ? 'Sold / thrown away' : 'Bring back'}
                            </button>
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    )
}