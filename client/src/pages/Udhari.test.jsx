import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { addItem, createCart, lineFromVariant } from '../billing/cart'
import { db } from '../db/db'
import { createSale } from '../db/saleRepo'
import { newId } from '../lib/id'
import { clearDb, makeItem } from '../test-utils/correctionFixtures'
import { salePaymentOp, saleOp } from '../sync/ops'
import UdhariPage from './UdhariPage'

beforeEach(clearDb)

async function udhariBill() {
    const { product, variant } = await makeItem({ price: 70000, stock: 10 })
    const cart = addItem(createCart(), lineFromVariant(variant, product)).cart
    return (
        await createSale({
            id: newId(),
            cart,
            payments: [{ method: 'cash', amountPaise: 60000 }],
            customer: { name: 'Ramesh', phone: '9876543210' },
            keepDue: true,
        })
    ).sale
}

test('the list shows who owes, and "full payment received" clears the customer', async () => {
    const sale = await udhariBill()
    render(
        <MemoryRouter>
            <UdhariPage />
        </MemoryRouter>,
    )

    expect(await screen.findByText('Ramesh')).toBeInTheDocument()
    expect(screen.getByTestId('udhari-total')).toHaveTextContent('₹100.00')

    fireEvent.click(screen.getByRole('button', { name: /Ramesh/ }))
    fireEvent.click(screen.getByRole('button', { name: /Full payment received/ }))

    expect(await screen.findByText('Nobody owes anything. All bills are paid.')).toBeInTheDocument()
    expect(await db.sales.get(sale.id)).toMatchObject({ keepDue: false, receivedPaise: 70000, shortPaise: 0 })
})

test('searching finds a customer by name or number', async () => {
    await udhariBill()
    render(
        <MemoryRouter>
            <UdhariPage />
        </MemoryRouter>,
    )
    await screen.findByText('Ramesh')
    fireEvent.change(screen.getByLabelText('Search udhari'), { target: { value: 'zzz' } })
    expect(screen.getByText('Nobody matches.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search udhari'), { target: { value: '98765' } })
    expect(screen.getByText('Ramesh')).toBeInTheDocument()
})

test('the server is told about udhari, and old servers never see keepDue for normal bills', async () => {
    const sale = await udhariBill()
    expect(saleOp(sale, []).data.keepDue).toBe(true)
    expect(salePaymentOp(sale).data.keepDue).toBe(true)
    await waitFor(() => expect(sale.keepDue).toBe(true))
    const normal = { ...sale, keepDue: false }
    expect('keepDue' in saleOp(normal, []).data).toBe(false)
    expect('keepDue' in salePaymentOp(normal).data).toBe(false)
})