import { useCallback, useEffect, useState } from 'react'
import FormField from '../components/FormField'
import { dangerButton, inputClass, primaryButton, secondaryButton } from '../components/styles'
import { METHODS, dateKey, methodLabel, rupeesToPaise } from '../owner/expenseUtils'
import { rupees } from '../owner/format'
import { lineTotalPaise, quantityToStored, storedToQuantity } from '../owner/purchaseUtils'
import { cancelPurchase, createPurchase, listPurchases, listSuppliers, searchPurchaseItems } from '../owner/supplierApi'

export default function OwnerPurchasesPage() {
    const [suppliers, setSuppliers] = useState([])
    const [purchases, setPurchases] = useState(null)
    const [error, setError] = useState('')

    const [supplierId, setSupplierId] = useState('')
    const [date, setDate] = useState(dateKey())
    const [billNo, setBillNo] = useState('')
    const [paid, setPaid] = useState('')
    const [method, setMethod] = useState('cash')
    const [updateCost, setUpdateCost] = useState(false)
    const [lines, setLines] = useState([])
    const [search, setSearch] = useState('')
    const [found, setFound] = useState([])
    const [formError, setFormError] = useState('')
    const [saving, setSaving] = useState(false)
    const [cancelId, setCancelId] = useState(null)
    const [reason, setReason] = useState('')

    const load = useCallback(async () => {
        try {
            const [s, p] = await Promise.all([listSuppliers({ status: 'active' }), listPurchases({})])
            setSuppliers(s.items)
            setPurchases(p)
        } catch (err) {
            setError(err.message || 'Could not load the purchases')
        }
    }, [])
    useEffect(() => {
        load()
    }, [load])

    async function runSearch(event) {
        event?.preventDefault()
        if (!search.trim()) return
        try {
            setFound((await searchPurchaseItems(search.trim())).items)
        } catch (err) {
            setFormError(err.message || 'Search failed')
        }
    }

    function addItem(item) {
        setLines((ls) =>
            ls.some((l) => l.variantId === item.variantId)
                ? ls
                : [...ls, { ...item, qty: '', cost: String(item.costPaise / 100) }],
        )
        setFound([])
        setSearch('')
    }
    const patchLine = (id, patch) => setLines((ls) => ls.map((l) => (l.variantId === id ? { ...l, ...patch } : l)))

    const parsed = lines.map((l) => ({
        stored: quantityToStored(l.unit, l.qty),
        costPaise: rupeesToPaise(l.cost, { allowZero: true }),
    }))
    const total = lines.reduce((sum, l, i) => {
        const p = parsed[i]
        return p.stored && p.costPaise !== null ? sum + lineTotalPaise(l.unit, p.costPaise, p.stored) : sum
    }, 0)

    async function save(event) {
        event.preventDefault()
        if (!supplierId) return setFormError('Choose the supplier')
        if (lines.length === 0) return setFormError('Add at least one item')
        for (let i = 0; i < lines.length; i += 1) {
            if (!parsed[i].stored) return setFormError(`Enter a valid quantity for ${lines[i].productName}`)
            if (parsed[i].costPaise === null) return setFormError(`Enter a valid cost for ${lines[i].productName}`)
        }
        let paidPaise = 0
        if (paid.trim()) {
            paidPaise = rupeesToPaise(paid, { allowZero: true })
            if (paidPaise === null) return setFormError('Enter the paid amount as a number')
        }
        setSaving(true)
        setFormError('')
        try {
            await createPurchase({
                supplierId,
                date,
                billNo: billNo.trim(),
                lines: lines.map((l, i) => ({ variantId: l.variantId, quantity: parsed[i].stored, costPaise: parsed[i].costPaise })),
                paidPaise,
                method,
                updateCost,
            })
            setLines([])
            setBillNo('')
            setPaid('')
            await load()
        } catch (err) {
            setFormError(err.message || 'Could not save the purchase')
        } finally {
            setSaving(false)
        }
    }

    async function confirmCancel(id) {
        setError('')
        try {
            await cancelPurchase(id, reason.trim())
            setCancelId(null)
            setReason('')
            await load()
        } catch (err) {
            setError(err.message || 'Could not cancel the purchase')
        }
    }

    return (
        <div className="space-y-4" data-testid="owner-purchases">
            <form onSubmit={save} className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">New purchase (adds stock)</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <FormField label="Supplier" htmlFor="pur-sup">
                        <select id="pur-sup" className={inputClass} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                            <option value="">Choose…</option>
                            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </FormField>
                    <FormField label="Date" htmlFor="pur-date">
                        <input id="pur-date" type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
                    </FormField>
                    <FormField label="Supplier bill no." htmlFor="pur-bill">
                        <input id="pur-bill" className={inputClass} value={billNo} onChange={(e) => setBillNo(e.target.value)} />
                    </FormField>
                </div>

                <div className="flex flex-wrap items-end gap-2">
                    <FormField label="Find item (barcode, SKU or name)" htmlFor="pur-search">
                        <input
                            id="pur-search"
                            className={inputClass}
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') runSearch(e) }}
                        />
                    </FormField>
                    <button type="button" className={secondaryButton} onClick={runSearch}>Search</button>
                </div>
                {found.length > 0 && (
                    <ul className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 text-sm">
                        {found.map((it) => (
                            <li key={it.variantId}>
                                <button type="button" className="flex w-full justify-between px-3 py-2 text-left hover:bg-slate-100" onClick={() => addItem(it)}>
                                    <span>{it.productName} {it.size && `· ${it.size}`} · {it.barcode}</span>
                                    <span className="text-slate-500">stock {storedToQuantity(it.unit, it.currentStock)}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}

                {lines.length > 0 && (
                    <ul className="space-y-2">
                        {lines.map((l) => (
                            <li key={l.variantId} className="grid items-center gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[1fr_8rem_8rem_auto]">
                                <span className="text-sm">{l.productName} {l.size && `· ${l.size}`} <span className="text-xs text-slate-500">{l.barcode}</span></span>
                                <input aria-label={`Quantity ${l.productName}`} inputMode="decimal" placeholder={l.unit === 'meter' ? 'Meters' : 'Qty'} className={inputClass} value={l.qty} onChange={(e) => patchLine(l.variantId, { qty: e.target.value })} />
                                <input aria-label={`Cost ${l.productName}`} inputMode="decimal" placeholder={l.unit === 'meter' ? '₹ per meter' : '₹ each'} className={inputClass} value={l.cost} onChange={(e) => patchLine(l.variantId, { cost: e.target.value })} />
                                <button type="button" className={secondaryButton} onClick={() => setLines((ls) => ls.filter((x) => x.variantId !== l.variantId))}>Remove</button>
                            </li>
                        ))}
                    </ul>
                )}

                <div className="grid gap-3 sm:grid-cols-3">
                    <FormField label="Paid now (₹)" htmlFor="pur-paid">
                        <input id="pur-paid" inputMode="decimal" className={inputClass} value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="0" />
                    </FormField>
                    <FormField label="Paid by" htmlFor="pur-method">
                        <select id="pur-method" className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>
                            {METHODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                        </select>
                    </FormField>
                    <p className="self-end text-lg font-bold" data-testid="purchase-total">Total {rupees(total)}</p>
                </div>
                <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={updateCost} onChange={(e) => setUpdateCost(e.target.checked)} />
                    Also set these as the items' new cost price (affects profit of future sales only)
                </label>
                {formError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{formError}</p>}
                <button type="submit" className={primaryButton} disabled={saving}>{saving ? 'Saving…' : 'Save purchase'}</button>
            </form>

            <section className="rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">Purchases</h3>
                {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
                {purchases && purchases.items.length === 0 && <p className="mt-2 text-sm text-slate-500">No purchases yet.</p>}
                <ul className="mt-2 space-y-2">
                    {(purchases?.items ?? []).map((p) => {
                        const cancelled = p.status === 'cancelled'
                        return (
                            <li key={p.id} className={`rounded-lg border border-slate-200 p-3 ${cancelled ? 'bg-slate-50 text-slate-400' : ''}`}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <p className={`font-medium ${cancelled ? 'line-through' : ''}`}>{p.supplierName} · {rupees(p.totalPaise)}</p>
                                        <p className="text-xs">{p.date} · bill {p.billNo || '-'} · paid {rupees(p.paidPaise)} ({methodLabel(p.method)}) · due {rupees(p.duePaise)}</p>
                                        <p className="text-xs">{p.lines.map((l) => `${l.productName} ${l.size} × ${storedToQuantity(l.unit, l.quantity)}`).join(', ')}</p>
                                        {cancelled && <p className="text-xs">Cancelled: {p.cancelReason}</p>}
                                    </div>
                                    {!cancelled && <button type="button" className={dangerButton} onClick={() => { setCancelId(p.id); setReason('') }}>Cancel</button>}
                                </div>
                                {cancelId === p.id && (
                                    <div className="mt-2 flex flex-wrap items-end gap-2">
                                        <input aria-label="Reason for cancelling" className={`${inputClass} max-w-xs`} placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
                                        <button type="button" className={dangerButton} disabled={reason.trim().length < 3} onClick={() => confirmCancel(p.id)}>Confirm cancel (removes the stock)</button>
                                        <button type="button" className={secondaryButton} onClick={() => setCancelId(null)}>Keep it</button>
                                    </div>
                                )}
                            </li>
                        )
                    })}
                </ul>
            </section>
        </div>
    )
}