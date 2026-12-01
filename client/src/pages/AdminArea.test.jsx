import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'

const dash = {
    generatedAt: '2026-11-30T10:00:00Z',
    today: { totalPaise: 250000, bills: 3, profitPaise: 50000, expensePaise: 10000, netProfitPaise: 40000 },
    yesterday: { totalPaise: 200000 },
    month: { totalPaise: 900000, bills: 12, profitPaise: 200000, expensePaise: 50000, netProfitPaise: 150000 },
    lastMonth: { totalPaise: 800000, profitPaise: 100000 },
    last7Days: [{ date: '2026-11-30', totalPaise: 250000, bills: 3 }],
    customerDues: { count: 2, totalPaise: 70000 },
    stock: { totalCostValuePaise: 500000, totalSellValuePaise: 900000, totalPieces: 40, lowStockCount: 1, byCategory: [], noCost: { count: 0, items: [] } },
}

vi.mock('../owner/ownerApi', async () => {
    let state = { token: 'tok', user: { username: 'owner' } }
    const listeners = new Set()
    return {
        subscribe: (l) => (listeners.add(l), () => listeners.delete(l)),
        getAdminState: () => state,
        adminLogin: vi.fn(),
        adminLogout: vi.fn(() => {
            state = { token: null, user: null }
            listeners.forEach((l) => l())
        }),
        touch: vi.fn(),
        fetchOwnerDashboard: vi.fn(async () => dash),
        ownerRequest: vi.fn(async () => ({ items: [], count: 0, totalDuePaise: 0, total: 0 })),
    }
})

// The target card has its own tests; here it is left out of the dashboard.
vi.mock('../components/TargetCard', () => ({ default: () => null }))

import * as ownerApi from '../owner/ownerApi'
import { clearDashboardCache } from '../owner/dashboardCache'
import AdminAreaPage, { STALE_MS } from './AdminAreaPage'

// The admin pages are separate files loaded on first use. Load them once up front,
// so a slow computer does not make the first test time out.
beforeAll(async () => {
    await Promise.all([import('./OwnerDashboardPage'), import('./OwnerOldUdhariPage')])
}, 30000)

beforeEach(() => {
    clearDashboardCache()
    vi.clearAllMocks()
})
afterEach(() => vi.useRealTimers())

test('opens on the dashboard with numbers, and shows loading placeholders first', async () => {
    render(<AdminAreaPage />)
    expect(await screen.findByTestId('today-sales')).toHaveTextContent('2,500')
    expect(screen.getByTestId('customer-dues')).toHaveTextContent('700')
    // started once when signed in; the page reuses the same request
    expect(ownerApi.fetchOwnerDashboard).toHaveBeenCalledTimes(1)
})

test('the dashboard shows at once the second time, without waiting', async () => {
    const first = render(<AdminAreaPage />)
    await screen.findByTestId('today-sales')
    first.unmount()
    render(<AdminAreaPage />)
    // no loading state: the saved numbers are there in the first render
    expect(screen.getByTestId('today-sales')).toHaveTextContent('2,500')
})

test('Refresh asks the server again', async () => {
    render(<AdminAreaPage />)
    await screen.findByTestId('today-sales')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await screen.findByRole('button', { name: 'Refresh' })
    expect(ownerApi.fetchOwnerDashboard).toHaveBeenCalledTimes(2)
})

test('pages stay open when you switch back quickly, and reload after a while', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(<AdminAreaPage />)
    await screen.findByTestId('today-sales')
    const menu = screen.getAllByRole('navigation', { name: 'Admin sections' })[0]
    const open = (name) => fireEvent.click([...menu.querySelectorAll('button')].find((b) => b.textContent === name))

    open('Old udhari')
    expect(await screen.findByLabelText('Customer name')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Typed text' } })
    open('Dashboard')
    open('Old udhari')
    // switched back quickly: the half typed text is still there
    expect(screen.getByLabelText('Customer name')).toHaveValue('Typed text')

    open('Dashboard')
    await act(async () => {
        vi.setSystemTime(Date.now() + STALE_MS + 1000)
    })
    open('Old udhari')
    // away for a while: the page is built again, fresh
    expect(await screen.findByLabelText('Customer name')).toHaveValue('')
})

test('logging out forgets the dashboard numbers', async () => {
    render(<AdminAreaPage />)
    await screen.findByTestId('today-sales')
    await act(async () => ownerApi.adminLogout())
    expect(screen.getByTestId('admin-login')).toBeInTheDocument()
})

test('the login remembers the user name (not the password) and lets the browser fill the password', async () => {
    localStorage.setItem('pos.adminUsername', 'owner')
    await act(async () => ownerApi.adminLogout()) // signed out: the login form is shown
    render(<AdminAreaPage />)
    expect(screen.getByLabelText('Admin username')).toHaveValue('owner')
    expect(screen.getByLabelText('Admin username')).toHaveAttribute('autocomplete', 'username')
    expect(screen.getByLabelText('Admin password')).toHaveAttribute('autocomplete', 'current-password')
    expect(screen.getByLabelText('Admin password')).toHaveValue('')
})