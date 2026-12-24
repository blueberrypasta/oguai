import { useCallback, useEffect, useRef, useState } from 'react'
import { getSettings, handleAuthCallback, oauthLogin } from '@netlify/identity'
import { emptyState, isAppState, mergeAppState, migrateLegacyWeights, syncPayloadTooLarge, type AppState } from './merge'
import { type Prompt } from './gemini'
import { ensureSession, hasAuthCookies, logoutSession, markLoginComplete } from './renew'

const oauthNextKey = 'agigyeol:oauth_next', oauthAttemptKey = 'agigyeol:oauth_attempted'
const authParamRe = /^(?:access_token|refresh_token|expires_in|expires_at|token_type|provider_token|provider_refresh_token|state|error|error_description|code|confirmation_token|recovery_token|invite_token)$/
function safeOAuthNext(next: string | null): next is string {
  return Boolean(next?.startsWith('/oauth/authorize?') && !/\/\/|[\\#\x00-\x1f\x7f]|%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(next) && new URL(next, location.origin).origin === location.origin)
}
function captureOAuthNext() {
  const url = new URL(location.href), next = url.searchParams.get('oauth_next')
  if (next === null) return
  url.searchParams.delete('oauth_next')
  history.replaceState(history.state, '', url.pathname + url.search + url.hash)
  if (!safeOAuthNext(next)) return
  sessionStorage.setItem(oauthNextKey, next)
  sessionStorage.removeItem(oauthAttemptKey)
}
function resumeOAuth(email: string, google: boolean) {
  const next = sessionStorage.getItem(oauthNextKey)
  if (!safeOAuthNext(next)) return
  if (!email && google && !sessionStorage.getItem(oauthAttemptKey)) { sessionStorage.setItem(oauthAttemptKey, '1'); oauthLogin('google') }
  sessionStorage.removeItem(oauthNextKey); sessionStorage.removeItem(oauthAttemptKey)
  if (email) location.replace(next)
}
function parseCallbackUrl() {
  const url = new URL(location.href), hashParams = new URLSearchParams(url.hash.replace(/^#/, ''))
  let isCallback = false, hasError = false
  for (const p of [url.searchParams, hashParams]) {
    for (const k of [...p.keys()]) if (authParamRe.test(k)) { isCallback = true; if (k === 'error' || k === 'error_description') hasError = true; p.delete(k) }
  }
  const s = url.searchParams.toString(), h = hashParams.toString()
  return { isCallback, hasError, cleaned: url.pathname + (s ? '?' + s : '') + (h ? '#' + h : '') }
}
try { captureOAuthNext() } catch {}

export const auth = (async () => {
if (typeof location === 'undefined') return { email: '', ai: false, google: false, identity: false, reason: 'missing' as const };
  const cb = parseCallbackUrl(), settingsP = getSettings().catch(() => null)
  if (cb.isCallback) {
    let ok = false
    if (!cb.hasError) {
      const handled = await handleAuthCallback().catch(() => false)
      if (handled !== false && (handled as unknown) !== null) { markLoginComplete(); ok = hasAuthCookies() }
    }
    history.replaceState(history.state, '', cb.cleaned)
    if (ok) { location.reload(); return new Promise<never>(() => {}) }
    const settings = await settingsP
    return { email: '', ai: false, identity: typeof settings?.disableSignup === 'boolean', google: Boolean(settings?.providers?.google), reason: 'callback' as const }
  }
  const [session, settings] = await Promise.all([ensureSession(), settingsP])
  const email = session.ok ? session.email : '', google = Boolean(settings?.providers?.google)
  try { resumeOAuth(email, google) } catch {}
  return { email, ai: Boolean(email), identity: typeof settings?.disableSignup === 'boolean', google, ...(session.ok ? {} : { reason: session.reason }) }
})()
const logout = () => logoutSession()
export { logout, oauthLogin }
export function localGet(key:string) {
  try {return localStorage.getItem(key) ?? ''} catch {return ''}
}
export function localSet(key:string,value:string) {
  if(value) localStorage.setItem(key,value)
  else localStorage.removeItem(key)
}
const localKey='agigyeol:local'
const accountKey=(email:string)=>'agigyeol:account:'+email
function read(key:string):AppState {
  try {const value=JSON.parse(localGet(key));return isAppState(value)?migrateLegacyWeights({...value,care:value.care??{},weights:value.weights??{},pumps:value.pumps??{}}):emptyState()} catch {return emptyState()}
}
type Account={email:string;ai:boolean;identity:boolean;google:boolean}
export function useData() {
  const [state,setState]=useState(()=>read(localKey))
  const [account,setAccount]=useState<Account|null>(null)
  const [last,setLast]=useState('')
  const [syncStatus,setSyncStatus]=useState('')
  const [storageError,setStorageError]=useState('')
  const current=useRef(state)
  const scope=useRef(localKey)
  const revision=useRef(0)
  const busy=useRef(false)
  const changed=useRef(false)
  const write=useCallback((value:AppState)=>{
    current.current=value
    setState(value)
    try {localSet(scope.current,JSON.stringify(value));setStorageError('')} catch {setStorageError('브라우저 저장 공간이 부족해요. JSON 백업을 내려받아 주세요.')}
  },[])
  useEffect(()=>{
    let canceled=false
    void auth.then(info=>{
      if(canceled)return
      if(info.email) {
        const key=accountKey(info.email)
        const alreadyClaimed=localGet('agigyeol:local-owner')
        const local=(!alreadyClaimed || alreadyClaimed===info.email) ? read(localKey) : emptyState()
        try {if(!alreadyClaimed) localSet('agigyeol:local-owner',info.email)} catch {/* local mode remains usable */}
        scope.current=key
        write(mergeAppState(read(key),local))
        setLast(localGet(key+':last'))
      }
      setAccount(info)
    })
    return ()=>{canceled=true}
  },[write])
  const change=useCallback((mutate:(value:AppState)=>AppState)=>{
    revision.current++
    changed.current=true
    write(mutate(current.current))
  },[write])
  const sync=useCallback(async ()=>{
    if(!account?.email || busy.current)return
    const key=accountKey(account.email)
    busy.current=true
    setSyncStatus('동기화 중')
    const start=revision.current
    try {
      const pre = await ensureSession({ localOnly: true, expectedEmail: account.email })
      if (!pre.ok) {
        if (!pre.transient) setAccount(prev => prev ? { ...prev, email: '', ai: false, reason: pre.reason } : prev)
        throw new Error(pre.transient ? '네트워크 연결을 확인해 주세요.' : '다시 로그인해 주세요.')
      }
      const body=JSON.stringify(current.current)
      if (syncPayloadTooLarge(current.current,body)) {
        throw new Error('동기화 용량을 초과했어요. 오래된 사진을 정리하거나 JSON 백업을 이용해 주세요.')
      }
      const mkInit = (): RequestInit => ({ method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Care-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone }, body, cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(15000) })
      let result = await fetch('/api/sync', mkInit())
      if (result.status === 401) {
        const retried = await ensureSession({ forceRefresh: true, expectedEmail: account.email })
        if (!retried.ok) {
          if (!retried.transient) setAccount(prev => prev ? { ...prev, email: '', ai: false, reason: retried.reason } : prev)
          throw new Error(retried.transient ? '네트워크 연결을 확인해 주세요.' : '다시 로그인해 주세요.')
        }
        if (scope.current !== key) return
        result = await fetch('/api/sync', mkInit())
      }
      if (result.status === 401 || result.status === 403) setAccount(prev => prev ? { ...prev, email: '', ai: false, reason: result.status === 403 ? 'denied' : 'invalid' } : prev)
      const payload=await result.json().catch(()=>null)
      if(!result.ok) {
        if (result.status === 413) throw new Error(payload?.error || '동기화 용량을 초과했어요.')
        throw new Error(payload?.error||'동기화 실패')
      }
      if(!isAppState(payload?.data)||typeof payload?.updatedAt!=='string')throw new Error('동기화 응답을 확인할 수 없어요.')
      if(scope.current!==key)return
      changed.current = revision.current!==start
      write(mergeAppState(current.current,payload.data))
      setLast(payload.updatedAt)
      try {localSet(key+':last',payload.updatedAt)} catch {/* timestamp is optional */}
      setSyncStatus('자동 동기화 켜짐')
    } catch(error) {
      setSyncStatus(navigator.onLine?(error instanceof Error?error.message:'동기화 실패'):'오프라인 · 기기에 저장 중')
    } finally {busy.current=false}
  },[account?.email,write])
  useEffect(()=>{
    if(!account?.email)return
    void sync()
    const timer=window.setInterval(sync,30000)
    const onVisible=()=>{if(document.visibilityState==='visible')void sync()}
    window.addEventListener('online',sync)
    document.addEventListener('visibilitychange',onVisible)
    return ()=>{window.clearInterval(timer);window.removeEventListener('online',sync);document.removeEventListener('visibilitychange',onVisible)}
  },[account?.email,sync])
  useEffect(()=>{
    if(!account?.email || !changed.current)return
    const timer=window.setTimeout(sync,800)
    return ()=>window.clearTimeout(timer)
  },[state,account?.email,sync])
  return {state,account,last,sync,syncStatus,storageError,change}
}

export function download(name:string,body:string,type:string) {
  const url=URL.createObjectURL(new Blob([body],{type}))
  const link=document.createElement('a')
  link.href=url;link.download=name;link.click()
  window.setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export const maxPhotoInputBytes = 25_000_000
export const maxPhotoDataLength = 420_000
export async function compressedPhoto(file:File, maxLength = maxPhotoDataLength) {
  if(!file.type.startsWith('image/'))throw new Error('이미지 파일을 선택해 주세요.')
  if(file.size>maxPhotoInputBytes)throw new Error('25MB 이하의 이미지 파일을 선택해 주세요.')
  const url=URL.createObjectURL(file)
  try {
    const image=new Image()
    image.src=url
    await image.decode()
    const scale=Math.min(1,640/Math.max(image.naturalWidth,image.naturalHeight))
    const canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale))
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
    const context=canvas.getContext('2d')
    if(!context)throw new Error('사진을 처리할 수 없어요.')
    context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height)
    context.drawImage(image,0,0,canvas.width,canvas.height)
    for (const quality of [0.72, 0.55, 0.4, 0.28]) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality)
      if (dataUrl.length <= maxLength && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(dataUrl)) {
        return dataUrl
      }
    }
    throw new Error('사진 용량이 너무 커서 저장할 수 없어요.')
  } finally {URL.revokeObjectURL(url)}
}
export const signInMessage = '설정에서 허용된 Google 계정으로 로그인해 주세요.'
export async function ask(prompt: Prompt, signal: AbortSignal) {
  const response = await fetch('/api/gemini', {
    method: 'POST', credentials: 'same-origin', signal,
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify(prompt),
  })
  const payload = await response.json().catch(() => null)
  if (response.status === 401) throw new Error(signInMessage)
  if (!response.ok || typeof payload?.reply !== 'string') {
    throw new Error(payload?.error || 'AI 응답을 받지 못했어요. 다시 시도해 주세요.')
  }
  return payload.reply as string
}
