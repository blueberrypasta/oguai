import { useEffect, useState } from 'react'
import { oauthLogin } from './lib/client'

const MESSAGES: Record<string, string> = {
  network: '네트워크 연결이 불안정해요. 연결되면 자동으로 다시 시도해요.',
  denied: '접근이 허용된 계정이 아니에요. 다른 Google 계정으로 로그인해 주세요.',
  callback: '로그인 처리 중 문제가 생겼어요. 다시 시도해 주세요.',
  expired: '로그인이 만료되었어요. 다시 로그인해 주세요.',
  revoked: '로그인이 만료되었어요. 다시 로그인해 주세요.',
  mismatch: '계정 정보가 바뀌어 다시 로그인이 필요해요.',
}

export function Login({ account }: { account: { email: string; google: boolean; reason?: string } | null }) {
  const [pending, setPending] = useState(false)
  const [err, setErr] = useState('')
  const isNetwork = account?.reason === 'network'

  useEffect(() => {
    if (!isNetwork) return
    const retry = () => location.reload()
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [isNetwork])

  useEffect(() => {
    const onPageShow = () => setPending(false)
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  const startGoogle = () => {
    if (pending) return
    setPending(true); setErr('')
    const onOAuthError = (e: unknown) => {
      if (e instanceof Error && e.message === 'Redirecting to OAuth provider') return
      setPending(false); setErr('로그인을 시작하지 못했어요. 다시 시도해 주세요.')
    }
    try { Promise.resolve(oauthLogin('google')).catch(onOAuthError) } catch (e) { onOAuthError(e) }
  }

  const notice = err || (account?.reason ? MESSAGES[account.reason] ?? '' : '')

  return (
    <main className="login">
      <section className="login-card">
        <img src="/icon-192.png" alt="" width={72} height={72}/>
        <h1>오구아이</h1>
        <p>AI 육아 기록 · OguAi</p>
        {!account ? <p role="status">로그인 상태를 확인하고 있어요...</p> : (
          <>
            {notice && <p role="alert">{notice}</p>}
            {account.google && <button type="button" onClick={startGoogle} disabled={pending} className="login-button">{pending ? 'Google로 이동 중...' : 'Google로 로그인'}</button>}
            {(isNetwork || !account.google) && <button type="button" onClick={() => location.reload()} className={account.google ? 'login-button login-retry' : 'login-button'}>다시 시도</button>}
          </>
        )}
      </section>
    </main>
  )
}
