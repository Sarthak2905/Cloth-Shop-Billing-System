import { ownerRequest } from './ownerApi'

const q = (params) => {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== '') s.set(k, v)
  const t = s.toString()
  return t ? `?${t}` : ''
}

export const getProfitLoss = (r) =>
  ownerRequest('GET', `/accounts/profit-loss${q(r)}`)
export const getGst = (r) => ownerRequest('GET', `/accounts/gst${q(r)}`)
export const getCashBook = (r) =>
  ownerRequest('GET', `/accounts/cashbook${q(r)}`)
export const getBalance = () => ownerRequest('GET', '/accounts/balance')
export const getAccountConfig = () => ownerRequest('GET', '/accounts/config')
export const saveAccountConfig = (data) =>
  ownerRequest('PUT', '/accounts/config', data)

export const listLoans = () => ownerRequest('GET', '/loans')
export const createLoan = (data) => ownerRequest('POST', '/loans', data)
export const updateLoan = (id, data) =>
  ownerRequest('PATCH', `/loans/${id}`, data)
export const payLoan = (id, data) =>
  ownerRequest('POST', `/loans/${id}/payments`, data)
export const cancelLoanPayment = (id, reason) =>
  ownerRequest('POST', `/loans/payments/${id}/cancel`, { reason })

export const listAudit = ({ action, page = 1, limit = 50 } = {}) =>
  ownerRequest('GET', `/audit${q({ action, page, limit })}`)

export const backupStatus = () => ownerRequest('GET', '/backup/status')

export const getTarget = () => ownerRequest('GET', '/accounts/target')
export const saveTarget = (monthlyTargetPaise) =>
  ownerRequest('PUT', '/accounts/target', { monthlyTargetPaise })

export const listAssets = () => ownerRequest('GET', '/assets')
export const createAsset = (data) => ownerRequest('POST', '/assets', data)
export const updateAsset = (id, data) =>
  ownerRequest('PATCH', `/assets/${id}`, data)
