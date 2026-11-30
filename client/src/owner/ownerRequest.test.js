import { afterEach, expect, test, vi } from 'vitest'
import {
  adminLogin,
  adminLogout,
  getAdminState,
  ownerRequest,
} from './ownerApi'

const reply = (status, body) =>
  vi
    .fn()
    .mockResolvedValue({ ok: status < 300, status, json: async () => body })

afterEach(() => adminLogout())

async function signIn() {
  await adminLogin('owner', 'secret', {
    fetchImpl: reply(200, {
      token: 't',
      user: { role: 'admin', username: 'owner' },
    }),
  })
}

test('a POST sends the data as JSON with the admin token', async () => {
  await signIn()
  const fetchImpl = reply(201, { expense: { id: 'e1' } })

  const result = await ownerRequest(
    'POST',
    '/expenses',
    { amountPaise: 500 },
    { fetchImpl },
  )

  expect(result).toEqual({ expense: { id: 'e1' } })
  const [url, init] = fetchImpl.mock.calls[0]
  expect(url).toContain('/owner/expenses')
  expect(init.method).toBe('POST')
  expect(init.headers.Authorization).toBe('Bearer t')
  expect(init.headers['Content-Type']).toBe('application/json')
  expect(JSON.parse(init.body)).toEqual({ amountPaise: 500 })
})

test('a GET sends no body', async () => {
  await signIn()
  const fetchImpl = reply(200, {})
  await ownerRequest('GET', '/dashboard', undefined, { fetchImpl })
  expect(fetchImpl.mock.calls[0][1].body).toBeUndefined()
})

test('a refused request shows the first field problem from the server', async () => {
  await signIn()
  const fetchImpl = reply(400, {
    error: {
      message: 'Some fields are invalid',
      details: [{ field: 'date', message: 'Not a real date' }],
    },
  })
  await expect(
    ownerRequest('POST', '/expenses', {}, { fetchImpl }),
  ).rejects.toThrow('Not a real date')
  expect(getAdminState().token).toBe('t') // a 400 does not log the admin out
})

test('without an admin login nothing is sent', async () => {
  const fetchImpl = reply(200, {})
  await expect(
    ownerRequest('GET', '/dashboard', undefined, { fetchImpl }),
  ).rejects.toThrow('sign in')
  expect(fetchImpl).not.toHaveBeenCalled()
})
