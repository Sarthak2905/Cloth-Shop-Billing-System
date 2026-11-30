import { db } from './db.js'
import { AppError } from '../lib/errors.js'
import { duePaise, summarizePayments } from '../lib/payments.js'

// Records (or replaces) the payment of a saved bill. This never touches the items,
// the totals or the stock, and it is never printed on the customer's bill.
// An empty list makes the bill "payment pending" again.
export async function recordPayments({ saleId, payments, keepDue = false }) {
  return db.transaction('rw', db.sales, async () => {
    const sale = await db.sales.get(saleId)
    if (!sale) throw new AppError('NOT_FOUND', 'Bill not found')
    if (sale.status === 'cancelled') {
      throw new AppError(
        'NOT_PAYABLE',
        'A cancelled bill cannot take a payment',
      )
    }

    const result = summarizePayments(sale.totalPaise, payments, { keepDue })
    if (result.error) throw new AppError('INVALID_PAYMENT', result.error)

    const changes = {
      keepDue: result.keepDue,
      payment: result.summary,
      payments: result.payments,
      paymentStatus: result.status,
      receivedPaise: result.receivedPaise,
      shortPaise: result.shortPaise,
      paymentRecordedAt:
        result.status === 'paid' ? new Date().toISOString() : null,
      // a new version of the payment, still to be sent to the server
      paymentRev: (sale.paymentRev ?? 0) + 1,
      paymentPending: 1,
    }
    await db.sales.update(saleId, changes)
    return { ...sale, ...changes }
  })
}

// How many bills are waiting for their payment.
export function countPendingPayments() {
  return db.sales
    .where('paymentStatus')
    .equals('pending')
    .filter((sale) => sale.status === 'completed')
    .count()
}

// ---- udhari: money the customer still owes on a bill ----

function assertCanTakeMoney(sale) {
  if (!sale) throw new AppError('NOT_FOUND', 'Bill not found')
  if (sale.status === 'cancelled') {
    throw new AppError('NOT_PAYABLE', 'A cancelled bill cannot take a payment')
  }
}

function applyReceipt(sale, { amountPaise, method, reference = '' }) {
  const due = duePaise(sale)
  if (due <= 0) throw new AppError('NOTHING_DUE', 'Nothing is due on this bill')
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new AppError('INVALID_PAYMENT', 'Enter the amount received')
  }
  if (amountPaise > due) {
    throw new AppError(
      'INVALID_PAYMENT',
      'That is more than the customer owes on this bill',
    )
  }
  // one line per way of paying, so a bill paid in many parts never grows without limit
  const lines = (Array.isArray(sale.payments) ? sale.payments : []).map(
    (p) => ({ ...p }),
  )
  const line = lines.find((p) => p.method === method)
  if (line) {
    line.amountPaise += amountPaise
    if (reference) line.reference = String(reference).trim()
  } else {
    lines.push({
      method,
      amountPaise,
      reference: String(reference ?? '').trim(),
    })
  }
  const stillDue = due - amountPaise > 0
  const result = summarizePayments(sale.totalPaise, lines, {
    keepDue: stillDue,
  })
  if (result.error) throw new AppError('INVALID_PAYMENT', result.error)
  return {
    payment: result.summary,
    payments: result.payments,
    paymentStatus: result.status,
    receivedPaise: result.receivedPaise,
    shortPaise: result.shortPaise,
    keepDue: result.keepDue,
    paymentRecordedAt: new Date().toISOString(),
    paymentRev: (sale.paymentRev ?? 0) + 1,
    paymentPending: 1,
  }
}

// The customer pays (part of) what he owes on one bill. Paying all of it clears the udhari.
export async function receivePayment({ saleId, amountPaise, method, reference }) {
  return db.transaction('rw', db.sales, async () => {
    const sale = await db.sales.get(saleId)
    assertCanTakeMoney(sale)
    const changes = applyReceipt(sale, { amountPaise, method, reference })
    await db.sales.update(saleId, changes)
    return { ...sale, ...changes }
  })
}

// The customer pays an amount that may cover several bills: the OLDEST bill is paid first.
export async function receiveForCustomer({ saleIds, amountPaise, method, reference }) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new AppError('INVALID_PAYMENT', 'Enter the amount received')
  }
  return db.transaction('rw', db.sales, async () => {
    const sales = []
    for (const id of saleIds) {
      const sale = await db.sales.get(id)
      assertCanTakeMoney(sale)
      if (duePaise(sale) > 0) sales.push(sale)
    }
    sales.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    const owed = sales.reduce((sum, s) => sum + duePaise(s), 0)
    if (amountPaise > owed) {
      throw new AppError(
        'INVALID_PAYMENT',
        'That is more than the customer owes in total',
      )
    }
    let left = amountPaise
    const touched = []
    for (const sale of sales) {
      if (left <= 0) break
      const take = Math.min(left, duePaise(sale))
      const changes = applyReceipt(sale, { amountPaise: take, method, reference })
      await db.sales.update(sale.id, changes)
      touched.push(sale.id)
      left -= take
    }
    return { billsPaid: touched.length }
  })
}

// The owner lets the rest go: what is still due is accepted as a short amount (a bargain).
export async function waiveDue({ saleId }) {
  return db.transaction('rw', db.sales, async () => {
    const sale = await db.sales.get(saleId)
    assertCanTakeMoney(sale)
    if (sale.paymentStatus === 'pending') {
      throw new AppError(
        'NOTHING_TO_WAIVE',
        'Nothing was received on this bill. Cancel it instead.',
      )
    }
    const changes = {
      keepDue: false,
      paymentRev: (sale.paymentRev ?? 0) + 1,
      paymentPending: 1,
    }
    await db.sales.update(saleId, changes)
    return { ...sale, ...changes }
  })
}

// Every bill that still has money due, oldest first.
export async function listDueSales() {
  const all = await db.sales.where('status').equals('completed').toArray()
  return all
    .filter((sale) => duePaise(sale) > 0)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}