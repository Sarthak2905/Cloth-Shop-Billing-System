import { ownerRequest } from './ownerApi'

const query = (params) => {
  const search = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') search.set(k, v)
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export const listOldDues = ({ status = 'open', q } = {}) =>
  ownerRequest('GET', `/old-udhari${query({ status, q })}`)
export const createOldDue = (data) => ownerRequest('POST', '/old-udhari', data)
export const receiveOldDue = (id, data) =>
  ownerRequest('POST', `/old-udhari/${id}/receipts`, data)
export const cancelOldDueReceipt = (id, receiptId, reason) =>
  ownerRequest('POST', `/old-udhari/${id}/receipts/${receiptId}/cancel`, {
    reason,
  })
export const waiveOldDue = (id, reason) =>
  ownerRequest('POST', `/old-udhari/${id}/waive`, { reason })
export const cancelOldDue = (id, reason) =>
  ownerRequest('POST', `/old-udhari/${id}/cancel`, { reason })
