export const PERSIST_COOKIE_NAMES = ['nf_jwt', 'nf_refresh'] as const
export type PersistCookieName = (typeof PERSIST_COOKIE_NAMES)[number]
export const PERSIST_MAX_AGE_SECONDS = 31536000

const PERSIST_AUTH_EVENTS = new Set<string>(['login', 'token_refresh'])

export interface CookieStoreLike {
  cookie: string
}

export interface RefreshEligibilityInput {
  online: boolean
  cookieString: string
  email?: string
}

export interface SingleflightRefreshOptions {
  online?: boolean
  cookieString?: string
  email?: string
}

export interface SingleflightRefreshController {
  run: (refresh: () => Promise<unknown>, options?: SingleflightRefreshOptions) => Promise<boolean>
  invalidate: () => void
}

function getDefaultCookieStore(): CookieStoreLike | undefined {
  return typeof document !== 'undefined' ? document : undefined
}

export function parseCookieHeader(cookieString: string): Record<string, string> {
  const cookies: Record<string, string> = Object.create(null)
  if (!cookieString) return cookies
  for (const segment of cookieString.split(';')) {
    const eq = segment.indexOf('=')
    if (eq <= 0) continue
    const name = segment.slice(0, eq).trim()
    if (!name) continue
    const value = segment.slice(eq + 1).trim()
    if (!Object.prototype.hasOwnProperty.call(cookies, name)) {
      cookies[name] = value
    }
  }
  return cookies
}

export function hasAuthJwtCookie(cookieString: string): boolean {
  const cookies = parseCookieHeader(cookieString)
  const value = cookies.nf_jwt
  return typeof value === 'string' && value.length > 0
}

export function buildPersistentCookieStrings(
  cookieString: string,
  maxAgeSeconds: number = PERSIST_MAX_AGE_SECONDS,
): string[] {
  if (!Number.isFinite(maxAgeSeconds) || maxAgeSeconds <= 0) return []
  const cookies = parseCookieHeader(cookieString)
  const statements: string[] = []
  const maxAge = Math.floor(maxAgeSeconds)
  for (const name of PERSIST_COOKIE_NAMES) {
    const value = cookies[name]
    if (typeof value === 'string' && value.length > 0) {
      statements.push(`${name}=${value}; path=/; Secure; SameSite=Lax; Max-Age=${maxAge}`)
    }
  }
  return statements
}

export function persistExistingAuthCookies(
  cookieStore: CookieStoreLike | undefined = getDefaultCookieStore(),
): number {
  if (!cookieStore) return 0
  let statements: string[]
  try {
    statements = buildPersistentCookieStrings(cookieStore.cookie)
  } catch {
    return 0
  }
  let written = 0
  for (const statement of statements) {
    try {
      cookieStore.cookie = statement
      written += 1
    } catch {
      // Ignore environments where cookie writes are blocked.
    }
  }
  return written
}

export function shouldPersistOnAuthEvent(event: unknown): boolean {
  return typeof event === 'string' && PERSIST_AUTH_EVENTS.has(event)
}

export function isBrowserOnline(
  nav: { onLine?: boolean } | undefined = typeof navigator !== 'undefined' ? navigator : undefined,
): boolean {
  return nav?.onLine !== false
}

export function shouldAttemptRefresh({ online, cookieString, email }: RefreshEligibilityInput): boolean {
  if (!online) return false
  if (email !== undefined && email.trim().length === 0) return false
  return hasAuthJwtCookie(cookieString)
}

export function createSingleflightRefresh(defaults?: {
  getOnline?: () => boolean
  getCookieString?: () => string
}): SingleflightRefreshController {
  let inFlight: Promise<boolean> | null = null
  let epoch = 0

  const getOnline = defaults?.getOnline ?? (() => isBrowserOnline())
  const getCookieString = defaults?.getCookieString ?? (() => getDefaultCookieStore()?.cookie ?? '')

  function invalidate(): void {
    epoch += 1
    inFlight = null
  }

  function run(
    refresh: () => Promise<unknown>,
    options?: SingleflightRefreshOptions,
  ): Promise<boolean> {
    const online = options?.online ?? getOnline()
    const cookieString = options?.cookieString ?? getCookieString()
    if (!shouldAttemptRefresh({ online, cookieString, email: options?.email })) {
      return Promise.resolve(false)
    }
    if (inFlight) {
      return inFlight
    }
    const runEpoch = epoch
    const pending = (async () => {
      await Promise.resolve()
      if (epoch !== runEpoch) return false
      try {
        await refresh()
        return epoch === runEpoch
      } catch {
        return false
      } finally {
        if (epoch === runEpoch) {
          inFlight = null
        }
      }
    })()
    inFlight = pending
    return pending
  }

  return { run, invalidate }
}

const defaultSingleflight = createSingleflightRefresh()

export function ensureFreshSession(
  refresh: () => Promise<unknown>,
  options?: SingleflightRefreshOptions,
): Promise<boolean> {
  return defaultSingleflight.run(refresh, options)
}

export function invalidateFreshSession(): void {
  defaultSingleflight.invalidate()
}
