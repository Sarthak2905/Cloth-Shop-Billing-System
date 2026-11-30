import { ownerRequest } from './ownerApi'

const query = (params) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '')
      search.set(key, value)
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export const expenseSummary = ({ from, to } = {}) =>
  ownerRequest('GET', `/expenses/summary${query({ from, to })}`)

export const listExpenses = ({
  from,
  to,
  category,
  status = 'all',
  limit = 100,
} = {}) =>
  ownerRequest(
    'GET',
    `/expenses${query({ from, to, category, status, limit })}`,
  )

export const createExpense = (data) => ownerRequest('POST', '/expenses', data)
export const updateExpense = (id, data) =>
  ownerRequest('PATCH', `/expenses/${id}`, data)
export const cancelExpense = (id, reason) =>
  ownerRequest('POST', `/expenses/${id}/cancel`, { reason })
