import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const entry = {
    id: 'o1',
    customerName: 'Ramesh',
    phone: '9876543210',
    amountPaise: 150000,
    date: '2026-03-10',
    note: '',
    receivedPaise: 0,
    waivedPaise: 0,
    duePaise: 150000,
    receipts: [],
}
vi.mock('../owner/oldDueApi', () => ({
    listOldDues: vi.fn(async () => ({ items: [entry], count: 1, totalDuePaise: 150000 })),
    createOldDue: vi.fn(async () => ({ oldDue: entry })),
    receiveOldDue: vi.fn(async () => ({ oldDue: entry })),
    cancelOldDueReceipt: vi.fn(),
    waiveOldDue: vi.fn(async () => ({ oldDue: entry })),
    cancelOldDue: vi.fn(),
}))
import * as api from '../owner/oldDueApi'
import OwnerOldUdhariPage from './OwnerOldUdhariPage'

beforeEach(() => vi.clearAllMocks())

test('adds an old udhari and sends the amount in paise', async () => {
    render(<OwnerOldUdhariPage />)
    await screen.findByText('Ramesh')
    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Sita' } })
    fireEvent.change(screen.getByLabelText('Mobile number (optional)'), { target: { value: '9000000001' } })
    fireEvent.change(screen.getByLabelText('Address (optional)'), { target: { value: 'Shivaji Nagar, Baramati' } })
    fireEvent.change(screen.getByLabelText('Amount he owes (₹)'), { target: { value: '1250.50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add old udhari' }))
    await waitFor(() => expect(api.createOldDue).toHaveBeenCalled())
    expect(api.createOldDue.mock.calls[0][0]).toMatchObject({
        customerName: 'Sita',
        phone: '9000000001',
        amountPaise: 125050,
    })
})

test('a bad amount is refused before it is sent', async () => {
    render(<OwnerOldUdhariPage />)
    await screen.findByText('Ramesh')
    fireEvent.change(screen.getByLabelText('Customer name'), { target: { value: 'Sita' } })
    fireEvent.change(screen.getByLabelText('Amount he owes (₹)'), { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add old udhari' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the amount')
    expect(api.createOldDue).not.toHaveBeenCalled()
})

test('shows the total and takes full payment with one tap', async () => {
    render(<OwnerOldUdhariPage />)
    await screen.findByText('Ramesh')
    expect(screen.getByTestId('old-due-total').textContent).toContain('1,500')
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    fireEvent.click(screen.getByRole('button', { name: /Full payment received/ }))
    await waitFor(() => expect(api.receiveOldDue).toHaveBeenCalled())
    expect(api.receiveOldDue.mock.calls[0][1]).toMatchObject({ amountPaise: 150000, method: 'cash' })
})

test('letting the rest go needs a reason', async () => {
    render(<OwnerOldUdhariPage />)
    await screen.findByText('Ramesh')
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    fireEvent.click(screen.getByRole('button', { name: /let it go/ }))
    const confirm = screen.getByRole('button', { name: 'Confirm' })
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'cannot pay' } })
    fireEvent.click(confirm)
    await waitFor(() => expect(api.waiveOldDue).toHaveBeenCalledWith('o1', 'cannot pay'))
})