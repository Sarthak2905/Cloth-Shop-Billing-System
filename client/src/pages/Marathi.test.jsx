import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { translateText } from '../owner/translate'

vi.mock('../owner/ownerApi', async () => {
    const state = { token: 'tok', user: { username: 'owner' } }
    return {
        subscribe: () => () => { },
        getAdminState: () => state,
        adminLogin: vi.fn(),
        adminLogout: vi.fn(),
        touch: vi.fn(),
        fetchOwnerDashboard: vi.fn(async () => ({
            generatedAt: '2026-11-30T10:00:00Z',
            today: { totalPaise: 250000, bills: 3, profitPaise: 50000, expensePaise: 10000, netProfitPaise: 40000 },
            yesterday: { totalPaise: 200000 },
            month: { totalPaise: 900000, bills: 12, profitPaise: 200000, expensePaise: 50000, netProfitPaise: 150000 },
            lastMonth: { totalPaise: 800000, profitPaise: 100000 },
            last7Days: [{ date: '2026-11-30', totalPaise: 250000, bills: 3 }],
            customerDues: { count: 2, totalPaise: 70000 },
            stock: { totalCostValuePaise: 500000, totalSellValuePaise: 900000, totalPieces: 40, lowStockCount: 1, byCategory: [], noCost: { count: 0, items: [] } },
        })),
        ownerRequest: vi.fn(async () => ({ items: [], count: 0, totalDuePaise: 0, total: 0 })),
    }
})
vi.mock('../components/TargetCard', () => ({ default: () => null }))

import AdminAreaPage from './AdminAreaPage'

beforeEach(() => localStorage.clear())

test('keeps numbers and amounts, swaps the words', () => {
    expect(translateText('Owes ₹1,500')).toBe('बाकी ₹1,500')
    expect(translateText('Page 2 of 5')).toBe('पान 2 / 5')
    expect(translateText(' Cancel ')).toBe(' रद्द करा ')
    expect(translateText('Totally unknown words')).toBeNull()
    expect(translateText('₹500')).toBeNull()
})

test('the toggle shows the menu in Marathi and back to English', async () => {
    render(<AdminAreaPage />)
    await screen.findByTestId('today-sales')
    fireEvent.click(screen.getByRole('button', { name: 'मराठी' }))
    expect(await screen.findAllByText('खर्च')).not.toHaveLength(0)
    expect(screen.getByText('अ‍ॅडमिन विभाग')).toBeInTheDocument()
    expect(localStorage.getItem('pos.adminLang')).toBe('mr')
    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    expect(await screen.findByText('Admin area')).toBeInTheDocument()
})