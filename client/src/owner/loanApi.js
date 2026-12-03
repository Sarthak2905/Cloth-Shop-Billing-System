import { ownerRequest } from './ownerApi'

const q = (params = {}) => {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '' && v !== null) s.set(k, v)
  const t = s.toString()
  return t ? `?${t}` : ''
}

// Loans made with the Loan & Borrowings module (flat, reducing, daily, interest-free).
export const createLoanV2 = (data) => ownerRequest('POST', '/loans', data)
export const getLoan = (id) => ownerRequest('GET', `/loans/${id}`)
export const getLoanSchedule = (id, params) => ownerRequest('GET', `/loans/${id}/schedule${q(params)}`)
export const listLoanPayments = (id) => ownerRequest('GET', `/loans/${id}/payments`)
// "What would happen if I paid this?" Nothing is saved.
export const previewLoanPayment = (id, params) => ownerRequest('GET', `/loans/${id}/payment-preview${q(params)}`)
export const payLoanV2 = (id, data) => ownerRequest('POST', `/loans/${id}/payments`, data)
export const reverseLoanPayment = (paymentId, reason) =>
  ownerRequest('POST', `/loans/payments/${paymentId}/reverse`, { reason })
export const getLoanReceipt = (paymentId) => ownerRequest('GET', `/loans/payments/${paymentId}/receipt`)



// "Delete" a loan: a loan with no payments is removed, a closed loan with payments is hidden.
export const deleteLoan = (id) => ownerRequest('DELETE', `/loans/${id}`)
export const restoreLoan = (id) => ownerRequest('POST', `/loans/${id}/restore`)
export const listHiddenLoans = () => ownerRequest('GET', '/loans?archived=1')