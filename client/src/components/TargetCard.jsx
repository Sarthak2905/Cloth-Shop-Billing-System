import { useEffect, useState } from 'react'
import { getTarget, saveTarget } from '../owner/accountsApi'
import { rupeesToPaise, paiseToInput } from '../owner/expenseUtils'
import { rupees } from '../owner/format'

// This month's sales against the owner's target. If the target cannot be loaded, the
// card simply stays hidden: it never gets in the way of the dashboard.
export default function TargetCard({ monthSalesPaise }) {
    const [target, setTarget] = useState(null)
    const [editing, setEditing] = useState(false)
    const [text, setText] = useState('')
    const [error, setError] = useState('')

    useEffect(() => {
        let alive = true
        getTarget()
            .then((r) => alive && setTarget(r.monthlyTargetPaise))
            .catch(() => { })
        return () => {
            alive = false
        }
    }, [])

    if (target === null) return null

    async function save(event) {
        event.preventDefault()
        const paise = rupeesToPaise(text || '0', { allowZero: true })
        if (paise === null) return setError('Enter the target as a number')
        try {
            await saveTarget(paise)
            setTarget(paise)
            setEditing(false)
            setError('')
        } catch (err) {
            setError(err.message || 'Could not save the target')
        }
    }

    const pct = target > 0 ? Math.min(100, Math.round((monthSalesPaise / target) * 100)) : 0

    return (
        <section className="rounded-xl bg-white p-4 shadow-sm" data-testid="target-card">
            <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">This month's target</p>
                <button
                    type="button"
                    className="text-sm font-medium text-blue-700"
                    onClick={() => {
                        setEditing((v) => !v)
                        setText(paiseToInput(target))
                    }}
                >
                    {target > 0 ? 'Change' : 'Set a target'}
                </button>
            </div>
            {editing && (
                <form onSubmit={save} className="mt-2 flex gap-2">
                    <input aria-label="Monthly target" inputMode="decimal" className="w-full rounded-lg border border-slate-300 px-3 py-2" value={text} onChange={(e) => setText(e.target.value)} />
                    <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white">Save</button>
                </form>
            )}
            {error && <p role="alert" className="mt-1 text-sm text-red-600">{error}</p>}
            {target > 0 && (
                <>
                    <p className="mt-1 text-lg font-bold">
                        {rupees(monthSalesPaise)} <span className="text-sm font-normal text-slate-500">of {rupees(target)} ({pct}%)</span>
                    </p>
                    <div className="mt-2 h-2 rounded-full bg-slate-100">
                        <div className="h-2 rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                    </div>
                </>
            )}
        </section>
    )
}