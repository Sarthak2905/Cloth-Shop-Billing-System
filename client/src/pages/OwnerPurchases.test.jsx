import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('../owner/supplierApi', () => ({
    listSuppliers: vi.fn(async () => ({ items: [{ id: 's1', name: 'Ravi Textiles' }] })),
    listPurchases: vi.fn(async () => ({ items: [], total: 0 })),
    searchPurchaseItems: vi.fn(async () => ({
        items: [{ variantId: 'v1', barcode: 'CLO000001', productName: 'Shirt', size: 'M', unit: 'piece', costPaise: 30000, currentStock: 5 }],
    })),
    createPurchase: vi.fn(async () => ({ purchase: {} })),
    cancelPurchase: vi.fn(),
}))
import * as api from '../owner/supplierApi'
import OwnerPurchasesPage from './OwnerPurchasesPage'

beforeEach(() => vi.clearAllMocks())

test('builds a purchase, shows the total and sends stored quantities', async () => {
    render(<OwnerPurchasesPage />)
    await screen.findByText('Ravi Textiles')
    fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 's1' } })
    fireEvent.change(screen.getByLabelText(/Find item/), { target: { value: 'shirt' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(await screen.findByText(/Shirt · M · CLO000001/))
    fireEvent.change(screen.getByLabelText('Quantity Shirt'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText('Cost Shirt'), { target: { value: '320' } })
    expect(screen.getByTestId('purchase-total').textContent).toContain('3,200')
    fireEvent.click(screen.getByRole('button', { name: 'Save purchase' }))
    await waitFor(() => expect(api.createPurchase).toHaveBeenCalled())
    expect(api.createPurchase.mock.calls[0][0]).toMatchObject({
        supplierId: 's1',
        lines: [{ variantId: 'v1', quantity: 10, costPaise: 32000 }],
        paidPaise: 0,
        updateCost: false,
    })
})

test('refuses to save without a supplier or items', async () => {
    render(<OwnerPurchasesPage />)
    await screen.findByText('Ravi Textiles')
    fireEvent.click(screen.getByRole('button', { name: 'Save purchase' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose the supplier')
    expect(api.createPurchase).not.toHaveBeenCalled()
})