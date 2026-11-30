import { ownerRequest } from './ownerApi'

const query = (params) => {
  const search = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') search.set(k, v)
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export const listSuppliers = ({ status = 'active', q, limit = 100 } = {}) =>
  ownerRequest('GET', `/suppliers${query({ status, q, limit })}`)
export const getSupplier = (id) => ownerRequest('GET', `/suppliers/${id}`)
export const createSupplier = (data) => ownerRequest('POST', '/suppliers', data)
export const updateSupplier = (id, data) =>
  ownerRequest('PATCH', `/suppliers/${id}`, data)
export const paySupplier = (id, data) =>
  ownerRequest('POST', `/suppliers/${id}/payments`, data)
export const cancelSupplierPayment = (id, reason) =>
  ownerRequest('POST', `/suppliers/payments/${id}/cancel`, { reason })

export const listPurchases = ({
  supplierId,
  status = 'all',
  from,
  to,
  limit = 100,
} = {}) =>
  ownerRequest(
    'GET',
    `/purchases${query({ supplierId, status, from, to, limit })}`,
  )
export const createPurchase = (data) => ownerRequest('POST', '/purchases', data)
export const cancelPurchase = (id, reason) =>
  ownerRequest('POST', `/purchases/${id}/cancel`, { reason })
export const searchPurchaseItems = (q) =>
  ownerRequest('GET', `/purchases/items/search${query({ q })}`)
