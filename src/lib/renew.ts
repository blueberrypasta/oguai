import { parseCookieHeader, persistExistingAuthCookies } from './session'

export type AuthReason = 'missing' | 'expired' | 'revoked' | 'denied' | 'invalid' | 'network' | 'callback' | 'logout' | 'mismatch'
export type SessionCheck = { ok: true; email: string } | { ok: false; transient: boolean; reason: AuthReason }
export type EnsureOptions = { forceRefresh?: boolean; localOnly?: boolean; expectedEmail?: string }

export interface AuthDeps {
  fetchFn: typeof fetch
  getCookie: () => string
  setCookie: (cookie: string) => void
  getStorage: (key: string) => string | null
  setStorage: (key: string, value: string) => void
  removeStorage: (key: string) => void
  origin: string
  now: () => number
  parseCookies: (cookieString: string) => Record<string, string>
  persistSdkCookies?: () => void
  lock?: <T>(name: string, fn: () => Promise<T>) => Promise<T>
}

const JWT_COOKIE = 'nf_jwt', REFRESH_COOKIE = 'nf_refresh', GOTRUE_KEY = 'gotrue.user', LOGOUT_KEY = 'agigyeol:logged_out'
const MAX_AGE_SEC = 31536000, EXP_LEEWAY_MS = 90000

export function decodeJwtExpMs(jwt: string): number | null {
  try {
    const parts = jwt.split('.')
    if (parts.length !== 3 || !parts[1]) return null
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
    const json = typeof atob === 'function' ? atob(pad) : Buffer.from(pad, 'base64').toString('utf8')
    const payload = JSON.parse(json) as { exp?: unknown }
    return typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp * 1000 : null
  } catch { return null }
}

export function isJwtNearExp(jwt: string, now = Date.now(), leewayMs = EXP_LEEWAY_MS): boolean {
  const exp = decodeJwtExpMs(jwt)
  return exp === null || exp - now <= leewayMs
}

export function buildAuthCookie(name: string, value: string, maxAge = MAX_AGE_SEC): string {
  return `${name}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax; Secure`
}

export function decodeCookieValue(raw: string | undefined): string {
  if (!raw) return ''
  try { return decodeURIComponent(raw) } catch { return '' }
}

export function readGotrueRefreshToken(raw: string | null, origin: string): string {
  if (!raw || !origin) return ''
  try {
    const data = JSON.parse(raw) as { url?: unknown; token?: { refresh_token?: unknown } }
    if (typeof data?.url !== 'string' || !data.url || new URL(data.url, origin).origin !== origin) return ''
    return typeof data?.token?.refresh_token === 'string' ? data.token.refresh_token : ''
  } catch { return '' }
}

function browserDeps(): AuthDeps {
  const safeGet = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
  const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch {} }
  const safeDel = (k: string) => { try { localStorage.removeItem(k) } catch {} }
  return {
    fetchFn: (input, init) => {
      if (typeof AbortController === 'undefined') return fetch(input, init)
      const ac = new AbortController(), sig = init?.signal
      const onAbort = () => ac.abort(sig?.reason)
      if (sig?.aborted) ac.abort(sig.reason)
      else sig?.addEventListener('abort', onAbort, { once: true })
      const t = setTimeout(() => ac.abort(), 10_000)
      return fetch(input, { ...init, signal: ac.signal }).finally(() => { clearTimeout(t); sig?.removeEventListener('abort', onAbort) })
    },
    getCookie: () => (typeof document === 'undefined' ? '' : document.cookie),
    setCookie: c => { if (typeof document !== 'undefined') document.cookie = c },
    getStorage: safeGet, setStorage: safeSet, removeStorage: safeDel,
    origin: typeof location === 'undefined' ? '' : location.origin,
    now: () => Date.now(),
    parseCookies: parseCookieHeader,
    persistSdkCookies: persistExistingAuthCookies,
    lock: (name, fn) => (typeof navigator !== 'undefined' && navigator.locks?.request ? navigator.locks.request(name, fn) : fn()),
  }
}

export function createAuthManager(custom?: Partial<AuthDeps>) {
  const d = (): AuthDeps => ({ ...browserDeps(), ...custom })
  let epoch = 0, inflight: Promise<SessionCheck> | null = null, inflightForce = false, verifiedJwt = '', verifiedEmail = ''

  const readTokens = () => {
    const deps = d(), c = deps.parseCookies(deps.getCookie())
    const jwt = decodeCookieValue(c[JWT_COOKIE])
    let refresh = decodeCookieValue(c[REFRESH_COOKIE])
    if (!refresh && deps.getStorage(LOGOUT_KEY) !== '1') refresh = readGotrueRefreshToken(deps.getStorage(GOTRUE_KEY), deps.origin)
    return { jwt, refresh }
  }
  const writeTokens = (jwt: string, refresh: string) => {
    const deps = d()
    if (deps.getStorage(LOGOUT_KEY) === '1') return false
    deps.setCookie(buildAuthCookie(JWT_COOKIE, jwt))
    if (refresh) deps.setCookie(buildAuthCookie(REFRESH_COOKIE, refresh))
    deps.removeStorage(GOTRUE_KEY)
    return true
  }
  const clearAuth = (markLogout: boolean) => {
    verifiedJwt = ''; verifiedEmail = ''
    const deps = d()
    deps.setCookie(buildAuthCookie(JWT_COOKIE, '', 0))
    deps.setCookie(buildAuthCookie(REFRESH_COOKIE, '', 0))
    deps.removeStorage(GOTRUE_KEY)
    if (markLogout) deps.setStorage(LOGOUT_KEY, '1')
  }
  const verifyServer = async (expectedEmail?: string) => {
    try {
      const res = await d().fetchFn('/api/session', { credentials: 'same-origin', cache: 'no-store' })
      if (res.status === 401 || res.status === 403) return { code: res.status as 401 | 403, email: '' }
      if (!res.ok) return { code: 0 as const, email: '' }
      const body = await res.json().catch(() => null) as { email?: unknown } | null
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
      if (!email) return { code: 0 as const, email: '' }
      if (expectedEmail && email !== expectedEmail.trim().toLowerCase()) return { code: 'mismatch' as const, email }
      return { code: 200 as const, email }
    } catch { return { code: 0 as const, email: '' } }
  }
  const refreshTokens = async (refreshToken: string, startEpoch: number): Promise<SessionCheck | null> => {
    try {
      const res = await d().fetchFn('/.netlify/identity/token', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }).toString(),
      })
      if (res.status >= 500 || res.status === 429) return { ok: false, transient: true, reason: 'network' }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        if (epoch !== startEpoch || d().getStorage(LOGOUT_KEY) === '1') return { ok: false, transient: false, reason: 'logout' }
        clearAuth(false)
        return { ok: false, transient: false, reason: 'revoked' }
      }
      if (!res.ok) return { ok: false, transient: true, reason: 'network' }
      const data = await res.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown } | null
      const access = typeof data?.access_token === 'string' ? data.access_token : ''
      const nextRefresh = typeof data?.refresh_token === 'string' && data.refresh_token ? data.refresh_token : refreshToken
      if (!access) return { ok: false, transient: true, reason: 'network' }
      if (epoch !== startEpoch || d().getStorage(LOGOUT_KEY) === '1') return { ok: false, transient: false, reason: 'logout' }
      if (!writeTokens(access, nextRefresh)) return { ok: false, transient: false, reason: 'logout' }
      return null
    } catch { return { ok: false, transient: true, reason: 'network' } }
  }
  const runEnsure = async (opts?: EnsureOptions): Promise<SessionCheck> => {
    const deps = d(), startEpoch = epoch
    if (deps.getStorage(LOGOUT_KEY) === '1') return { ok: false, transient: false, reason: 'logout' }
    const { jwt, refresh } = readTokens()
    if (!jwt && !refresh) return { ok: false, transient: false, reason: 'missing' }
    const needsRefresh = Boolean(opts?.forceRefresh) || !jwt || isJwtNearExp(jwt, deps.now())
    const expected = opts?.expectedEmail?.trim().toLowerCase() || ''
    if (opts?.localOnly && !needsRefresh && verifiedJwt && jwt === verifiedJwt && (!expected || expected === verifiedEmail)) return { ok: true, email: verifiedEmail }
    if (!needsRefresh) {
      const check = await verifyServer(opts?.expectedEmail)
      if (check.code === 200) {
        if (epoch !== startEpoch || d().getStorage(LOGOUT_KEY) === '1') return { ok: false, transient: false, reason: 'logout' }
        d().persistSdkCookies?.()
        verifiedJwt = jwt; verifiedEmail = check.email
        return { ok: true, email: check.email }
      }
      if (check.code === 0) return { ok: false, transient: true, reason: 'network' }
      if (check.code === 'mismatch') return { ok: false, transient: false, reason: 'mismatch' }
      if (check.code === 403) { if (epoch === startEpoch && d().getStorage(LOGOUT_KEY) !== '1') clearAuth(false); return { ok: false, transient: false, reason: 'denied' } }
    }
    if (!refresh) { if (epoch !== startEpoch || d().getStorage(LOGOUT_KEY) === '1') return { ok: false, transient: false, reason: 'logout' }; clearAuth(false); return { ok: false, transient: false, reason: 'expired' } }
    const failed = await refreshTokens(refresh, startEpoch)
    if (failed) return failed
    const recheck = await verifyServer(opts?.expectedEmail)
    if (recheck.code === 200) {
      if (epoch !== startEpoch || d().getStorage(LOGOUT_KEY) === '1') return { ok: false, transient: false, reason: 'logout' }
      verifiedJwt = readTokens().jwt; verifiedEmail = recheck.email
      return { ok: true, email: recheck.email }
    }
    if (recheck.code === 0 || recheck.code === 401) return { ok: false, transient: true, reason: 'network' }
    if (recheck.code === 'mismatch') return { ok: false, transient: false, reason: 'mismatch' }
    if (epoch === startEpoch && d().getStorage(LOGOUT_KEY) !== '1') clearAuth(false)
    return { ok: false, transient: false, reason: 'denied' }
  }
  const ensureSession = async (opts?: EnsureOptions): Promise<SessionCheck> => {
    if (inflight) {
      if (!opts?.forceRefresh || inflightForce) return inflight
      await inflight.catch(() => null)
    }
    const deps = d(), run = () => (deps.lock ? deps.lock('agigyeol:auth', () => runEnsure(opts)) : runEnsure(opts))
    inflightForce = Boolean(opts?.forceRefresh)
    inflight = run().finally(() => { inflight = null; inflightForce = false })
    return inflight
  }
  const logoutSession = async (): Promise<void> => {
    epoch++; verifiedJwt = ''; verifiedEmail = ''
    const deps = d(), { jwt } = readTokens()
    deps.setStorage(LOGOUT_KEY, '1')
    try {
      if (jwt) await deps.fetchFn('/.netlify/identity/logout', { method: 'POST', headers: { Authorization: `Bearer ${jwt}` }, credentials: 'same-origin', cache: 'no-store' }).catch(() => {})
    } finally { clearAuth(true) }
  }
  const markLoginComplete = () => {
    epoch++; verifiedJwt = ''; verifiedEmail = ''
    const deps = d()
    deps.removeStorage(LOGOUT_KEY)
    deps.persistSdkCookies?.()
  }
  const hasAuthCookies = () => { const c = d().parseCookies(d().getCookie()); return Boolean(decodeCookieValue(c[JWT_COOKIE]) || decodeCookieValue(c[REFRESH_COOKIE])) }
  return { ensureSession, logoutSession, markLoginComplete, hasAuthCookies }
}

const defaultManager = createAuthManager()
export const { ensureSession, logoutSession, markLoginComplete, hasAuthCookies } = defaultManager
