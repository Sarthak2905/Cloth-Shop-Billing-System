export const CATEGORIES = [
  ['rent', 'Rent'],
  ['electricity', 'Light bill'],
  ['salary', 'Salary'],
  ['tea', 'Tea'],
  ['transport', 'Transport'],
  ['goods_transport', 'Goods transport'],
  ['emi_interest', 'EMI interest'],
  ['other', 'Other'],
]

export const METHODS = [
  ['cash', 'Cash'],
  ['upi', 'UPI'],
  ['bank', 'Bank'],
]

export const categoryLabel = (id) =>
  CATEGORIES.find(([key]) => key === id)?.[1] ?? id
export const methodLabel = (id) =>
  METHODS.find(([key]) => key === id)?.[1] ?? id

const pad = (n) => String(n).padStart(2, '0')

// A date as "YYYY-MM-DD" in this computer's own time.
export const dateKey = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

// What the day / month / year box starts with.
export function defaultPeriodValue(period, now = new Date()) {
  if (period === 'day') return dateKey(now)
  if (period === 'month') return dateKey(now).slice(0, 7)
  return String(now.getFullYear())
}

// day "2026-11-10", month "2026-11", year "2026" -> { from, to } as day keys.
export function periodRange(period, value) {
  if (period === 'day') return { from: value, to: value }
  if (period === 'month') return { from: `${value}-01`, to: `${value}-31` }
  return { from: `${value}-01-01`, to: `${value}-12-31` }
}

// "1250.50" -> 125050. Returns null when it is not a valid amount.
// allowZero is for purchases (a cost of 0 or "paid nothing"); it also allows bigger amounts.
export function rupeesToPaise(text, { allowZero = false } = {}) {
  const clean = String(text ?? '').replace(/[₹,\s]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  const paise = Math.round(Number(clean) * 100)
  if (allowZero) return paise >= 0 && paise <= 10_000_000_000 ? paise : null
  return paise >= 1 && paise <= 100_000_000 ? paise : null
}

// 125050 -> "1250.5"
export const paiseToInput = (paise) => String((paise ?? 0) / 100)
