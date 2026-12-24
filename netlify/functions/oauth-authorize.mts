import { randomBytes,timingSafeEqual } from 'node:crypto'
import { getUser } from '@netlify/identity'
import { allowedEmail } from '../shared.mts'
import type { Config } from '@netlify/functions'
import { z } from 'zod'
import { issueCode,keyPattern,readClient,resolveConnectionKey,scopes } from '../lib/mcp-auth.mts'
import { fields,params,redirectUri } from '../lib/oauth.mts'
export const config:Config={path:'/oauth/authorize',method:['GET','POST'],rateLimit:{windowSize:60,windowLimit:30,aggregateBy:['ip','domain']}}
const schema=z.object({
  client_id:z.uuid(),redirect_uri:redirectUri,code_challenge:z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method:z.literal('S256'),response_type:z.literal('code'),state:z.string().min(1).max(2048).optional(),
  resource:z.string().max(2048).optional(),scope:z.string().max(100).optional(),
})
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!))
const headers={
  'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
}
const csrfName='ag_oauth_csrf'
const csrfPattern=/^[A-Za-z0-9_-]{43}$/
const csrfCookie=(value:string,maxAge:number,secure:boolean)=>
  `${csrfName}=${value}; HttpOnly; SameSite=Lax; Path=/oauth/authorize; Max-Age=${maxAge}${secure?'; Secure':''}`
function validCsrf(request:Request,token?:string) {
  const cookies=request.headers.get('Cookie')?.split(';').map(cookie=>cookie.trim()) ?? []
  const matches=cookies.filter(cookie=>cookie.startsWith(csrfName+'='))
  const saved=matches[0]?.slice(csrfName.length+1) ?? ''
  return matches.length===1&&Boolean(token&&csrfPattern.test(token)&&csrfPattern.test(saved)&&
    timingSafeEqual(Buffer.from(token),Buffer.from(saved)))
}
function page(status:number,message:string,client?:string,input?:z.infer<typeof schema>,
  primary?:{email:string;csrf:string;cookie:string}|{login:string}) {
  const formPolicy=input?`'self' ${new URL(input.redirect_uri).origin}`:"'none'"
  const pageHeaders={...headers,'Content-Security-Policy':headers['Content-Security-Policy']+'; form-action '+formPolicy}
  if (primary&&'cookie' in primary) Object.assign(pageHeaders,{'Set-Cookie':primary.cookie})
  const hidden=Object.entries(input??{}).map(([name,value])=>`<input type="hidden" name="${name}" value="${escape(value)}">`).join('')
  const approval=primary&&('email' in primary
    ? `<form method="post" action="/oauth/authorize">${hidden}<input type="hidden" name="mode" value="session">
      <input type="hidden" name="csrf" value="${primary.csrf}">
      <strong>${escape(primary.email)} 계정으로 연결 승인</strong><button class="primary">연결 승인 / Authorize</button></form>`
    : `<a class="primary" href="${escape(primary.login)}">Google로 로그인해서 계속하기</a>`)
  const form=input?`<p><strong>${escape(client??'MCP')}</strong><br><small>${escape(new URL(input.redirect_uri).origin)}</small></p>
    <p>이 앱에 돌봄 및 성장 일기 기록을 조회하고 추가할 권한을 부여합니다.<br><small>Allow this app to read and add care and journal entries.</small></p>
    ${approval??''}
    <details><summary>MCP 연결 키(agk_...)로 승인</summary>
    <form method="post" action="/oauth/authorize">${hidden}<input type="hidden" name="mode" value="key"><label for="key">MCP 연결 키 / Connection key</label>
    <input id="key" name="key" type="password" autocomplete="off" required maxlength="47" placeholder="agk_…">
    <button>연결 승인 / Authorize</button></form></details>`:''
  return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>아기결 · 연결 승인</title><style>body{margin:0;background:#f4f6ef;color:#243323;font:1rem system-ui}main{box-sizing:border-box;width:calc(100% - 2rem);max-width:30rem;margin:5vh auto;padding:1.5rem;background:white;border-radius:1rem}form{display:grid;gap:.7rem}input,button{padding:.75rem;border:1px solid #879680;border-radius:.5rem;font:inherit}button{background:#355d40;color:white}main{overflow-wrap:anywhere}input{min-width:0}.primary{display:block;padding:.9rem;background:#355d40;color:white;border-radius:.5rem;text-align:center;font-weight:700}details{margin-top:1rem}summary{cursor:pointer}details form{margin-top:.75rem}</style>
    <main><h1>아기결 연결 승인</h1><p>${escape(message)}</p>${form}</main></html>`,{status,headers:pageHeaders})
}
export default async (request:Request)=>{
  const {origin,protocol,searchParams}=new URL(request.url)
  const secure=protocol==='https:'
  if (request.method==='POST'&&request.headers.get('Origin')&&request.headers.get('Origin')!==origin) {
    return page(403,'요청 출처를 확인해 주세요. / Invalid request origin.')
  }
  let raw:unknown
  try { raw=request.method==='GET'?params(searchParams):await fields(request) } catch { return page(400,'요청을 확인해 주세요. / Invalid authorization request.') }
  const result=schema.safeParse(raw)
  const resource=origin+'/mcp'
  if (!result.success||(result.data.resource&&result.data.resource!==resource)||
    result.data.scope?.split(/\s+/).some(scope=>!scopes.split(' ').includes(scope))) {
    return page(400,'요청을 확인해 주세요. / Invalid authorization request.')
  }
  const input=result.data
  try {
    const client=await readClient(input.client_id)
    if (!client?.redirectUris.includes(input.redirect_uri)) return page(400,'등록된 연결 주소를 확인해 주세요. / Unregistered redirect URI.')
    if (request.method==='GET') {
      const email=(await getUser())?.email?.trim()
      const message='연결할 계정을 확인하세요. / Review this connection.'
      if (!email) {
        const next='/oauth/authorize?'+searchParams.toString()
        return page(200,message,client.clientName,input,{login:'/?oauth_next='+encodeURIComponent(next)})
      }
      const csrf=randomBytes(32).toString('base64url')
      return page(200,message,client.clientName,input,{email,csrf,cookie:csrfCookie(csrf,600,secure)})
    }
    const submission=z.object({
      mode:z.enum(['session','key']).optional(),key:z.string().trim().optional(),csrf:z.string().optional(),
    }).safeParse(raw)
    if (!submission.success) return page(400,'요청을 확인해 주세요. / Invalid authorization request.')
    const {mode,key,csrf}=submission.data
    const session=mode==='session'||(!mode&&!key&&csrf!==undefined)
    let email:string|null
    if (session) {
      if (!validCsrf(request,csrf)) return page(403,'승인 화면을 다시 열어 주세요. / Reopen the authorization page.')
      email=(await getUser())?.email?.trim().toLowerCase() || null
      if (!email) return page(401,'Google 로그인이 필요해요. / Sign in with Google.')
      if (!allowedEmail(email)) return page(403,'이 계정은 사용할 수 없어요. / Account not allowed.')
    } else {
      email=key&&keyPattern.test(key)?await resolveConnectionKey(key):null
      if (!email) return page(401,'연결 키를 확인해 주세요. / Invalid connection key.',client.clientName,input)
    }
    const code=await issueCode({email,clientId:client.clientId,redirectUri:input.redirect_uri,codeChallenge:input.code_challenge,resource})
    const target=new URL(input.redirect_uri)
    target.searchParams.set('code',code)
    if (input.state!==undefined) target.searchParams.set('state',input.state)
    const responseHeaders=new Headers({...headers,Location:target.href})
    if (session) responseHeaders.set('Set-Cookie',csrfCookie('',0,secure))
    return new Response(null,{status:302,headers:responseHeaders})
  } catch { return page(503,'잠시 후 다시 시도해 주세요. / Try again shortly.') }
}
