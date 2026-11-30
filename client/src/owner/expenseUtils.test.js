import { expect, test } from 'vitest'
import {
  dateKey,
  defaultPeriodValue,
  periodRange,
  rupeesToPaise,
} from './expenseUtils'

test('amounts are turned into paise, and wrong amounts are refused', () => {
  expect(rupeesToPaise('250')).toBe(25000)
  expect(rupeesToPaise('1,250.50')).toBe(125050)
  expect(rupeesToPaise('₹ 99.9')).toBe(9990)
  for (const bad of ['', '0', 'abc', '12.345', '-5', '1e3', '1000000.01']) {
    expect(rupeesToPaise(bad)).toBeNull()
  }
})

test('a day, month and year become a range of days', () => {
  expect(periodRange('day', '2026-11-10')).toEqual({
    from: '2026-11-10',
    to: '2026-11-10',
  })
  expect(periodRange('month', '2026-11')).toEqual({
    from: '2026-11-01',
    to: '2026-11-31',
  })
  expect(periodRange('year', '2026')).toEqual({
    from: '2026-01-01',
    to: '2026-12-31',
  })
})

test('the boxes start with today, this month and this year', () => {
  const now = new Date(2026, 10, 5) // 5 Nov 2026
  expect(dateKey(now)).toBe('2026-11-05')
  expect(defaultPeriodValue('day', now)).toBe('2026-11-05')
  expect(defaultPeriodValue('month', now)).toBe('2026-11')
  expect(defaultPeriodValue('year', now)).toBe('2026')
})
