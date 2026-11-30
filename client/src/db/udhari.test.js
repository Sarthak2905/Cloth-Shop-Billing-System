import { addItem, createCart, lineFromVariant } from '../billing/cart'
import { newId } from '../lib/id'
import { clearDb, makeItem } from '../test-utils/correctionFixtures'
import { cancelSale } from './correctionRepo'
import { db } from './db'
import {
  listDueSales,
  receiveForCustomer,
  receivePayment,
  recordPayments,
  waiveDue,
} from './paymentRepo'
import { createSale } from './saleRepo'
import { duePaise } from '../lib/payments'
import { groupDues } from '../lib/udhari'

beforeEach(clearDb)

// A bill of ₹700 (one item).
async function bill(over = {}) {
  const { product, variant } = await makeItem({ price: 70000, ...over })
  const cart = addItem(createCart(), lineFromVariant(variant, product)).cart
  return { cart, variant }
}

test('udhari: ₹700 bill, ₹600 paid, ₹100 kept as due, then received later', async () => {
  const { cart } = await bill()
  const { sale } = await createSale({
    id: newId(),
    cart,
    payments: [{ method: 'cash', amountPaise: 60000 }],
    customer: { name: 'Ramesh', phone: '9876543210' },
    keepDue: true,
  })
  expect(sale).toMatchObject({
    totalPaise: 70000,
    receivedPaise: 60000,
    shortPaise: 10000,
    keepDue: true,
  })
  expect(duePaise(sale)).toBe(10000)
  expect((await listDueSales()).map((s) => s.id)).toEqual([sale.id])

  let updated = await receivePayment({
    saleId: sale.id,
    amountPaise: 4000,
    method: 'upi',
    reference: 'T1',
  })
  expect(updated).toMatchObject({
    receivedPaise: 64000,
    shortPaise: 6000,
    keepDue: true,
    paymentRev: 1,
    paymentPending: 1,
  })
  expect(duePaise(updated)).toBe(6000)

  await expect(
    receivePayment({ saleId: sale.id, amountPaise: 6001, method: 'cash' }),
  ).rejects.toThrow('more than')

  updated = await receivePayment({
    saleId: sale.id,
    amountPaise: 6000,
    method: 'cash',
  })
  expect(updated).toMatchObject({
    receivedPaise: 70000,
    shortPaise: 0,
    keepDue: false,
    paymentRev: 2,
  })
  expect(updated.payments.map((p) => [p.method, p.amountPaise])).toEqual([
    ['cash', 66000],
    ['upi', 4000],
  ])
  expect(await listDueSales()).toEqual([])
  await expect(
    receivePayment({ saleId: sale.id, amountPaise: 100, method: 'cash' }),
  ).rejects.toThrow('Nothing is due')
})

test('a short amount without udhari is accepted, not owed', async () => {
  const { cart } = await bill()
  const { sale } = await createSale({
    id: newId(),
    cart,
    payments: [{ method: 'cash', amountPaise: 60000 }],
  })
  expect(sale.keepDue).toBe(false)
  expect(duePaise(sale)).toBe(0)
})

test('a pending bill (nothing paid) is also udhari and can be paid in parts', async () => {
  const { cart } = await bill()
  const { sale } = await createSale({ id: newId(), cart })
  expect(duePaise(sale)).toBe(70000)
  const updated = await receivePayment({
    saleId: sale.id,
    amountPaise: 20000,
    method: 'cash',
  })
  expect(updated).toMatchObject({
    paymentStatus: 'paid',
    receivedPaise: 20000,
    keepDue: true,
  })
  expect(duePaise(updated)).toBe(50000)
})

test('changing the payment of a bill can turn udhari on or off', async () => {
  const { cart } = await bill()
  const { sale } = await createSale({
    id: newId(),
    cart,
    payments: [{ method: 'cash', amountPaise: 50000 }],
  })
  let s = await recordPayments({
    saleId: sale.id,
    payments: [{ method: 'cash', amountPaise: 50000 }],
    keepDue: true,
  })
  expect(duePaise(s)).toBe(20000)
  s = await recordPayments({
    saleId: sale.id,
    payments: [{ method: 'cash', amountPaise: 50000 }],
    keepDue: false,
  })
  expect(duePaise(s)).toBe(0)
})

test('letting the rest go removes the udhari but keeps the money received', async () => {
  const { cart } = await bill()
  const { sale } = await createSale({
    id: newId(),
    cart,
    payments: [{ method: 'cash', amountPaise: 60000 }],
    keepDue: true,
  })
  const s = await waiveDue({ saleId: sale.id })
  expect(s).toMatchObject({
    keepDue: false,
    receivedPaise: 60000,
    shortPaise: 10000,
  })
  expect(duePaise(s)).toBe(0)
})

test('one payment for a customer pays the oldest bill first', async () => {
  const a = await bill({ stock: 10 })
  const first = (
    await createSale({ id: newId(), cart: a.cart, customer: { name: 'Sita' } })
  ).sale
  await new Promise((r) => setTimeout(r, 5))
  const second = (
    await createSale({ id: newId(), cart: a.cart, customer: { name: 'Sita' } })
  ).sale

  const groups = groupDues(await listDueSales())
  expect(groups).toHaveLength(1)
  expect(groups[0]).toMatchObject({ name: 'Sita', totalDuePaise: 140000 })

  await receiveForCustomer({
    saleIds: [first.id, second.id],
    amountPaise: 90000,
    method: 'cash',
  })
  expect(duePaise(await db.sales.get(first.id))).toBe(0)
  expect(duePaise(await db.sales.get(second.id))).toBe(50000)
  await expect(
    receiveForCustomer({
      saleIds: [first.id, second.id],
      amountPaise: 50001,
      method: 'cash',
    }),
  ).rejects.toThrow('more than')
})

test('cancelling a bill puts the stock back and removes the udhari', async () => {
  const { cart, variant } = await bill({ stock: 10 })
  const { sale } = await createSale({
    id: newId(),
    cart,
    payments: [{ method: 'cash', amountPaise: 60000 }],
    keepDue: true,
  })
  expect((await db.variants.get(variant.id)).currentStock).toBe(9)

  const done = await cancelSale({
    saleId: sale.id,
    reason: 'Customer returned everything',
  })
  expect(done.itemsReturned).toBe(1)
  expect((await db.variants.get(variant.id)).currentStock).toBe(10)
  expect(await db.sales.get(sale.id)).toMatchObject({
    status: 'cancelled',
    cancelReason: 'Customer returned everything',
    cancelPending: 1,
  })
  expect(await listDueSales()).toEqual([])
  const moves = (await db.stockMovements.toArray()).filter(
    (m) => m.referenceId === sale.id && m.type === 'adjustment',
  )
  expect(moves).toHaveLength(1)
  expect(moves[0].quantityChange).toBe(1)

  await expect(
    cancelSale({ saleId: sale.id, reason: 'Other' }),
  ).rejects.toThrow('already been cancelled')
  expect((await db.variants.get(variant.id)).currentStock).toBe(10)
  await expect(
    receivePayment({ saleId: sale.id, amountPaise: 100, method: 'cash' }),
  ).rejects.toThrow('cancelled')
})

test('cancelling needs a reason', async () => {
  const { cart } = await bill()
  const { sale } = await createSale({ id: newId(), cart })
  await expect(cancelSale({ saleId: sale.id, reason: '  ' })).rejects.toThrow(
    'reason',
  )
})
