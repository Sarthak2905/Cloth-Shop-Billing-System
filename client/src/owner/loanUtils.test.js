import { expect, test } from 'vitest'
import { buildLoanPayload, emptyLoanForm, emptyPayForm, payKinds, previewQuery, readPayment } from './loanUtils'

const filled = (over = {}) => ({
  ...emptyLoanForm(), name: 'Shop loan', principal: '100000', rate: '12', installments: '12',
  loanTakenDate: '2026-12-01', firstDueDate: '2027-01-05', ...over,
})

test('a bank loan form becomes the payload the server wants', () => {
  const { payload } = buildLoanPayload(filled({ lender: ' SBI ', receivedMethod: 'bank' }), 'reducing_monthly', 'req-12345678')
  expect(payload).toMatchObject({
    category: 'reducing_monthly', name: 'Shop loan', lender: 'SBI', principalPaise: 10_000_000,
    annualRatePercent: 12, installments: 12, firstDueDate: '2027-01-05', receivedMethod: 'bank', requestId: 'req-12345678',
  })
  expect(payload.emiPaise).toBeUndefined()
})

test('clear messages for a wrong loan form', () => {
  expect(buildLoanPayload(filled({ name: ' ' }), 'flat', 'r').error).toMatch(/loan name/)
  expect(buildLoanPayload(filled({ principal: 'abc' }), 'flat', 'r').error).toMatch(/loan amount/)
  expect(buildLoanPayload(filled({ rate: '10.255' }), 'flat', 'r').error).toMatch(/2 decimals/)
  expect(buildLoanPayload(filled({ installments: '0' }), 'flat', 'r').error).toMatch(/installments/)
  expect(buildLoanPayload(filled({ firstDueDate: '' }), 'flat', 'r').error).toMatch(/first EMI date/)
  expect(buildLoanPayload(filled({ firstDueDate: '2026-11-01' }), 'flat', 'r').error).toMatch(/before the day/)
  expect(buildLoanPayload(filled({ firstDueDate: '' }), 'reducing_daily', 'r').payload.firstDueDate).toBeUndefined()
})

test('an interest-free borrowing needs no rate or EMI', () => {
  const { payload } = buildLoanPayload(filled({ rate: '', installments: '', firstDueDate: '', expectedClosureDate: '2027-06-01' }), 'interest_free', 'r')
  expect(payload).toMatchObject({ category: 'interest_free', expectedClosureDate: '2027-06-01' })
  expect(payload.annualRatePercent).toBeUndefined()
})

test('payment kinds depend on the kind of loan', () => {
  expect(payKinds('interest_free').map(([k]) => k)).toEqual(['repayment', 'closure'])
  expect(payKinds('flat').map(([k]) => k)).toEqual(['emi', 'interest_only', 'extra_principal', 'closure'])
})

test('a payment form becomes the payload and the preview query', () => {
  const form = { ...emptyPayForm(), amount: '9384.88', date: '2026-12-01', lateFee: '500', method: 'cash' }
  const { values } = readPayment(form, 'reducing_monthly')
  expect(values).toMatchObject({ kind: 'emi', amountPaise: 938488, lateFeePaise: 50000, method: 'cash', date: '2026-12-01' })
  expect(previewQuery(values)).toEqual({ kind: 'emi', date: '2026-12-01', amountPaise: 938488, lateFeePaise: 50000 })
  expect(readPayment({ ...form, amount: '' }, 'flat').error).toMatch(/amount/)
})

test('closure needs no amount; extra principal asks how to reschedule; manual adds up', () => {
  const closure = readPayment({ ...emptyPayForm(), kind: 'closure', chargePercent: '2' }, 'flat').values
  expect(closure).toMatchObject({ kind: 'closure', prepaymentChargeBp: 200 })
  expect(closure.amountPaise).toBeUndefined()
  const extra = readPayment({ ...emptyPayForm(), kind: 'extra_principal', amount: '20000', reschedule: 'reduce_emi' }, 'reducing_monthly').values
  expect(extra.rescheduleOption).toBe('reduce_emi')
  const manual = readPayment({ ...emptyPayForm(), allocationMethod: 'manual', manualPrincipal: '3000', manualInterest: '1000', lateFee: '100' }, 'flat').values
  expect(manual).toMatchObject({ amountPaise: 410000, manual: { principalPaise: 300000, interestPaise: 100000 }, allocationMethod: 'manual' })
})