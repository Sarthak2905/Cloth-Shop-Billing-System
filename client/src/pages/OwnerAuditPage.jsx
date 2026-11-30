import { useCallback, useEffect, useState } from 'react'
import { inputClass, secondaryButton } from '../components/styles'
import { listAudit } from '../owner/accountsApi'

const FILTERS = [
    ['', 'Everything'],
    ['sale', 'Bills'],
    ['purchase', 'Purchases'],
    ['supplier', 'Suppliers'],
    ['expense', 'Expenses'],
    ['loan', 'Loans'],
    ['stock', 'Stock'],
    ['product', 'Products'],
    ['backup', 'Backups'],
]

const when = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

export default function OwnerAuditPage() {
    const [action, setAction] = useState('')
    const [page, setPage] = useState(1)
    const [data, setData] = useState(null)
    const [error, setError] = useState('')

    const load = useCallback(async () => {
        setError('')
        try {
            setData(await listAudit({ action, page }))
        } catch (err) {
            setError(err.message || 'Could not load the history')
        }
    }, [action, page])
    useEffect(() => {
        load()
    }, [load])

    const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1

    return (
        <section className="space-y-3 rounded-xl bg-white p-4 shadow-sm" data-testid="owner-audit">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold">Who changed what</h3>
                <select aria-label="Filter" className={`${inputClass} max-w-48`} value={action} onChange={(e) => { setAction(e.target.value); setPage(1) }}>
                    {FILTERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
            </div>
            {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
            {data && data.items.length === 0 && <p className="text-sm text-slate-500">Nothing here yet.</p>}
            <ul className="divide-y divide-slate-100 text-sm">
                {(data?.items ?? []).map((a) => (
                    <li key={a.id} className="py-2">
                        <p><strong>{a.username || 'system'}</strong> · {a.action}</p>
                        <p className="text-xs text-slate-500">{when(a.at)}{a.details && Object.keys(a.details).length ? ` · ${JSON.stringify(a.details).slice(0, 160)}` : ''}</p>
                    </li>
                ))}
            </ul>
            <div className="flex items-center justify-between text-sm">
                <button type="button" className={secondaryButton} disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>
                <span>Page {page} of {pages}</span>
                <button type="button" className={secondaryButton} disabled={page >= pages} onClick={() => setPage(page + 1)}>Older</button>
            </div>
        </section>
    )
}