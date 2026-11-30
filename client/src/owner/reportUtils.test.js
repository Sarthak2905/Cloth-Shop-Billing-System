import { expect, test } from 'vitest'
import { reportRange, reportRows, toCsv } from './reportUtils'

test('report ranges end on a real day', () => {
  expect(reportRange('month', '2026-11')).toEqual({
    from: '2026-11-01',
    to: '2026-11-30',
  })
  expect(reportRange('month', '2028-02')).toEqual({
    from: '2028-02-01',
    to: '2028-02-29',
  })
  expect(reportRange('year', '2026')).toEqual({
    from: '2026-01-01',
    to: '2026-12-31',
  })
  expect(reportRange('day', '2026-11-10')).toEqual({
    from: '2026-11-10',
    to: '2026-11-10',
  })
})

test('CSV quotes commas, quotes and keeps Marathi', () => {
  const csv = toCsv([
    ['a,b', 'say "hi"', 'कुर्ता'],
    [1, 2.5],
  ])
  expect(csv.startsWith('\uFEFF')).toBe(true)
  expect(csv).toContain('"a,b","say ""hi""",कुर्ता')
  expect(csv).toContain('1,2.5')
})

test('report rows show rupees, not paise', () => {
  const rows = reportRows({
    range: { from: '2026-11-01', to: '2026-11-30' },
    pl: {
      bills: 2,
      salesPaise: 300000,
      costPaise: 160000,
      grossProfitPaise: 140000,
      expenseByCategory: [{ category: 'rent', totalPaise: 50000 }],
      loanInterestPaise: 0,
      netProfitPaise: 90000,
    },
    gst: {
      byRate: [{ ratePercent: 5, taxablePaise: 100000, taxPaise: 5000 }],
      taxablePaise: 100000,
      taxPaise: 5000,
    },
    book: { configured: false },
  })
  expect(rows.find((r) => r[0] === 'Net profit')[1]).toBe('900.00')
  expect(rows.find((r) => r[0] === 'Expense: rent')[1]).toBe('500.00')
})
