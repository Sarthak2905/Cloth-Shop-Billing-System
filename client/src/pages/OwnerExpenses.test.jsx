import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('../owner/expenseApi', () => ({
    listExpenses: vi.fn(async () => ({ items: [], total: 0 })),
    expenseSummary: vi.fn(async () => ({ totalPaise: 0, count: 0, byCategory: [] })),
    createExpense: vi.fn(),
    updateExpense: vi.fn(),
    cancelExpense: vi.fn(),
}))

import * as api from '../owner/expenseApi'
import OwnerExpensesPage from './OwnerExpensesPage'

beforeEach(() => vi.clearAllMocks())

test('a date range asks for expenses between the two dates', async () => {
    render(<OwnerExpensesPage />)
    await waitFor(() => expect(api.listExpenses).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'range' } })
    fireEvent.change(await screen.findByLabelText('From'), { target: { value: '2026-11-05' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-12' } })
    await waitFor(() =>
        expect(api.listExpenses).toHaveBeenLastCalledWith({ from: '2026-11-05', to: '2026-11-12' })
    )
})

test('one day asks for just that day', async () => {
    render(<OwnerExpensesPage />)
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'day' } })
    fireEvent.change(await screen.findByLabelText('Day'), { target: { value: '2026-11-10' } })
    await waitFor(() =>
        expect(api.listExpenses).toHaveBeenLastCalledWith({ from: '2026-11-10', to: '2026-11-10' })
    )
})