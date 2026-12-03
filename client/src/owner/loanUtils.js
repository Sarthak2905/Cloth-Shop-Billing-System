import { dateKey, rupeesToPaise } from './expenseUtils'

export const LOAN_CATEGORIES = [
  ['simple', 'Simple loan (only the balance)'],
  ['reducing_monthly', 'Bank loan (monthly reducing EMI)'],
  ['flat', 'Flat-rate loan'],
  ['reducing_daily', 'Daily reducing balance'],
  ['interest_free', 'Interest-free borrowing'],
]
export const categoryName = (id) => LOAN_CATEGORIES.find(([k]) => k === id)?.[1] ?? id

export const RECEIVED = [
  ['none', 'Not added to the shop money'],
  ['cash', 'Cash'],
  ['upi', 'UPI'],
  ['bank', 'Bank'],
]
export const FREQUENCIES = [
  ['monthly', 'Every month'],
  ['fortnightly', 'Every 2 weeks'],
  ['weekly', 'Every week'],
]
export const DAY_COUNTS = [
  ['ACT/365', 'Actual days / 365'],
  ['ACT/360', 'Actual days / 360'],
  ['ACT/ACT', 'Actual days / actual year'],
]
export const ALLOCATIONS = [
  ['', "The loan's own rule"],
  ['schedule', 'Earliest EMI first (interest, then principal)'],
  ['principal_first', 'Principal first'],
  ['interest_first', 'Interest first'],
  ['manual', 'I will enter principal and interest'],
]

const KIND_NAMES = {
  emi: 'EMI payment',
  interest_only: 'Interest only',
  extra_principal: 'Extra principal',
  repayment: 'Repayment',
  closure: 'Close the loan',
  payment: 'Payment',
}
export const kindName = (k) => KIND_NAMES[k] ?? k
export function payKinds(category) {
  if (category === 'interest_free') return [['repayment', 'Repayment'], ['closure', 'Repay everything']]
  return [
    ['emi', category === 'reducing_daily' ? 'Payment' : 'EMI payment'],
    ['interest_only', 'Interest only'],
    ['extra_principal', 'Extra principal'],
    ['closure', 'Close the loan'],
  ]
}

const ROW_STATUS = {
  paid: ['Paid', 'text-green-700'],
  pending: ['Due', 'text-slate-600'],
  overdue: ['Overdue', 'font-semibold text-red-600'],
  partially_paid: ['Part paid', 'text-amber-700'],
  deferred: ['Deferred', 'text-slate-500'],
  cancelled: ['Cancelled', 'text-slate-400'],
}
export const rowStatusLabel = (s) => ROW_STATUS[s]?.[0] ?? s
export const rowStatusClass = (s) => ROW_STATUS[s]?.[1] ?? ''

export const newRequestId = () =>
  globalThis.crypto?.randomUUID?.() ?? `r-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

const isDate = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t ?? '')
const money = (t) => rupeesToPaise(t, { allowZero: true })
const percent = (t) => {
  const clean = String(t ?? '').replace(/[%\s]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  const n = Number(clean)
  return n <= 100 ? n : null
}

export const emptyLoanForm = () => ({
  name: '', lender: '', accountNumber: '', purpose: '', note: '',
  principal: '', rate: '', installments: '', loanTakenDate: dateKey(), firstDueDate: '',
  frequency: 'monthly', dayCount: 'ACT/365', emi: '', allocationMethod: 'schedule',
  graceDays: '', lateFee: '', receivedMethod: 'none', expectedClosureDate: '',
})

// What the owner typed -> what the server wants. Returns { error } or { payload }.
export function buildLoanPayload(form, category, requestId) {
  const bad = (error) => ({ error })
  if (!form.name.trim()) return bad('Enter a loan name')
  const principalPaise = money(form.principal)
  if (!principalPaise) return bad('Enter the loan amount like 100000 or 100000.50')
  if (!isDate(form.loanTakenDate)) return bad('Choose the date the loan was taken')
  const payload = {
    category,
    name: form.name.trim(),
    lender: form.lender.trim(),
    accountNumber: form.accountNumber.trim(),
    purpose: form.purpose.trim(),
    note: form.note.trim(),
    principalPaise,
    loanTakenDate: form.loanTakenDate,
    receivedMethod: form.receivedMethod,
    requestId,
  }
  if (category === 'interest_free') {
    if (form.expectedClosureDate) {
      if (!isDate(form.expectedClosureDate)) return bad('Choose a valid expected closing date')
      payload.expectedClosureDate = form.expectedClosureDate
    }
    return { payload }
  }
  const rate = percent(form.rate)
  if (rate === null) return bad('Enter the yearly interest rate like 12 or 10.25 (up to 2 decimals, not above 100)')
  payload.annualRatePercent = rate
  const installments = Number(form.installments)
  if (!Number.isInteger(installments) || installments < 1 || installments > 1200) {
    return bad('Enter the number of installments from 1 to 1200')
  }
  payload.installments = installments
  if (category !== 'reducing_daily' && !isDate(form.firstDueDate)) return bad('Choose the first EMI date')
  if (form.firstDueDate) {
    if (!isDate(form.firstDueDate)) return bad('Choose a valid first EMI date')
    if (form.firstDueDate < form.loanTakenDate) return bad('The first EMI cannot be before the day the loan was taken')
    payload.firstDueDate = form.firstDueDate
  }
  if (category === 'flat') payload.frequency = form.frequency
  if (category === 'reducing_daily') payload.dayCount = form.dayCount
  if (form.emi.trim() && category !== 'flat') {
    const emi = money(form.emi)
    if (!emi) return bad("Enter the lender's EMI like 8884.88, or leave it empty to calculate it")
    payload.emiPaise = emi
  }
  payload.allocationMethod = form.allocationMethod
  if (form.graceDays.trim()) {
    const g = Number(form.graceDays)
    if (!Number.isInteger(g) || g < 0 || g > 365) return bad('Grace days must be a whole number from 0 to 365')
    payload.graceDays = g
  }
  if (form.lateFee.trim()) {
    const fee = money(form.lateFee)
    if (fee === null) return bad('Enter the late fee like 500, or leave it empty')
    payload.lateFeeFlatPaise = fee
  }
  return { payload }
}

export const emptyPayForm = () => ({
  kind: 'emi', amount: '', date: dateKey(), method: 'bank', lateFee: '', reference: '', note: '',
  allocationMethod: '', manualPrincipal: '', manualInterest: '', reschedule: 'reduce_tenure', chargePercent: '',
})

// The payment form -> the fields the server wants. Returns { error } or { values }.
export function readPayment(form, category) {
  const bad = (error) => ({ error })
  if (!isDate(form.date)) return bad('Choose the payment date')
  const values = { kind: form.kind, method: form.method, date: form.date }
  const late = form.lateFee.trim() ? money(form.lateFee) : 0
  if (late === null) return bad('Enter the late fee like 500, or leave it empty')
  if (late > 0) values.lateFeePaise = late
  if (form.kind === 'closure') {
    if (form.chargePercent.trim()) {
      const c = percent(form.chargePercent)
      if (c === null || c > 20) return bad('Enter the prepayment charge as a percent from 0 to 20')
      values.prepaymentChargeBp = Math.round(c * 100)
    }
    return { values }
  }
  if (form.allocationMethod === 'manual' && !['extra_principal', 'interest_only'].includes(form.kind)) {
    const p = money(form.manualPrincipal || '0')
    const i = money(form.manualInterest || '0')
    if (p === null || i === null) return bad('Enter the principal and interest like 5000 or 5000.50')
    if (p + i + late <= 0) return bad('Enter the amount paid')
    values.amountPaise = p + i + late
    values.allocationMethod = 'manual'
    values.manual = { principalPaise: p, interestPaise: i }
    return { values }
  }
  const amount = money(form.amount)
  if (!amount) return bad('Enter the amount paid like 8884.88')
  values.amountPaise = amount
  if (form.allocationMethod && form.allocationMethod !== 'manual' && form.kind === 'emi') values.allocationMethod = form.allocationMethod
  if (form.kind === 'extra_principal' && category === 'reducing_monthly') values.rescheduleOption = form.reschedule
  return { values }
}

export function previewQuery(values) {
  const q = { kind: values.kind, date: values.date }
  if (values.amountPaise) q.amountPaise = values.amountPaise
  if (values.lateFeePaise) q.lateFeePaise = values.lateFeePaise
  if (values.allocationMethod) q.allocationMethod = values.allocationMethod
  if (values.manual) {
    q.manualPrincipalPaise = values.manual.principalPaise
    q.manualInterestPaise = values.manual.interestPaise
  }
  if (values.rescheduleOption) q.rescheduleOption = values.rescheduleOption
  if (values.prepaymentChargeBp) q.prepaymentChargeBp = values.prepaymentChargeBp
  return q
}