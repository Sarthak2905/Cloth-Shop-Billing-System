import { useCallback, useEffect, useState } from 'react'
import FormField from '../components/FormField'
import { dangerButton, inputClass, primaryButton, secondaryButton } from '../components/styles'
import { cancelExpense, createExpense, expenseSummary, listExpenses, updateExpense } from '../owner/expenseApi'
import {
    CATEGORIES,
    METHODS,
    categoryLabel,
    dateKey,
    defaultPeriodValue,
    methodLabel,
    paiseToInput,
    periodRange,
    rupeesToPaise,
} from '../owner/expenseUtils'
import { rupees } from '../owner/format'

const emptyForm = () => ({ date: dateKey(), category: 'rent', amount: '', method: 'cash', note: '' })

export default function OwnerExpensesPage() {
    const [period, setPeriod] = useState('month')
    const [value, setValue] = useState(() => defaultPeriodValue('month'))
    const [toValue, setToValue] = useState(() => defaultPeriodValue('day'))
    const [summary, setSummary] = useState(null)
    const [list, setList] = useState(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)

    const [form, setForm] = useState(emptyForm)
    const [editingId, setEditingId] = useState(null)
    const [formError, setFormError] = useState('')
    const [saving, setSaving] = useState(false)

    const [cancelId, setCancelId] = useState(null)
    const [cancelReason, setCancelReason] = useState('')

    const load = useCallback(async () => {
        if (!value || (period === 'range' && !toValue)) return
        if (period === 'range' && toValue < value) {
            setError('The "To" date must be on or after the "From" date')
            return
        }
        setLoading(true)
        setError('')
        try {
            const range = period === 'range' ? { from: value, to: toValue } : periodRange(period, value)
            const [s, l] = await Promise.all([expenseSummary(range), listExpenses(range)])
            setSummary(s)
            setList(l)
        } catch (err) {
            setError(err.message || 'Could not load the expenses')
        } finally {
            setLoading(false)
        }
    }, [period, value, toValue])

    useEffect(() => {
        load()
    }, [load])

    function changePeriod(next) {
        setPeriod(next)
        setValue(defaultPeriodValue(next === 'range' ? 'day' : next))
        if (next === 'range') setToValue(defaultPeriodValue('day'))
    }

    const setField = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }))

    function startEdit(expense) {
        setEditingId(expense.id)
        setFormError('')
        setForm({
            date: expense.date,
            category: expense.category,
            amount: paiseToInput(expense.amountPaise),
            method: expense.method,
            note: expense.note,
        })
        window.scrollTo?.({ top: 0, behavior: 'smooth' })
    }

    function resetForm() {
        setEditingId(null)
        setFormError('')
        setForm(emptyForm())
    }

    async function submit(event) {
        event.preventDefault()
        const amountPaise = rupeesToPaise(form.amount)
        if (amountPaise === null) {
            setFormError('Enter a valid amount, for example 250 or 250.50')
            return
        }
        if (!form.date) {
            setFormError('Choose the date')
            return
        }
        setSaving(true)
        setFormError('')
        const data = {
            date: form.date,
            category: form.category,
            amountPaise,
            method: form.method,
            note: form.note.trim(),
        }
        try {
            if (editingId) await updateExpense(editingId, data)
            else await createExpense(data)
            resetForm()
            await load()
        } catch (err) {
            setFormError(err.message || 'Could not save the expense')
        } finally {
            setSaving(false)
        }
    }

    async function confirmCancel(id) {
        setError('')
        try {
            await cancelExpense(id, cancelReason.trim())
            setCancelId(null)
            setCancelReason('')
            await load()
        } catch (err) {
            setError(err.message || 'Could not cancel the expense')
        }
    }

    const valueLabel = period === 'day' ? 'Day' : period === 'range' ? 'From' : period === 'month' ? 'Month' : 'Year'

    return (
        <div className="space-y-4" data-testid="owner-expenses">
            <form onSubmit={submit} className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">{editingId ? 'Edit expense' : 'Add an expense'}</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <FormField label="Date" htmlFor="exp-date">
                        <input id="exp-date" type="date" className={inputClass} value={form.date} onChange={setField('date')} />
                    </FormField>
                    <FormField label="Category" htmlFor="exp-category">
                        <select id="exp-category" className={inputClass} value={form.category} onChange={setField('category')}>
                            {CATEGORIES.map(([id, label]) => (
                                <option key={id} value={id}>
                                    {label}
                                </option>
                            ))}
                        </select>
                    </FormField>
                    <FormField label="Amount (₹)" htmlFor="exp-amount">
                        <input
                            id="exp-amount"
                            inputMode="decimal"
                            className={inputClass}
                            value={form.amount}
                            onChange={setField('amount')}
                            placeholder="e.g. 250"
                        />
                    </FormField>
                    <FormField label="Paid by" htmlFor="exp-method">
                        <select id="exp-method" className={inputClass} value={form.method} onChange={setField('method')}>
                            {METHODS.map(([id, label]) => (
                                <option key={id} value={id}>
                                    {label}
                                </option>
                            ))}
                        </select>
                    </FormField>
                </div>
                <FormField label="Note (optional)" htmlFor="exp-note">
                    <input
                        id="exp-note"
                        className={inputClass}
                        value={form.note}
                        maxLength={200}
                        onChange={setField('note')}
                        placeholder="e.g. November rent"
                    />
                </FormField>
                {formError && (
                    <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">
                        {formError}
                    </p>
                )}
                <div className="flex gap-2">
                    <button type="submit" className={primaryButton} disabled={saving}>
                        {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add expense'}
                    </button>
                    {editingId && (
                        <button type="button" className={secondaryButton} onClick={resetForm}>
                            Cancel edit
                        </button>
                    )}
                </div>
            </form>

            <section className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-end gap-3">
                    <FormField label="Show" htmlFor="exp-period">
                        <select id="exp-period" className={inputClass} value={period} onChange={(e) => changePeriod(e.target.value)}>
                            <option value="day">One day</option>
                            <option value="range">Date range</option>
                            <option value="month">One month</option>
                            <option value="year">One year</option>
                        </select>
                    </FormField>
                    <FormField label={valueLabel} htmlFor="exp-value">
                        {period === 'year' ? (
                            <input
                                id="exp-value"
                                type="number"
                                min="2000"
                                max="2100"
                                className={inputClass}
                                value={value}
                                onChange={(e) => setValue(e.target.value)}
                            />
                        ) : (
                            <input
                                id="exp-value"
                                type={period === 'day' || period === 'range' ? 'date' : 'month'}
                                className={inputClass}
                                value={value}
                                onChange={(e) => setValue(e.target.value)}
                            />
                        )}
                    </FormField>
                    {period === 'range' && (
                        <FormField label="To" htmlFor="exp-to">
                            <input
                                id="exp-to"
                                type="date"
                                className={inputClass}
                                value={toValue}
                                onChange={(e) => setToValue(e.target.value)}
                            />
                        </FormField>
                    )}
                    <button type="button" className={secondaryButton} onClick={load} disabled={loading}>
                        {loading ? 'Loading…' : 'Refresh'}
                    </button>
                </div>

                {error && (
                    <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">
                        {error}
                    </p>
                )}

                {summary && (
                    <div data-testid="expense-summary">
                        <p className="text-sm text-slate-500">Total expenses</p>
                        <p className="text-3xl font-bold" data-testid="expense-total">
                            {rupees(summary.totalPaise)}
                        </p>
                        <p className="text-xs text-slate-500">{summary.count} entries. Cancelled ones are not counted.</p>
                        {summary.byCategory.length > 0 && (
                            <ul className="mt-2 divide-y divide-slate-100 text-sm">
                                {summary.byCategory.map((row) => (
                                    <li key={row.category} className="flex justify-between py-1.5">
                                        <span>
                                            {categoryLabel(row.category)}
                                            <span className="ml-2 text-xs text-slate-500">{row.count}×</span>
                                        </span>
                                        <span className="font-medium">{rupees(row.totalPaise)}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}
            </section>

            <section className="rounded-xl bg-white p-4 shadow-sm">
                <h3 className="text-base font-semibold">Entries</h3>
                {list && list.items.length === 0 && <p className="mt-2 text-sm text-slate-500">No expenses for this period.</p>}
                <ul className="mt-2 space-y-2">
                    {(list?.items ?? []).map((e) => {
                        const cancelled = e.status === 'cancelled'
                        return (
                            <li key={e.id} className={`rounded-lg border border-slate-200 p-3 ${cancelled ? 'bg-slate-50 text-slate-400' : ''}`}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <p className={`font-medium ${cancelled ? 'line-through' : ''}`}>
                                            {categoryLabel(e.category)} · {rupees(e.amountPaise)}
                                        </p>
                                        <p className="text-xs">
                                            {e.date} · {methodLabel(e.method)}
                                            {e.note ? ` · ${e.note}` : ''}
                                        </p>
                                        {cancelled && <p className="text-xs">Cancelled: {e.cancelReason}</p>}
                                    </div>
                                    {!cancelled && (
                                        <div className="flex gap-2">
                                            <button type="button" className={secondaryButton} onClick={() => startEdit(e)}>
                                                Edit
                                            </button>
                                            <button
                                                type="button"
                                                className={dangerButton}
                                                onClick={() => {
                                                    setCancelId(e.id)
                                                    setCancelReason('')
                                                }}
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    )}
                                </div>
                                {cancelId === e.id && (
                                    <div className="mt-2 flex flex-wrap items-end gap-2">
                                        <input
                                            aria-label="Reason for cancelling"
                                            className={`${inputClass} max-w-xs`}
                                            placeholder="Reason (required)"
                                            value={cancelReason}
                                            onChange={(ev) => setCancelReason(ev.target.value)}
                                        />
                                        <button
                                            type="button"
                                            className={dangerButton}
                                            disabled={cancelReason.trim().length < 3}
                                            onClick={() => confirmCancel(e.id)}
                                        >
                                            Confirm cancel
                                        </button>
                                        <button type="button" className={secondaryButton} onClick={() => setCancelId(null)}>
                                            Keep it
                                        </button>
                                    </div>
                                )}
                            </li>
                        )
                    })}
                </ul>
                {list && list.total > list.items.length && (
                    <p className="mt-2 text-xs text-slate-500">Showing the first {list.items.length} of {list.total}.</p>
                )}
            </section>
        </div>
    )
}