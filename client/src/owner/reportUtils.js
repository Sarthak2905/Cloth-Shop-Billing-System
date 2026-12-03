import { dateKey } from './expenseUtils'

const pad = (n) => String(n).padStart(2, '0')

// Reports need REAL last days (the server refuses 2026-11-31).
export function reportRange(period, value) {
  if (period === 'day') return { from: value, to: value }
  if (period === 'year') return { from: `${value}-01-01`, to: `${value}-12-31` }
  const [y, m] = value.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${value}-01`, to: `${value}-${pad(last)}` }
}

// Rows -> CSV that Excel opens correctly (with Marathi text too).
export function toCsv(rows) {
  const cell = (v) => {
    const t = String(v ?? '')
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  return `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`
}

const rs = (paise) => ((paise ?? 0) / 100).toFixed(2)

// The report as simple rows, for the Excel (CSV) download.
export function reportRows({ range, pl, gst, book }) {
  const rows = [
    ['Report', `${range.from} to ${range.to}`],
    [],
    ['PROFIT AND LOSS'],
    ['Bills', pl.bills],
    ['Sales without GST', rs(pl.salesPaise)],
    ['Cost of items sold', rs(pl.costPaise)],
    ['Gross profit', rs(pl.grossProfitPaise)],
  ]
  for (const e of pl.expenseByCategory) rows.push([`Expense: ${e.category}`, rs(e.totalPaise)])
    rows.push(
      ['Loan interest', rs(pl.loanInterestPaise)],
      ['Loan fees', rs(pl.loanFeesPaise ?? 0)],
      ['Net profit', rs(pl.netProfitPaise)],
      [],
    )
  rows.push(['GST COLLECTED'], ['Rate %', 'Taxable', 'GST'])
  for (const g of gst.byRate) rows.push([g.ratePercent, rs(g.taxablePaise), rs(g.taxPaise)])
  rows.push(['Total', rs(gst.taxablePaise), rs(gst.taxPaise)], [])
  if (book?.configured) {
    rows.push(['CASH AND BANK'], ['Account', 'Opening', 'In', 'Out', 'Closing'])
    for (const [name, a] of Object.entries(book.accounts)) {
      rows.push([name, rs(a.openingPaise), rs(a.inPaise), rs(a.outPaise), rs(a.closingPaise)])
    }
  }
  return rows
}

export function saveTextFile(name, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const today = () => dateKey()