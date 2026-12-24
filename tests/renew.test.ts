import test from 'node:test'
import assert from 'node:assert/strict'
import { createAuthManager } from '../src/lib/renew'

const makeJwt = (expSec: number) => `h.${Buffer.from(JSON.stringify({ exp: expSec })).toString('base64url')}.s`
function makeEnv(fetchImpl: typeof fetch, nowMs = 1_000_000) {
  const cookies = new Map<string, string>(), storage = new Map<string, string>()
  const parseCookies = (s: string) => Object.fromEntries(s.split(';').map(v => v.trim()).filter(Boolean).map(p => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)] }))
  const setCookie = (c: string) => { const [nv, ...attrs] = c.split(';').map(s => s.trim()), i = nv.indexOf('='), k = nv.slice(0, i), v = nv.slice(i + 1); if (attrs.some(a => a.toLowerCase() === 'max-age=0') || !v) cookies.delete(k); else cookies.set(k, c) }
  const getCookie = () => [...cookies.values()].map(c => c.split(';')[0]).join('; ')
  const mgr = createAuthManager({ fetchFn: fetchImpl, getCookie, setCookie, getStorage: k => storage.get(k) ?? null, setStorage: (k, v) => storage.set(k, v), removeStorage: k => storage.delete(k), origin: 'https://app.test', now: () => nowMs, parseCookies })
  return { cookies, storage, mgr }
}

test('valid non-expiring jwt verifies /api/session without refresh', async () => {
  const jwt = makeJwt(2000), calls: string[] = []
  const { cookies, mgr } = makeEnv(async u => { calls.push(String(u)); return new Response(JSON.stringify({ email: 'u@example.com' }), { status: 200 }) })
  cookies.set('nf_jwt', `nf_jwt=${encodeURIComponent(jwt)}`)
  assert.deepEqual(await mgr.ensureSession(), { ok: true, email: 'u@example.com' })
  assert.deepEqual(calls, ['/api/session'])
})

test('reload refreshes via nf_refresh or same-origin gotrue.user and rotates cookies', async () => {
  const nextJwt = makeJwt(3000)
  const { cookies, storage, mgr } = makeEnv(async u => String(u).includes('/token') ? new Response(JSON.stringify({ access_token: nextJwt, refresh_token: 'r2+/' }), { status: 200 }) : new Response(JSON.stringify({ email: 'u@example.com' }), { status: 200 }))
  storage.set('gotrue.user', JSON.stringify({ url: 'https://app.test/.netlify/identity', token: { refresh_token: 'r1' } }))
  assert.deepEqual(await mgr.ensureSession(), { ok: true, email: 'u@example.com' })
  assert.match(cookies.get('nf_refresh') ?? '', /nf_refresh=r2%2B%2F; Max-Age=31536000; Path=\/; SameSite=Lax; Secure/)
  cookies.delete('nf_jwt'); storage.delete('gotrue.user')
  assert.deepEqual(await mgr.ensureSession(), { ok: true, email: 'u@example.com' })
})

test('network failure preserves cookies while rejected refresh clears auth', async () => {
  const { cookies, storage, mgr: netMgr } = makeEnv(async () => { throw new Error('offline') })
  cookies.set('nf_refresh', 'nf_refresh=r1'); storage.set('gotrue.user', '{"url":"https://app.test","token":{"refresh_token":"r1"}}')
  assert.deepEqual(await netMgr.ensureSession(), { ok: false, transient: true, reason: 'network' })
  assert.equal(cookies.has('nf_refresh'), true); assert.equal(storage.has('gotrue.user'), true)
  const { cookies: c2, storage: s2, mgr: revMgr } = makeEnv(async () => new Response('{"error":"invalid_grant"}', { status: 400 }))
  c2.set('nf_refresh', 'nf_refresh=r1'); s2.set('gotrue.user', '{"url":"https://app.test","token":{"refresh_token":"r1"}}')
  assert.deepEqual(await revMgr.ensureSession(), { ok: false, transient: false, reason: 'revoked' })
  assert.equal(c2.size, 0); assert.equal(s2.has('gotrue.user'), false)
})

test('logout sends bearer token, clears state even offline, and blocks fallback', async () => {
  const headers: string[] = []
  const { cookies, storage, mgr } = makeEnv(async (_u, init) => { headers.push(String((init?.headers as Record<string, string>)?.Authorization)); throw new Error('offline') })
  cookies.set('nf_jwt', `nf_jwt=${encodeURIComponent(makeJwt(2000))}`); cookies.set('nf_refresh', 'nf_refresh=r1')
  storage.set('gotrue.user', '{"url":"https://app.test","token":{"refresh_token":"r1"}}')
  await mgr.logoutSession()
  assert.match(headers[0], /^Bearer h\./); assert.equal(cookies.size, 0); assert.equal(storage.has('gotrue.user'), false)
  assert.deepEqual(await mgr.ensureSession(), { ok: false, transient: false, reason: 'logout' })
})
test('401 on /api/session refreshes token, removes gotrue.user, and verifies', async () => {
  const oldJwt = makeJwt(2000), nextJwt = makeJwt(3000), calls: string[] = []
  let sessionHits = 0
  const { cookies, storage, mgr } = makeEnv(async u => {
    const url = String(u)
    calls.push(url)
    if (url === '/.netlify/identity/token') return new Response(JSON.stringify({ access_token: nextJwt, refresh_token: 'r2' }), { status: 200 })
    if (++sessionHits === 1) return new Response(null, { status: 401 })
    return new Response(JSON.stringify({ email: 'u@example.com' }), { status: 200 })
  })
  cookies.set('nf_jwt', `nf_jwt=${encodeURIComponent(oldJwt)}`)
  cookies.set('nf_refresh', 'nf_refresh=r1')
  storage.set('gotrue.user', '{}')
  assert.deepEqual(await mgr.ensureSession(), { ok: true, email: 'u@example.com' })
  assert.deepEqual(calls, ['/api/session', '/.netlify/identity/token', '/api/session'])
  assert.equal(cookies.get('nf_refresh')?.includes('r2'), true)
  assert.equal(storage.has('gotrue.user'), false)
})

test('account mismatch returns mismatch without clearing shared cookies', async () => {
  const jwt = makeJwt(2000)
  const { cookies, mgr } = makeEnv(async () => new Response(JSON.stringify({ email: 'other@example.com' }), { status: 200 }))
  cookies.set('nf_jwt', `nf_jwt=${encodeURIComponent(jwt)}`)
  cookies.set('nf_refresh', 'nf_refresh=r1')
  assert.deepEqual(await mgr.ensureSession({ expectedEmail: 'u@example.com' }), { ok: false, transient: false, reason: 'mismatch' })
  assert.equal(cookies.has('nf_jwt'), true)
  assert.equal(cookies.has('nf_refresh'), true)
})
