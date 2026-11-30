import { cleanName, customerKey } from './customer.js'
import { duePaise } from './payments.js'

// Groups the bills that still have money due by customer.
// A customer = one mobile number (or the same name when there is no number).
// A bill without any customer stays on its own, so nothing is hidden.
// Biggest amount first. Cancelled and fully paid bills are left out.
export function groupDues(sales) {
  const map = new Map()
  for (const sale of sales) {
    const due = duePaise(sale)
    if (due <= 0) continue
    const key = customerKey(sale) || `sale:${sale.id}`
    let group = map.get(key)
    if (!group) {
      group = {
        key,
        name: '',
        phone: sale.customerPhone ?? '',
        hasCustomer: !key.startsWith('sale:'),
        totalDuePaise: 0,
        oldestAt: sale.createdAt,
        bills: [],
      }
      map.set(key, group)
    }
    group.totalDuePaise += due
    group.bills.push(sale)
    if (sale.createdAt < group.oldestAt) group.oldestAt = sale.createdAt
    if (!group.name && sale.customerName)
      group.name = cleanName(sale.customerName)
    if (!group.phone && sale.customerPhone) group.phone = sale.customerPhone
  }
  const groups = [...map.values()]
  for (const g of groups)
    g.bills.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return groups.sort(
    (a, b) =>
      b.totalDuePaise - a.totalDuePaise || a.oldestAt.localeCompare(b.oldestAt),
  )
}

export const totalDue = (groups) =>
  groups.reduce((sum, g) => sum + g.totalDuePaise, 0)

// Does a group match what was typed (name, number or invoice number)?
export function groupMatches(group, text) {
  const q = String(text ?? '')
    .trim()
    .toLowerCase()
  if (!q) return true
  const digits = q.replace(/\D/g, '')
  return (
    group.name.toLowerCase().includes(q) ||
    (digits.length >= 3 && group.phone.includes(digits)) ||
    group.bills.some((b) =>
      String(b.invoiceNumber ?? '')
        .toLowerCase()
        .includes(q),
    )
  )
}
