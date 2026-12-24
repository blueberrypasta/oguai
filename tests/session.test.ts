import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildPersistentCookieStrings,
  createSingleflightRefresh,
  hasAuthJwtCookie,
  isBrowserOnline,
  parseCookieHeader,
  persistExistingAuthCookies,
  shouldAttemptRefresh,
  shouldPersistOnAuthEvent,
  type CookieStoreLike,
} from '../src/lib/session.ts'

describe('parseCookieHeader', () => {
  it('parses cookies preserving equals signs in values and ignores malformed parts', () => {
    const parsed = parseCookieHeader('foo=bar; nf_jwt=a.b.c== ; ; invalid; =empty; __proto__=pollute')
    assert.equal(parsed.foo, 'bar')
    assert.equal(parsed.nf_jwt, 'a.b.c==')
    assert.equal(Object.getPrototypeOf(parsed), null)
    assert.equal(parsed['__proto__'], 'pollute')
  })
})

describe('hasAuthJwtCookie', () => {
  it('returns true only when non-empty nf_jwt exists', () => {
    assert.equal(hasAuthJwtCookie('nf_jwt=token123; nf_refresh=ref456'), true)
    assert.equal(hasAuthJwtCookie('nf_refresh=ref456'), false)
    assert.equal(hasAuthJwtCookie('nf_jwt=; nf_refresh=ref456'), false)
    assert.equal(hasAuthJwtCookie('nf_jwt_extra=token123'), false)
    assert.equal(hasAuthJwtCookie(''), false)
  })
})

describe('buildPersistentCookieStrings', () => {
  it('reissues only existing non-empty nf_jwt and nf_refresh with exact attributes', () => {
    const result = buildPersistentCookieStrings('other=1; nf_jwt=jwt.val; nf_refresh=ref.val; extra=2')
    assert.deepEqual(result, [
      'nf_jwt=jwt.val; path=/; Secure; SameSite=Lax; Max-Age=31536000',
      'nf_refresh=ref.val; path=/; Secure; SameSite=Lax; Max-Age=31536000',
    ])
  })

  it('reissues only nf_jwt when nf_refresh is absent', () => {
    const result = buildPersistentCookieStrings('nf_jwt=only.jwt')
    assert.deepEqual(result, ['nf_jwt=only.jwt; path=/; Secure; SameSite=Lax; Max-Age=31536000'])
  })

  it('skips empty or missing auth cookies', () => {
    assert.deepEqual(buildPersistentCookieStrings('nf_jwt=; nf_refresh='), [])
    assert.deepEqual(buildPersistentCookieStrings('session=abc'), [])
  })
})

describe('persistExistingAuthCookies', () => {
  it('writes each reissued cookie individually to the cookie store', () => {
    const writes: string[] = []
    const store: CookieStoreLike = {
      get cookie() {
        return 'other=x; nf_jwt=abc; nf_refresh=def'
      },
      set cookie(value: string) {
        writes.push(value)
      },
    }
    const count = persistExistingAuthCookies(store)
    assert.equal(count, 2)
    assert.deepEqual(writes, [
      'nf_jwt=abc; path=/; Secure; SameSite=Lax; Max-Age=31536000',
      'nf_refresh=def; path=/; Secure; SameSite=Lax; Max-Age=31536000',
    ])
  })

  it('does nothing when auth cookies are missing or store is undefined', () => {
    const writes: string[] = []
    const store: CookieStoreLike = {
      get cookie() {
        return 'other=x'
      },
      set cookie(value: string) {
        writes.push(value)
      },
    }
    assert.equal(persistExistingAuthCookies(store), 0)
    assert.deepEqual(writes, [])
    assert.equal(persistExistingAuthCookies(undefined), 0)
  })
})

describe('shouldPersistOnAuthEvent', () => {
  it('allows only LOGIN and TOKEN_REFRESH', () => {
    assert.equal(shouldPersistOnAuthEvent('login'), true)
    assert.equal(shouldPersistOnAuthEvent('token_refresh'), true)
    assert.equal(shouldPersistOnAuthEvent('logout'), false)
    assert.equal(shouldPersistOnAuthEvent('SIGNUP'), false)
    assert.equal(shouldPersistOnAuthEvent(undefined), false)
  })
})

describe('isBrowserOnline and shouldAttemptRefresh', () => {
  it('checks online status and non-empty nf_jwt and optional email', () => {
    assert.equal(isBrowserOnline({ onLine: true }), true)
    assert.equal(isBrowserOnline({ onLine: undefined }), true)
    assert.equal(isBrowserOnline({ onLine: false }), false)

    assert.equal(shouldAttemptRefresh({ online: true, cookieString: 'nf_jwt=abc' }), true)
    assert.equal(shouldAttemptRefresh({ online: false, cookieString: 'nf_jwt=abc' }), false)
    assert.equal(shouldAttemptRefresh({ online: true, cookieString: 'nf_refresh=ref' }), false)
    assert.equal(shouldAttemptRefresh({ online: true, cookieString: 'nf_jwt=abc', email: '' }), false)
    assert.equal(
      shouldAttemptRefresh({ online: true, cookieString: 'nf_jwt=abc', email: 'user@example.com' }),
      true,
    )
  })
})

describe('createSingleflightRefresh', () => {
  it('skips refresh when offline, missing nf_jwt, or empty email', async () => {
    let calls = 0
    const sf = createSingleflightRefresh({
      getOnline: () => false,
      getCookieString: () => 'nf_jwt=abc',
    })
    assert.equal(await sf.run(async () => { calls += 1 }), false)
    assert.equal(
      await sf.run(async () => { calls += 1 }, { online: true, cookieString: 'nf_refresh=only' }),
      false,
    )
    assert.equal(
      await sf.run(async () => { calls += 1 }, { online: true, cookieString: 'nf_jwt=abc', email: '  ' }),
      false,
    )
    assert.equal(calls, 0)
  })

  it('deduplicates concurrent refresh calls and allows a fresh call afterward', async () => {
    let calls = 0
    let release!: () => void
    const sf = createSingleflightRefresh({
      getOnline: () => true,
      getCookieString: () => 'nf_jwt=abc',
    })
    const refresh = () =>
      new Promise<void>(resolve => {
        calls += 1
        release = resolve
      })

    const p1 = sf.run(refresh)
    const p2 = sf.run(refresh, { email: 'user@example.com' })
    await Promise.resolve()
    assert.equal(calls, 1)
    release()
    assert.deepEqual(await Promise.all([p1, p2]), [true, true])

    assert.equal(await sf.run(async () => { calls += 1 }), true)
    assert.equal(calls, 2)
  })

  it('catches refresh errors and returns false without poisoning later calls', async () => {
    let calls = 0
    const sf = createSingleflightRefresh({
      getOnline: () => true,
      getCookieString: () => 'nf_jwt=abc',
    })
    const ok1 = await sf.run(async () => {
      calls += 1
      throw new Error('network error')
    })
    assert.equal(ok1, false)
    const ok2 = await sf.run(async () => {
      calls += 1
    })
    assert.equal(ok2, true)
    assert.equal(calls, 2)
  })

  it('invalidates in-flight refresh on logout or account switch', async () => {
    let calls = 0
    let releaseFirst!: () => void
    const sf = createSingleflightRefresh({
      getOnline: () => true,
      getCookieString: () => 'nf_jwt=abc',
    })
    const p1 = sf.run(
      () =>
        new Promise<void>(resolve => {
          calls += 1
          releaseFirst = resolve
        }),
    )
    await Promise.resolve()
    sf.invalidate()
    const p2 = sf.run(async () => {
      calls += 1
    })
    releaseFirst()
    assert.equal(await p1, false)
    assert.equal(await p2, true)
    assert.equal(calls, 2)
  })
})
