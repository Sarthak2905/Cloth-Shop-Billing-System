import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('../owner/loanApi', () => ({
  createLoanV2: vi.fn(async () => ({ loan: { id: 'new1' } })),
  getLoan: vi.fn(),
  getLoanSchedule: vi.fn(),
  listLoanPayments: vi.fn(),
  previewLoanPayment: vi.fn(),
  payLoanV2: vi.fn(async () => ({})),
  reverseLoanPayment: vi.fn(async () => ({})),
  getLoanReceipt: vi.fn(),
}))
import * as api from '../owner/loanApi'
import LoanAddForm from '../components/LoanAddForm'
import LoanDetails from '../components/LoanDetails'

const loan = { id: 'l1', name: 'Shop loan', lender: 'SBI', category: 'reducing_monthly', status: 'active', principalPaise: 10000000, outstandingPaise: 9211512, annualRateBp: 1200, emiPaise: 888488, installments: 12 }
const row = (no, status, remaining) => ({ no, dueDate: `2027-0${no}-05`, emiPaise: 888488, principalPaise: 788488, interestPaise: 100000, remainingPaise: remaining, status })
const sched = { version: 1, versions: [{ version: 1, current: true, reason: 'Created with the loan' }], totals: { totalInterestPaise: 600000, paidInstallments: 1, installments: 3 }, rows: [row(1, 'paid', 0), row(2, 'pending', 888488), row(3, 'pending', 888488)] }
const payment = { id: 'p1', date: '2027-01-05', kind: 'emi', totalPaise: 888488, lateFeePaise: 0, method: 'bank', receiptNo: 'LR-000001', status: 'active', cancelReason: '' }

beforeEach(() => {
  vi.clearAllMocks()
  api.getLoan.mockResolvedValue({ loan, schedule: { version: 1 } })
  api.getLoanSchedule.mockResolvedValue(sched)
  api.listLoanPayments.mockResolvedValue({ items: [payment] })
  api.previewLoanPayment.mockResolvedValue({ principalPaise: 788488, interestPaise: 100000, lateFeePaise: 0, chargesPaise: 0, totalPaise: 888488, outstandingAfterPaise: 8423024, suggestedLateFeePaise: 0, closesLoan: false, makesNewSchedule: false })
})

test('adding a bank loan sends the right fields and checks the form first', async () => {
  const onCreated = vi.fn()
  render(<LoanAddForm category="reducing_monthly" onCreated={onCreated} />)
  fireEvent.click(screen.getByRole('button', { name: 'Add loan' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a loan name')
  fireEvent.change(screen.getByLabelText('Loan name'), { target: { value: 'Shop loan' } })
  fireEvent.change(screen.getByLabelText('Loan amount (₹)'), { target: { value: '100000' } })
  fireEvent.change(screen.getByLabelText('Yearly interest rate (%)'), { target: { value: '12' } })
  fireEvent.change(screen.getByLabelText('Number of installments'), { target: { value: '12' } })
  fireEvent.change(screen.getByLabelText('First EMI date'), { target: { value: '2027-01-05' } })
  fireEvent.change(screen.getByLabelText('Money received in'), { target: { value: 'bank' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add loan' }))
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: 'new1' }))
  expect(api.createLoanV2).toHaveBeenCalledWith(expect.objectContaining({
    category: 'reducing_monthly', name: 'Shop loan', principalPaise: 10000000, annualRatePercent: 12, installments: 12,
    firstDueDate: '2027-01-05', receivedMethod: 'bank', requestId: expect.any(String),
  }))
})

test('an interest-free borrowing form has no rate or EMI fields', () => {
  render(<LoanAddForm category="interest_free" />)
  expect(screen.queryByLabelText('Yearly interest rate (%)')).toBeNull()
  expect(screen.getByLabelText('Expected closing date (optional)')).toBeInTheDocument()
})

test('the loan page shows the numbers, the schedule and the payments', async () => {
  render(<LoanDetails loanId="l1" onBack={() => {}} />)
  expect(await screen.findByTestId('loan-owed')).toHaveTextContent('92,115')
  expect(screen.getByTestId('loan-next')).toHaveTextContent('2027-02-05')
  expect(screen.getAllByRole('row')).toHaveLength(4) // header + 3 EMIs
  fireEvent.change(screen.getByLabelText('Show EMIs'), { target: { value: 'paid' } })
  expect(screen.getAllByRole('row')).toHaveLength(2)
  expect(screen.getByTestId('loan-payments')).toHaveTextContent('LR-000001')
})

test('typing an amount shows how it will be split; saving sends one id for the form', async () => {
  render(<LoanDetails loanId="l1" onBack={() => {}} />)
  await screen.findByTestId('loan-pay-form')
  fireEvent.change(screen.getByLabelText('Amount paid (₹)'), { target: { value: '8884.88' } })
  expect(await screen.findByTestId('pay-preview')).toHaveTextContent('Principal: ₹7,885')
  expect(api.previewLoanPayment).toHaveBeenCalledWith('l1', expect.objectContaining({ kind: 'emi', amountPaise: 888488 }))
  fireEvent.click(screen.getByRole('button', { name: 'Save payment' }))
  await waitFor(() => expect(api.payLoanV2).toHaveBeenCalled())
  expect(api.payLoanV2).toHaveBeenCalledWith('l1', expect.objectContaining({ kind: 'emi', amountPaise: 888488, method: 'bank', requestId: expect.any(String) }))
})

test('a wrong payment is reversed with a reason, never deleted', async () => {
  render(<LoanDetails loanId="l1" onBack={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Reverse' }))
  const confirm = screen.getByRole('button', { name: 'Confirm' })
  expect(confirm).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Reason for reversing'), { target: { value: 'Wrong amount' } })
  fireEvent.click(confirm)
  await waitFor(() => expect(api.reverseLoanPayment).toHaveBeenCalledWith('p1', 'Wrong amount'))
})

test('a server rule shown while typing, and a closed loan has no payment form', async () => {
  api.previewLoanPayment.mockRejectedValue(new Error('Only ₹1,776.98 is left on the EMIs'))
  const { unmount } = render(<LoanDetails loanId="l1" onBack={() => {}} />)
  await screen.findByTestId('loan-pay-form')
  fireEvent.change(screen.getByLabelText('Amount paid (₹)'), { target: { value: '999999' } })
  expect(await screen.findByText(/left on the EMIs/)).toBeInTheDocument()
  unmount()
  api.getLoan.mockResolvedValue({ loan: { ...loan, status: 'closed' }, schedule: { version: 1 } })
  render(<LoanDetails loanId="l1" onBack={() => {}} />)
  await screen.findByText(/\(closed\)/)
  expect(screen.queryByTestId('loan-pay-form')).toBeNull()
})