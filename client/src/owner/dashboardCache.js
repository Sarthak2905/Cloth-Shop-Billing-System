import { fetchOwnerDashboard, getAdminState, subscribe } from './ownerApi'

// The dashboard numbers are kept in memory, so opening the dashboard again shows them
// at once while fresh numbers load in the background. The cache is cleared when the
// admin logs out (and it is never written to the disk).
export const FRESH_MS = 30 * 1000

let cache = null // { data, at }
let inflight = null

export const getCachedDashboard = () => cache

// force = true always asks the server. Otherwise a recent answer is reused.
export function loadDashboard({ force = false } = {}) {
  if (inflight) return inflight
  if (!force && cache && Date.now() - cache.at < FRESH_MS) {
    return Promise.resolve(cache.data)
  }
    const request = fetchOwnerDashboard({ fresh: force })
      .then((data) => {
        cache = { data, at: Date.now() }
        return data
      })
      .finally(() => {
        if (inflight === request) inflight = null
      })
  inflight = request
  return request
}

export function clearDashboardCache() {
  cache = null
  inflight = null
}

subscribe(() => {
  if (!getAdminState().token) clearDashboardCache()
})
