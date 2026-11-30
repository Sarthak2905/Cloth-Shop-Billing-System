import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('../owner/accountsApi', () => ({
  getProfitLoss: vi.fn(async () => ({ bills: 2, salesPaise: 300000, costPaise: 160000, grossProfitPaise: 140000, expenseByCategory: [{ category: 'rent', totalPaise: 50000 }], loanInterestPaise: 0, netProfitPaise: 90000, purchasesPaise: 0 })),
  getGst: vi.fn(async () => ({ byRate: [{ ratePercent: 5, taxablePaise: 100000, taxPaise: 5000 }], taxablePaise: 100000, taxPaise: 5000 })),
  getCashBook: vi.fn(async () => ({ configured: false })),
  getBalance: vi.fn(async () => ({ assets: { cashPaise: null, bankPaise: null, stockAtCostPaise: 100000, customerDuesPaise: 5000, totalPaise: 105000 }, liabilities: { supplierPayablePaise: 0, loansPaise: 0, totalPaise: 0 }, netWorthPaise: 105000 })),
  saveAccountConfig: vi.fn(async () => ({})),
  listLoans: vi.fn(async () => ({ items: [{ id: 'l1', name: 'Shop loan', lender: 'SBI', status: 'active', emiPaise: 500000, emiDay: 5, outstandingPaise: 20000000, payments: [] }] })),
  createLoan: vi.fn(), updateLoan: vi.fn(), payLoan: vi.fn(), cancelLoanPayment: vi.fn(),
  listAudit: vi.fn(async () => ({ items: [{ id: 'a1', at: '2026-11-20T10:00:00Z', username: 'owner', action: 'purchase.created', details: { totalPaise: 100 } }], total: 1, limit: 50, page: 1 })),
  backupStatus: vi.fn(async () => ({ lastBackupAt: null, lastBackupBy: '' })),
  getTarget: vi.fn(async () => ({ monthlyTargetPaise: 10000000 })),
  saveTarget: vi.fn(async () => ({})),
  listAssets: vi.fn(async () => ({ items: [{ id: 'a1', name: 'Racks', valuePaise: 4000000, boughtOn: '2026-05-01', status: 'active' }, { id: 'a2', name: 'Old fan', valuePaise: 100000, boughtOn: '', status: 'gone' }] })),
  createAsset: vi.fn(), updateAsset: vi.fn(),
}))
import * as api from '../owner/accountsApi'
import TargetCard from '../components/TargetCard'
import OwnerAssetsPage from './OwnerAssetsPage'
import OwnerAuditPage from './OwnerAuditPage'
import OwnerBackupPage from './OwnerBackupPage'
import OwnerLoansPage from './OwnerLoansPage'
import OwnerReportsPage from './OwnerReportsPage'

beforeEach(() => vi.clearAllMocks())

test('the report shows profit, GST and asks to start the books', async () => {
  render(<OwnerReportsPage />)
  expect(await screen.findByTestId('net-profit')).toHaveTextContent('₹900')
  expect(screen.getByTestId('report-gst')).toHaveTextContent('5%')
  expect(screen.getByTestId('report-balance')).toHaveTextContent('start the books')
  fireEvent.change(screen.getByLabelText('Start day'), { target: { value: '2026-11-01' } })
  fireEvent.change(screen.getByLabelText('Cash in hand (₹)'), { target: { value: '5000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Start the books' }))
  await waitFor(() => expect(api.saveAccountConfig).toHaveBeenCalledWith({ startDate: '2026-11-01', openingCashPaise: 500000, openingBankPaise: 0 }))
})

test('the loans page shows what is owed and the next EMI', async () => {
  render(<OwnerLoansPage />)
  expect(await screen.findByText(/Shop loan/)).toBeInTheDocument()
  expect(screen.getByTestId('loans-total')).toHaveTextContent('2,00,000')
  expect(screen.getByText(/next in/)).toBeInTheDocument()
})

test('the history shows who did what', async () => {
  render(<OwnerAuditPage />)
  expect(await screen.findByText('purchase.created', { exact: false })).toBeInTheDocument()
  expect(screen.getByText('owner')).toBeInTheDocument()
})

test('the backup page warns when no backup was ever downloaded', async () => {
  render(<OwnerBackupPage />)
  expect(await screen.findByRole('status')).toHaveTextContent('No backup has been downloaded yet')
})

test('assets add up only what is still owned', async () => {
  render(<OwnerAssetsPage />)
  expect(await screen.findByText(/Racks/)).toBeInTheDocument()
  expect(screen.getByTestId('assets-total')).toHaveTextContent('40,000')
})

test('the target card shows progress and can be changed', async () => {
  render(<TargetCard monthSalesPaise={2500000} />)
  expect(await screen.findByTestId('target-card')).toHaveTextContent('25%')
  fireEvent.click(screen.getByRole('button', { name: 'Change' }))
  fireEvent.change(screen.getByLabelText('Monthly target'), { target: { value: '200000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(api.saveTarget).toHaveBeenCalledWith(20000000))
})