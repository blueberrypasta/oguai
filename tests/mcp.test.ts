import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { test,type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import mcp from '../netlify/functions/mcp.mts'
import keys from '../netlify/functions/mcp-keys.mts'
import metadata from '../netlify/functions/oauth-metadata.mts'
import register from '../netlify/functions/oauth-register.mts'
import authorize from '../netlify/functions/oauth-authorize.mts'
import token from '../netlify/functions/oauth-token.mts'
import sync from '../netlify/functions/sync.mts'
import { emptyState } from '../src/lib/merge'

const email='parent@example.test'
function blobsFixture(t:TestContext) {
  const originalFetch=globalThis.fetch
  const env=new Map([['ALLOWED_EMAILS',email]])
  const globals={
    Netlify:{env:{get:(key:string)=>env.get(key)}},
    netlifyIdentityContext:{user:{email,sub:'test',app_metadata:{provider:'google'}}},
    netlifyBlobsContext:Buffer.from(JSON.stringify({siteID:'site',token:'test-token',edgeURL:'https://blobs.example.test',uncachedEdgeURL:'https://blobs.example.test'})).toString('base64'),
  }
  const original=Object.fromEntries(Object.keys(globals).map(key=>[key,Reflect.get(globalThis,key)]))
  Object.assign(globalThis,globals)
  t.after(()=>Object.assign(globalThis,original))
  const blobs=new Map<string,{value:string;etag:string}>()
  let version=0
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(input instanceof Request?input.url:String(input))
    if (url.hostname!=='blobs.example.test') return originalFetch(input,init)
    const path=decodeURIComponent(url.pathname)
    const stored=blobs.get(path)
    const headers=new Headers(init?.headers)
    switch(init?.method?.toUpperCase()) {
      case 'GET': return stored?new Response(stored.value,{headers:{etag:stored.etag}}):new Response(null,{status:404})
      case 'PUT': {
        if (headers.has('if-match')&&headers.get('if-match')!==stored?.etag ||
          headers.get('if-none-match')==='*'&&stored) return new Response(null,{status:412})
        const etag=`"${++version}"`
        blobs.set(path,{value:String(init?.body),etag})
        return new Response(null,{status:200,headers:{etag}})
      }
      case 'DELETE': blobs.delete(path); return new Response(null,{status:204})
      default: throw new Error('Unexpected Blobs request')
    }
  })
  return {blobs,env,setUser:(value:string|null)=>Reflect.set(globalThis,'netlifyIdentityContext',{user:value?{...globals.netlifyIdentityContext.user,email:value}:null})}
}

const origin='https://app.example.test'
const jsonRequest=(path:string,body:unknown,method='POST')=>new Request(origin+path,{
  method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
})
const bearer=(value:string)=>({Authorization:'Bearer '+value})
async function keyForTest() {
  const response=await keys(jsonRequest('/api/mcp-keys',{}))
  assert.equal(response.status,201)
  const issued=await response.json()
  assert.match(issued.key,/^agk_/)
  return issued as {key:string;connection:{id:string}}
}
function toolResult(result:Awaited<ReturnType<Client['callTool']>>) {
  assert.equal(result.isError,undefined,JSON.stringify(result))
  const content=result.content as {text:string}[]
  return JSON.parse(content[0].text)
}
function toolError(result:Awaited<ReturnType<Client['callTool']>>) {
  assert.equal(result.isError,true,JSON.stringify(result))
  const content=result.content as {text:string}[]
  return JSON.parse(content[0].text)
}
async function startMcpServer(t:TestContext,authKey:string) {
  const listener=createServer(async(req,res)=>{
    try {
      const parts=[]
      for await (const chunk of req) parts.push(chunk)
      const request=new Request('http://'+req.headers.host+req.url,{method:req.method,headers:new Headers(req.headers as Record<string,string>),
        body:parts.length?Buffer.concat(parts):undefined})
      const response=await mcp(request)
      res.writeHead(response.status,Object.fromEntries(response.headers))
      if (response.body) Readable.fromWeb(response.body as import('node:stream/web').ReadableStream).pipe(res)
      else res.end()
    } catch {
      res.writeHead(500).end()
    }
  })
  let endpoint: URL
  try {
    await new Promise<void>((resolve,reject)=>{
      listener.once('error',reject)
      listener.listen(0,'127.0.0.1',resolve)
    })
    t.after(()=>{listener.closeAllConnections();listener.close()})
    const address=listener.address()
    assert.ok(address&&typeof address==='object')
    endpoint=new URL(`http://127.0.0.1:${address.port}/mcp`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error
    // Restricted runners can exercise the HTTP transport and Netlify handler through Web Requests.
    endpoint=new URL(origin+'/mcp')
    const fetchBlobs=globalThis.fetch
    globalThis.fetch=async (input,init)=>{
      const url=new URL(input instanceof Request ? input.url : String(input))
      return url.href===endpoint.href ? mcp(new Request(input,init)) : fetchBlobs(input,init)
    }
    const fetchMcp=globalThis.fetch
    t.after(()=>{if (globalThis.fetch===fetchMcp) globalThis.fetch=fetchBlobs})
    t.diagnostic('Loopback listen denied; using the same SDK HTTP transport with in-process Fetch.')
  }
  const client=new Client({name:'integration-test',version:'1.0.0'})
  const transport=new StreamableHTTPClientTransport(endpoint,{requestInit:{headers:bearer(authKey)}})
  await client.connect(transport)
  t.after(()=>client.close())
  return {endpoint,client}
}

test('MCP SDK initialize, list and care calls work over HTTP and share the app Blobs key',async t=>{
  const {blobs}=blobsFixture(t)
  const issued=await keyForTest()
  assert.ok([...blobs.keys()].some(key=>key.includes('key:'+createHash('sha256').update(issued.key).digest('hex'))))
  assert.ok([...blobs.values()].every(blob=>!blob.value.includes(issued.key)))
  const {endpoint,client}=await startMcpServer(t,issued.key)
  const missing=await fetch(endpoint,{method:'POST'})
  assert.equal(missing.status,401)
  assert.equal(missing.headers.get('www-authenticate'),`Bearer resource_metadata="${endpoint.origin}/.well-known/oauth-protected-resource"`)
  assert.equal(missing.headers.get('access-control-allow-origin'),'*')
  assert.equal((await fetch(endpoint,{method:'OPTIONS'})).status,204)
  assert.equal((await fetch(endpoint)).status,405)
  assert.equal(client.getServerVersion()?.name,'agigyeol')
  const {tools}=await client.listTools()
  assert.deepEqual(tools.map(tool=>tool.name).sort(),[
    'delete_care_log','delete_diary','get_leap_status','get_today_summary','list_care_logs',
    'log_diaper','log_diary','log_feeding','log_pumping','log_sleep','log_temperature','update_diaper','update_diary','update_feeding',
    'update_pumping','update_sleep','update_temperature',
  ])
  assert.equal(tools.find(tool=>tool.name==='get_today_summary')?.annotations?.readOnlyHint,true)
  for (const name of ['update_feeding','update_diaper','update_diary']) {
    assert.deepEqual(tools.find(tool=>tool.name===name)?.annotations,{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false})
  }
  for (const name of ['delete_care_log','delete_diary']) {
    assert.deepEqual(tools.find(tool=>tool.name===name)?.annotations,{readOnlyHint:false,destructiveHint:true,idempotentHint:true,openWorldHint:false})
  }
  const legacy=emptyState()
  delete legacy.care
  legacy.profile={at:1,value:{name:'',due:'2026-01-01',birth:'',photo:''}}
  const appUpdate=jsonRequest('/api/sync',legacy,'PUT')
  appUpdate.headers.set('X-Care-Time-Zone','UTC')
  const [,feeding,diaper]=await Promise.all([
    sync(appUpdate),
    client.callTool({name:'log_feeding',arguments:{method:'formula',amount_ml:20}}),
    client.callTool({name:'log_diaper',arguments:{type:'both',color:'yellow'}}),
  ])
  assert.equal(toolResult(feeding).source,'mcp')
  assert.equal(toolResult(diaper).diaperType,'both')
  const summary=toolResult(await client.callTool({name:'get_today_summary'}))
  assert.equal(summary.feedings,1)
  assert.equal(summary.totalMl,20)
  assert.equal(summary.pee,1)
  assert.equal(summary.poop,1)
  assert.equal(summary.lastFeeding.method,'formula')
  assert.ok(summary.leap.number>0)
  const legacyStatus=toolResult(await client.callTool({name:'get_leap_status'}))
  assert.equal(legacyStatus.birth,undefined)
  assert.equal(legacyStatus.birthTime,undefined)
  const birth='2026-01-02',birthTime='09:05'
  const updated={...legacy,profile:{at:2,value:{...legacy.profile.value!,birth,birthTime}}}
  const synced=await sync(jsonRequest('/api/sync',updated,'PUT'))
  assert.equal(synced.status,200)
  assert.equal((await synced.json()).data.profile.value.birthTime,birthTime)
  const updatedStatus=toolResult(await client.callTool({name:'get_leap_status'}))
  assert.deepEqual(updatedStatus,{...legacyStatus,birth,birthTime})
  const diary=toolResult(await client.callTool({name:'log_diary',arguments:{text:'첫 웃음'}}))
  assert.equal(toolResult(await client.callTool({name:'list_care_logs'})).logs.length,3)
  assert.equal(toolResult(await client.callTool({name:'list_care_logs',arguments:{kind:'diary',limit:1}})).logs[0].id,diary.id)
  const app=await sync(new Request(origin+'/api/sync'))
  const {data,timeZone}=await app.json()
  assert.equal(timeZone,'UTC')
  assert.equal(Object.keys(data.care).length,2)
  assert.equal(data.diary[diary.id].value.source,'mcp')
  const revoked=await keys(new Request(origin+'/api/mcp-keys?id='+issued.connection.id,{method:'DELETE'}))
  assert.equal(revoked.status,200)
  assert.equal((await fetch(endpoint,{method:'POST',headers:bearer(issued.key)})).status,401)
})

test('MCP update and delete tools mutate safely, reject wrong kinds without writing, and sync tombstones',async t=>{
  const {blobs}=blobsFixture(t)
  const issued=await keyForTest()
  const {client}=await startMcpServer(t,issued.key)
  const initial=emptyState()
  initial.profile={at:1,value:{name:'아기',due:'2026-01-01',birth:'2026-01-02',photo:''}}
  initial.diary['d-app-1']={at:1,value:{type:'스토리',leap:2,title:'원래 제목',text:'원래 본문',photo:'data:image/jpeg;base64,AAAA',created:1700000000000,source:'app'}}
  const initSync=jsonRequest('/api/sync',initial,'PUT')
  initSync.headers.set('X-Care-Time-Zone','UTC')
  assert.equal((await sync(initSync)).status,200)

  const feeding=toolResult(await client.callTool({name:'log_feeding',arguments:{method:'formula',amount_ml:120,duration_min:15,note:'잘 먹음'}}))
  const diaper=toolResult(await client.callTool({name:'log_diaper',arguments:{type:'both',color:'yellow',note:'보통'}}))
  const photoDiary=toolResult(await client.callTool({name:'log_diary',arguments:{category:'사진',text:'사진 첫줄\n둘째줄'}}))
  assert.equal(toolResult(await client.callTool({name:'list_care_logs',arguments:{kind:'diary'}})).logs.find((item:{id:string})=>item.id===photoDiary.id).type,'사진')

  const updatedFeeding=toolResult(await client.callTool({
    name:'update_feeding',arguments:{id:feeding.id,method:'breast_left',amount_ml:null,note:null},
  }))
  assert.deepEqual(updatedFeeding,{
    id:feeding.id,kind:'feeding',method:'breast_left',durationMin:15,time:feeding.time,source:'mcp',
  })
  const changedFeeding=toolResult(await client.callTool({
    name:'update_feeding',arguments:{id:feeding.id,amount_ml:110,time_iso:'2026-12-12T08:00:00.000Z',note:'메모'},
  }))
  assert.equal(changedFeeding.amountMl,110)
  assert.equal(changedFeeding.time,'2026-12-12T08:00:00.000Z')
  assert.equal(changedFeeding.note,'메모')
  assert.equal(changedFeeding.durationMin,15)

  const diaperNote=toolResult(await client.callTool({name:'update_diaper',arguments:{id:diaper.id,note:'수정 메모'}}))
  assert.equal(diaperNote.diaperType,'both')
  assert.equal(diaperNote.color,'yellow')
  assert.equal(diaperNote.note,'수정 메모')
  const diaperCleared=toolResult(await client.callTool({name:'update_diaper',arguments:{id:diaper.id,color:null}}))
  assert.equal(diaperCleared.color,undefined)
  const diaperGreen=toolResult(await client.callTool({name:'update_diaper',arguments:{id:diaper.id,color:'green'}}))
  assert.equal(diaperGreen.color,'green')
  const diaperPee=toolResult(await client.callTool({name:'update_diaper',arguments:{id:diaper.id,type:'pee',color:'brown'}}))
  assert.equal(diaperPee.diaperType,'pee')
  assert.equal(diaperPee.color,undefined)

  const updatedDiary=toolResult(await client.callTool({
    name:'update_diary',arguments:{id:'d-app-1',category:'사진',title:'  새 제목  ',text:'  새 본문  ',leap:0},
  }))
  assert.deepEqual(updatedDiary,{id:'d-app-1',updated:true,type:'사진',leap:0,title:'새 제목',text:'새 본문'})
  const afterDiarySync=await (await sync(new Request(origin+'/api/sync'))).json()
  assert.equal(afterDiarySync.data.diary['d-app-1'].value.photo,'data:image/jpeg;base64,AAAA')
  assert.equal(afterDiarySync.data.diary['d-app-1'].value.created,1700000000000)
  assert.equal(afterDiarySync.data.diary['d-app-1'].value.source,'app')
  assert.ok(afterDiarySync.data.diary['d-app-1'].at>1)

  const stateEntry=()=>[...blobs.entries()].find(([key])=>!key.includes('key:'))!
  const beforeErrors=stateEntry()[1]
  assert.deepEqual(toolError(await client.callTool({name:'update_feeding',arguments:{id:diaper.id,method:'formula'}})),{
    error:'수정할 수유 기록을 찾을 수 없어요.',id:diaper.id,
  })
  assert.deepEqual(toolError(await client.callTool({name:'update_diaper',arguments:{id:feeding.id,type:'pee'}})),{
    error:'수정할 기저귀 기록을 찾을 수 없어요.',id:feeding.id,
  })
  assert.deepEqual(toolError(await client.callTool({name:'update_diary',arguments:{id:feeding.id,text:'변경'}})),{
    error:'수정할 일기를 찾을 수 없어요.',id:feeding.id,
  })
  assert.deepEqual(toolError(await client.callTool({name:'delete_care_log',arguments:{id:'missing-care'}})),{
    error:'삭제할 돌봄 기록을 찾을 수 없어요.',id:'missing-care',
  })
  assert.deepEqual(toolError(await client.callTool({name:'delete_diary',arguments:{id:'missing-diary'}})),{
    error:'삭제할 일기를 찾을 수 없어요.',id:'missing-diary',
  })
  assert.equal((await client.callTool({name:'update_feeding',arguments:{id:'bad id!',method:'formula'}})).isError,true)
  assert.equal((await client.callTool({name:'update_diary',arguments:{id:'d-app-1',text:'   '}})).isError,true)
  assert.deepEqual(stateEntry()[1],beforeErrors)

  assert.deepEqual(toolResult(await client.callTool({name:'delete_care_log',arguments:{id:feeding.id}})),{
    id:feeding.id,deleted:true,kind:'feeding',
  })
  assert.deepEqual(toolResult(await client.callTool({name:'delete_care_log',arguments:{id:diaper.id}})),{
    id:diaper.id,deleted:true,kind:'diaper',
  })
  assert.deepEqual(toolResult(await client.callTool({name:'delete_diary',arguments:{id:'d-app-1'}})),{
    id:'d-app-1',deleted:true,
  })

  assert.deepEqual(toolResult(await client.callTool({name:'list_care_logs'})).logs.map((item:{id:string})=>item.id),[photoDiary.id])
  const afterDeleteSummary=toolResult(await client.callTool({name:'get_today_summary'}))
  assert.equal(afterDeleteSummary.feedings,0)
  assert.equal(afterDeleteSummary.totalMl,0)
  assert.equal(afterDeleteSummary.pee,0)
  assert.equal(afterDeleteSummary.poop,0)

  const afterDeleteSync=await (await sync(new Request(origin+'/api/sync'))).json()
  assert.equal(afterDeleteSync.data.care[feeding.id].value,null)
  assert.equal(afterDeleteSync.data.care[diaper.id].value,null)
  assert.equal(afterDeleteSync.data.diary['d-app-1'].value,null)

  const stale=emptyState()
  stale.profile=initial.profile
  stale.care![feeding.id]={at:1,value:{kind:'feeding',method:'formula',time:feeding.time}}
  stale.diary['d-app-1']=initial.diary['d-app-1']
  const staleSync=await sync(jsonRequest('/api/sync',stale,'PUT'))
  assert.equal(staleSync.status,200)
  const merged=await staleSync.json()
  assert.equal(merged.data.care[feeding.id].value,null)
  assert.equal(merged.data.diary['d-app-1'].value,null)

  const beforeDeletedErrors=stateEntry()[1]
  assert.equal(toolError(await client.callTool({name:'update_feeding',arguments:{id:feeding.id,method:'formula'}})).id,feeding.id)
  assert.equal(toolError(await client.callTool({name:'delete_care_log',arguments:{id:feeding.id}})).id,feeding.id)
  assert.equal(toolError(await client.callTool({name:'update_diary',arguments:{id:'d-app-1',text:'다시'}})).id,'d-app-1')
  assert.equal(toolError(await client.callTool({name:'delete_diary',arguments:{id:'d-app-1'}})).id,'d-app-1')
  assert.deepEqual(stateEntry()[1],beforeDeletedErrors)
})

test('OAuth discovery, registration and PKCE exchange reject invalid verifier and simultaneous replay',async t=>{
  const {blobs,env}=blobsFixture(t)
  const issued=await keyForTest()
  const discovery=metadata(new Request(origin+'/.well-known/oauth-protected-resource/mcp'))
  assert.equal((await discovery.json()).resource,origin+'/mcp')
  const as=metadata(new Request(origin+'/.well-known/oauth-authorization-server'))
  assert.deepEqual((await as.json()).code_challenge_methods_supported,['S256'])
  assert.equal((await register(jsonRequest('/oauth/register',{redirect_uris:['http://example.test/callback']}))).status,400)
  const callback='https://client.example.test/callback?existing=1'
  const registration=await register(jsonRequest('/oauth/register',{client_name:'Claude test',redirect_uris:[callback]}))
  assert.equal(registration.status,201)
  const {client_id}=await registration.json()
  const verifier='a'.repeat(43)
  const code_challenge=createHash('sha256').update(verifier).digest('base64url')
  const values={client_id,redirect_uri:callback,code_challenge,code_challenge_method:'S256',state:'csrf&state',response_type:'code',resource:origin+'/mcp'}
  const page=await authorize(new Request(origin+'/oauth/authorize?'+new URLSearchParams(values)))
  assert.equal(page.status,200)
  assert.match(page.headers.get('content-security-policy')??'',/form-action 'self' https:\/\/client\.example\.test/)
  assert.match(await page.text(),/연결 승인/)
  const authRequest=(redirect_uri:string)=>new Request(origin+'/oauth/authorize',{method:'POST',body:new URLSearchParams({...values,redirect_uri,key:issued.key})})
  assert.equal((await authorize(authRequest('https://wrong.example.test/'))).status,400)
  const authorization=await authorize(authRequest(callback))
  assert.equal(authorization.status,302)
  const target=new URL(authorization.headers.get('Location')!)
  assert.equal(target.searchParams.get('state'),values.state)
  assert.equal(target.searchParams.get('existing'),'1')
  const code=target.searchParams.get('code')!
  const exchange=(code_verifier:string,form=false)=>{
    const data={grant_type:'authorization_code',client_id,code,redirect_uri:callback,code_verifier,resource:origin+'/mcp'}
    return token(form?new Request(origin+'/oauth/token',{method:'POST',body:new URLSearchParams(data)}):jsonRequest('/oauth/token',data))
  }
  assert.equal((await exchange('b'.repeat(43))).status,400)
  const results=await Promise.all([exchange(verifier,true),exchange(verifier)])
  assert.deepEqual(results.map(result=>result.status).sort(),[200,400])
  const {access_token,scope,expires_in}=await results.find(result=>result.ok)!.json()
  assert.match(access_token,/^ago_/)
  assert.equal(scope,'care:read care:write')
  assert.equal(expires_in,2592000)
  assert.ok([...blobs.values()].every(blob=>!blob.value.includes(access_token)&&!blob.value.includes(issued.key)))
  assert.ok(![...blobs.keys()].some(key=>key.includes('oauth_code:')))
  assert.equal((await exchange(verifier)).status,400)
  const connect=()=>mcp(new Request(origin+'/mcp',{method:'POST',headers:{
    ...bearer(access_token),'Content-Type':'application/json',Accept:'application/json, text/event-stream',
  },body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'test',version:'1'}}})}))
  assert.equal((await connect()).status,200)
  const list=await keys(new Request(origin+'/api/mcp-keys'))
  const {connections}=await list.json()
  assert.deepEqual(connections.map((item:{kind:string})=>item.kind).sort(),['key','oauth'])
  assert.ok(!JSON.stringify(connections).includes(access_token))
  const oauth=connections.find((item:{kind:string})=>item.kind==='oauth')
  assert.ok(oauth.lastUsedAt)
  env.set('ALLOWED_EMAILS','other@example.test')
  assert.equal((await connect()).status,401)
  assert.equal((await keys(new Request(origin+'/api/mcp-keys'))).status,403)
  env.set('ALLOWED_EMAILS',email)
  assert.equal((await keys(new Request(origin+'/api/mcp-keys?id='+oauth.id,{method:'DELETE'}))).status,200)
  assert.equal((await connect()).status,401)
})

test('Google session approval validates CSRF and accepts registration with refresh_token requested',async t=>{
  const {setUser}=blobsFixture(t)
  const redirect_uri='https://client.example.test/callback'
  const registration=await register(jsonRequest('/oauth/register',{
    redirect_uris:[redirect_uri],grant_types:['authorization_code','refresh_token'],
  }))
  assert.equal(registration.status,201)
  const {client_id,grant_types,token_endpoint_auth_method}=await registration.json()
  assert.deepEqual(grant_types,['authorization_code'])
  assert.equal(token_endpoint_auth_method,'none')
  const verifier='v'.repeat(43)
  const values={client_id,redirect_uri,code_challenge:createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method:'S256',response_type:'code'}
  const path='/oauth/authorize'
  const next=path+'?'+new URLSearchParams(values)
  const get=()=>authorize(new Request(origin+next))

  setUser(null)
  const anonymous=await get()
  assert.equal(anonymous.status,200)
  assert.equal(anonymous.headers.get('Set-Cookie'),null)
  const anonymousHtml=await anonymous.text()
  assert.ok(anonymousHtml.includes('href="/?oauth_next='+encodeURIComponent(next)+'"'))
  assert.match(anonymousHtml,/<details>[\s\S]*name="mode" value="key"/)

  setUser(email.toUpperCase())
  const signedIn=await get()
  assert.equal(signedIn.status,200)
  const cookie=signedIn.headers.get('Set-Cookie')!
  assert.match(cookie,/^ag_oauth_csrf=[\w-]{43}; HttpOnly; SameSite=Lax; Path=\/oauth\/authorize; Max-Age=600; Secure$/)
  const csrf=cookie.split(';')[0].slice('ag_oauth_csrf='.length)
  const html=await signedIn.text()
  assert.ok(html.includes('value="'+csrf+'"'))
  assert.match(html,/name="mode" value="session"/)
  const post=(value:string,requestOrigin=origin)=>authorize(new Request(origin+path,{
    method:'POST',headers:{Cookie:cookie.split(';')[0],Origin:requestOrigin},
    body:new URLSearchParams({...values,mode:'session',csrf:value}),
  }))
  assert.equal((await post(csrf,'https://other.example.test')).status,403)
  const mismatch=(csrf[0]==='a'?'b':'a')+csrf.slice(1)
  assert.equal((await post(mismatch)).status,403)
  setUser(null)
  assert.equal((await post(csrf)).status,401)
  setUser('other@example.test')
  assert.equal((await post(csrf)).status,403)
  setUser(email.toUpperCase())
  const approved=await post(csrf)
  assert.equal(approved.status,302)
  assert.match(approved.headers.get('Set-Cookie')??'',/Max-Age=0/)
  const target=new URL(approved.headers.get('Location')!)
  assert.equal(target.searchParams.has('state'),false)
  const exchanged=await token(jsonRequest('/oauth/token',{
    grant_type:'authorization_code',client_id,code:target.searchParams.get('code'),redirect_uri,code_verifier:verifier,
  }))
  assert.equal(exchanged.status,200)
})

test('MCP diaper tools support urine_color, strip diaper photos from outputs/inputs and preserve stored photos on partial edits',async t=>{
  blobsFixture(t)
  const issued=await keyForTest()
  const {client}=await startMcpServer(t,issued.key)
  const diaperPhoto='data:image/jpeg;base64,/9j/SECRET'
  const initial=emptyState()
  initial.care={
    'diaper-with-photo':{
      at:1,
      value:{kind:'diaper',diaperType:'both',urineColor:'yellow',color:'brown',photo:diaperPhoto,time:'2026-12-13T10:00:00.000Z',note:'원래'},
    },
  }
  const initSync=jsonRequest('/api/sync',initial,'PUT')
  initSync.headers.set('X-Care-Time-Zone','UTC')
  assert.equal((await sync(initSync)).status,200)

  const listed=toolResult(await client.callTool({name:'list_care_logs',arguments:{kind:'diaper'}}))
  assert.equal(listed.logs.length,1)
  assert.equal('photo' in listed.logs[0],false)
  assert.equal(JSON.stringify(listed).includes('SECRET'),false)

  const logged=toolResult(await client.callTool({
    name:'log_diaper',
    arguments:{type:'pee',urine_color:'pink',photo:diaperPhoto},
  }))
  assert.equal(logged.urineColor,'pink')
  assert.equal('photo' in logged,false)

  const updated=toolResult(await client.callTool({
    name:'update_diaper',
    arguments:{id:'diaper-with-photo',type:'pee',note:'소변만 수정',photo:'data:image/jpeg;base64,OVERRIDE'},
  }))
  assert.equal(updated.diaperType,'pee')
  assert.equal(updated.urineColor,'yellow')
  assert.equal(updated.color,undefined)
  assert.equal('photo' in updated,false)
  assert.equal(JSON.stringify(updated).includes('SECRET'),false)

  const synced=await (await sync(new Request(origin+'/api/sync'))).json()
  assert.equal(synced.data.care['diaper-with-photo'].value.photo,diaperPhoto)
  assert.equal(synced.data.care[logged.id].value.photo,undefined)
})

test('Shortcuts API validates method, credentials, JSON, action fields and revoked access',async t=>{
  const {blobs}=blobsFixture(t)
  const {default:quick}=await import('../netlify/functions/quick.mts')
  const {key,connection}=await keyForTest()
  const request=(body:unknown, token=key)=> {
    const req=jsonRequest('/api/quick',body)
    req.headers.set('Authorization','Bearer '+token)
    return quick(req)
  }
  assert.equal((await quick(new Request(origin+'/api/quick'))).status,405)
  assert.equal((await quick(jsonRequest('/api/quick',{kind:'summary'}))).status,401)
  assert.equal((await request({kind:'summary'},'agk_'+'B'.repeat(43))).status,401)
  assert.equal((await request({kind:'summary'},'ago_'+'B'.repeat(43))).status,401)
  const invalidJson=new Request(origin+'/api/quick',{method:'POST',headers:bearer(key),body:'{'})
  assert.equal((await quick(invalidJson)).status,400)
  for (const body of [
    {kind:'unknown'},{kind:'feeding',amountMl:-1},{kind:'feeding',method:'bad'},
    {kind:'diaper',diaperType:'bad'},{kind:'diaper',diaperType:'pee',photo:'ignored'},
    {kind:'pump',amountMl:2001},{kind:'pump',time:'2026-02-30T00:00:00Z'},
    {kind:'sleep',action:'bad'},{kind:'sleep',action:'start',durationMin:0},
    {kind:'sleep',action:'start',sleepKind:'bad'},{kind:'summary',note:'unexpected'},
  ]) assert.equal((await request(body)).status,400,JSON.stringify(body))
  assert.equal((await request({kind:'pump',note:'x'.repeat(17000)})).status,413)
  const revoke=await keys(new Request(origin+'/api/mcp-keys?id='+connection.id,{method:'DELETE'}))
  assert.equal(revoke.status,200)
  assert.equal((await request({kind:'summary'})).status,401)
  assert.ok(![...blobs.keys()].some(key=>key.includes('baby-leaps-sync')))
})

test('Shortcuts API stores records with existing sync, handles concurrent sleep starts and speaks a summary',async t=>{
  blobsFixture(t)
  const {quickHandler}=await import('../netlify/functions/quick.mts')
  const {resolveConnectionKey}=await import('../netlify/lib/mcp-auth.mts')
  const {readState,updateState}=await import('../netlify/lib/store.mts')
  const {key}=await keyForTest()
  let now=new Date('2026-12-20T10:00:00Z')
  const quick=quickHandler({resolve:resolveConnectionKey,read:readState,update:updateState,now:()=>now})
  const post=async (body:unknown)=>{
    const req=jsonRequest('/api/quick',body)
    req.headers.set('Authorization','Bearer '+key)
    return quick(req)
  }
  const summary=await post({kind:'summary'})
  assert.match(summary.headers.get('cache-control')??'',/no-store/)
  assert.match((await summary.json()).speech,/아직 수유 기록이 없어요/)
  assert.equal((await readState(email)),null)
  assert.equal((await post({kind:'sleep',action:'stop'})).status,409)
  const legacy=emptyState()
  legacy.profile={at:1,value:{name:'아기',due:'2026-12-20',birth:'',photo:'',timeZone:'Asia/Seoul'}}
  legacy.checks={example:{at:2,value:true}}
  assert.equal((await sync(jsonRequest('/api/sync',legacy,'PUT'))).status,200)
  const feeding=await (await post({kind:'feeding',amountMl:60, note:'메모',time:'2026-12-20T09:00:00Z'})).json()
  const diaper=await (await post({kind:'diaper',diaperType:'both'})).json()
  const pump=await (await post({kind:'pump',amountMl:0})).json()
  const starts=await Promise.all([
    post({kind:'sleep',action:'start',sleepKind:'night'}),post({kind:'sleep',action:'start',sleepKind:'night'}),
  ]).then(responses=>Promise.all(responses.map(response=>response.json())))
  assert.deepEqual(starts.map(result=>result.status).sort(),['running','started'])
  assert.equal(starts[0].id,starts[1].id)
  assert.equal((await post({kind:'sleep',action:'stop'})).status,409)
  now=new Date('2026-12-20T10:30:00Z')
  assert.equal((await post({kind:'sleep',action:'start',durationMin:10})).status,409)
  assert.equal((await post({kind:'sleep',action:'stop',durationMin:10})).status,400)
  const stop=await (await post({kind:'sleep',action:'toggle',note:'깸'})).json()
  assert.equal(stop.id,starts[0].id)
  assert.equal(stop.status,'stopped')
  const manual=await (await post({kind:'sleep',action:'start',durationMin:15,sleepKind:'nap'})).json()
  assert.equal(manual.status,'recorded')
  const data=(await readState(email))!.data
  assert.equal(data.profile.value?.name,'아기')
  assert.equal(data.checks.example.value,true)
  assert.equal(data.care?.[feeding.id].value?.source,'shortcut')
  assert.equal(data.care?.[diaper.id].value?.source,'shortcut')
  assert.equal(data.pumps?.[pump.id].value?.amountMl,0)
  assert.deepEqual(data.sleeps?.[stop.id].value,{
    start:'2026-12-20T10:00:00.000Z',end:'2026-12-20T10:30:00.000Z',kind:'night',note:'깸',source:'shortcut',
  })
  assert.equal(data.sleeps?.[manual.id].value?.start,'2026-12-20T10:15:00.000Z')
  const speech=(await (await post({kind:'summary'})).json()).speech
  assert.match(speech,/60밀리리터/)
  assert.match(speech,/1시간 30분 전/)
  assert.match(speech,/소변 1회, 대변 1회/)
  assert.match(speech,/수면은 0시간 30분/)
})

test('MCP log_temperature, log_sleep and get_today_summary expose sleep and fever alert',async t=>{
  blobsFixture(t)
  const issued=await keyForTest()
  const {client}=await startMcpServer(t,issued.key)
  const quiet=toolResult(await client.callTool({name:'get_today_summary'}))
  assert.equal(quiet.feverAlert,null)
  assert.equal(quiet.sleep.totalMin,0)
  assert.equal(quiet.sleep.running,null)
  toolError(await client.callTool({name:'log_temperature',arguments:{}}))
  assert.equal((await client.callTool({name:'log_temperature',arguments:{tempC:60}})).isError,true)
  const first=toolResult(await client.callTool({name:'log_temperature',arguments:{tempC:37.6,method:'armpit',time:new Date(Date.now()-3600000).toISOString()}}))
  assert.equal(first.source,'mcp')
  const logged=toolResult(await client.callTool({name:'log_temperature',arguments:{tempC:38.1,medicine:'타이레놀',dose:'2.5ml',note:'밤새 열'}}))
  assert.equal(logged.medicine,'타이레놀')
  const medOnly=toolResult(await client.callTool({name:'log_temperature',arguments:{medicine:'이부프로펜'}}))
  assert.equal(medOnly.tempC,undefined)
  const started=toolResult(await client.callTool({name:'log_sleep',arguments:{action:'start',sleepKind:'night'}}))
  assert.equal(started.status,'started')
  const running=toolResult(await client.callTool({name:'get_today_summary'}))
  assert.equal(running.sleep.running.id,started.id)
  assert.equal(running.feverAlert.latest.tempC,38.1)
  assert.equal(running.feverAlert.latest.status,'fever')
  assert.equal(running.feverAlert.latest.statusLabel,'발열')
  assert.equal(running.feverAlert.deltaC,0.5)
  assert.equal(running.feverAlert.lastMedicine.medicine,'이부프로펜')
  assert.equal(running.feverAlert.entriesLast24h,3)
  assert.equal(JSON.stringify(running).includes('밤새 열'),false)
  assert.match(toolError(await client.callTool({name:'log_sleep',arguments:{action:'log',start:new Date(Date.now()+3600000).toISOString()}})).error,/확인/)
  assert.equal(toolResult(await client.callTool({name:'log_sleep',arguments:{action:'stop'}})).status,'stopped')
  toolError(await client.callTool({name:'log_sleep',arguments:{action:'stop'}}))
  const nap=toolResult(await client.callTool({name:'log_sleep',arguments:{action:'log',sleepKind:'nap',durationMin:30,note:'낮잠'}}))
  assert.equal(nap.status,'recorded')
  const bounded=toolResult(await client.callTool({name:'log_sleep',arguments:{action:'log',start:new Date(Date.now()-7200000).toISOString(),end:new Date(Date.now()-3600000).toISOString()}}))
  assert.equal(bounded.status,'recorded')
  const synced=(await (await sync(new Request(origin+'/api/sync'))).json()).data
  assert.equal(Object.values(synced.temps).length,3)
  assert.equal(Object.values(synced.sleeps as Record<string,{value:{source:string}}>).every(x=>x.value.source==='mcp'),true)
})

test('Shortcuts API logs temperature/medicine and speaks fever status in the summary',async t=>{
  blobsFixture(t)
  const {quickHandler}=await import('../netlify/functions/quick.mts')
  const {resolveConnectionKey}=await import('../netlify/lib/mcp-auth.mts')
  const {readState,updateState}=await import('../netlify/lib/store.mts')
  const {key}=await keyForTest()
  let now=new Date('2026-12-20T10:00:00Z')
  const quick=quickHandler({resolve:resolveConnectionKey,read:readState,update:updateState,now:()=>now})
  const post=async (body:unknown)=>{
    const req=jsonRequest('/api/quick',body)
    req.headers.set('Authorization','Bearer '+key)
    return quick(req)
  }
  assert.doesNotMatch((await (await post({kind:'summary'})).json()).speech,/체온/)
  for (const body of [{kind:'temp'},{kind:'temp',tempC:50},{kind:'temp',tempC:37,method:'toe'},{kind:'temp',tempC:37,photo:'x'},{kind:'temp',note:'only'}])
    assert.equal((await post(body)).status,400,JSON.stringify(body))
  const logged=await (await post({kind:'temp',tempC:38.1,method:'forehead',medicine:'타이레놀',dose:'2.5ml'})).json()
  assert.equal(logged.ok,true)
  const data=(await readState(email))!.data
  assert.deepEqual(data.temps?.[logged.id].value,{tempC:38.1,method:'forehead',medicine:'타이레놀',dose:'2.5ml',time:'2026-12-20T10:00:00.000Z',source:'shortcut'})
  now=new Date('2026-12-20T11:30:00Z')
  const speech=(await (await post({kind:'summary'})).json()).speech
  assert.match(speech,/38.1도 발열/)
  assert.match(speech,/1시간 30분 전/)
  assert.match(speech,/타이레놀 2.5ml/)
  now=new Date('2026-12-21T12:00:00Z')
  assert.doesNotMatch((await (await post({kind:'summary'})).json()).speech,/체온/)
})

test('MCP saves valid feeding ends, returns them in summaries, and rejects invalid edits',async t=>{
  blobsFixture(t)
  const issued=await keyForTest()
  const {client}=await startMcpServer(t,issued.key)
  const time_iso=new Date(Date.now()-30*60_000).toISOString()
  const end_time_iso=new Date(Date.parse(time_iso)+12*60_000).toISOString()
  const invalid=await client.callTool({name:'log_feeding',arguments:{method:'breast_left',time_iso,end_time_iso:time_iso}})
  assert.equal(invalid.isError,true)
  const saved=toolResult(await client.callTool({name:'log_feeding',arguments:{method:'breast_left',time_iso,end_time_iso}}))
  assert.equal(saved.endTime,end_time_iso)
  assert.equal(saved.durationMin,12)
  const updated=await client.callTool({name:'update_feeding',arguments:{id:saved.id,end_time_iso:time_iso}})
  assert.equal(updated.isError,true)
  const summary=toolResult(await client.callTool({name:'get_today_summary'}))
  assert.deepEqual(summary.lastFeeding,{time:time_iso,method:'breast_left',endTime:end_time_iso,durationMin:12})
  toolResult(await client.callTool({name:'update_feeding',arguments:{id:saved.id,end_time_iso:null,duration_min:null}}))
  const cleared=toolResult(await client.callTool({name:'get_today_summary'}))
  assert.deepEqual(cleared.lastFeeding,{time:time_iso,method:'breast_left'})
})

test('MCP validates, lists, edits and tombstones pumping, sleep and temperature records',async t=>{
  blobsFixture(t)
  const {client}=await startMcpServer(t,(await keyForTest()).key)
  const call=(name:string,args:Record<string,unknown>={})=>client.callTool({name,arguments:args})
  const start='2024-01-02T01:00:00Z', end='2024-01-02T02:00:00Z'
  const pump=toolResult(await call('log_pumping',{amount_ml:0,side:'left',time_iso:start,note:'  메모  '}))
  assert.deepEqual({...pump,id:undefined},{id:undefined,kind:'pumping',time:start,amountMl:0,side:'left',note:'메모'})
  const sleep=toolResult(await call('log_sleep',{action:'log',start,end}))
  const temp=toolResult(await call('log_temperature',{tempC:30,time:start}))
  const tempEdit=toolResult(await call('update_temperature',{id:temp.id,tempC:45,method:'ear'}))
  assert.equal(tempEdit.tempC,45)
  assert.equal(tempEdit.method,'ear')
  assert.equal((await call('update_temperature',{id:temp.id,tempC:null})).isError,true)
  assert.equal((await call('update_temperature',{id:temp.id,tempC:45.1})).isError,true)
  const medication=toolResult(await call('update_temperature',{id:temp.id,tempC:null,medicine:'샘플',dose:'1 mL'}))
  assert.equal(medication.tempC,undefined)
  assert.equal(medication.medicine,'샘플')

  const pumpEdit=toolResult(await call('update_pumping',{id:pump.id,amount_ml:2000,side:'both',note:null}))
  assert.equal(pumpEdit.amountMl,2000)
  assert.equal(pumpEdit.side,'both')
  assert.equal(pumpEdit.note,undefined)
  for (const input of [{amount_ml:-1},{amount_ml:2001},{side:'invalid'},{time_iso:'invalid'},
    {time_iso:'2099-01-01T01:00:00Z'},{note:'a'.repeat(2001)}]) {
    assert.equal((await call('log_pumping',input)).isError,true)
  }
  assert.equal((await call('update_pumping',{id:sleep.id,amount_ml:50})).isError,true)
  assert.equal((await call('update_sleep',{id:sleep.id,start:end})).isError,true)
  assert.equal(toolResult(await call('update_sleep',{id:sleep.id,sleepKind:'night',note:'수정'})).sleepKind,'night')

  const all=toolResult(await call('list_care_logs',{date:'2024-01-02'})).logs
  assert.deepEqual(all,[])
  for (const [kind,id] of [['pumping',pump.id],['sleep',sleep.id],['temperature',temp.id]]) {
    const {logs}=toolResult(await call('list_care_logs',{kind,date:'2024-01-02',limit:1}))
    assert.equal(logs.length,1)
    assert.equal(logs[0].id,id)
    assert.equal(logs[0].time,start)
    assert.deepEqual(toolResult(await call('list_care_logs',{kind,date:'2024-01-01'})).logs,[])
    assert.equal((await call('delete_care_log',{id,kind:'feeding'})).isError,true)
    assert.deepEqual(toolResult(await call('delete_care_log',{id})),{id,kind,deleted:true})
    assert.equal((await call('delete_care_log',{id})).isError,true)
  }
  assert.deepEqual(toolResult(await call('list_care_logs')).logs,[])
})

test('MCP requires a kind to delete when record IDs collide across collections',async t=>{
  const {blobs}=blobsFixture(t)
  const {client}=await startMcpServer(t,(await keyForTest()).key)
  const id='shared-record',time='2024-01-02T01:00:00Z'
  const state={...emptyState(),care:{[id]:{at:1,value:{kind:'diaper',diaperType:'pee',time}}},
    pumps:{[id]:{at:1,value:{time,amountMl:0}}}}
  assert.equal((await sync(jsonRequest('/api/sync',state,'PUT'))).status,200)
  const call=(args:Record<string,string>)=>client.callTool({name:'delete_care_log',arguments:args})
  assert.equal((await call({id})).isError,true)
  assert.equal(toolResult(await call({id,kind:'pumping'})).kind,'pumping')
  const stored=[...blobs.values()].map(blob=>JSON.parse(blob.value)).find(value=>value.data?.care?.[id])
  assert.equal(stored.data.pumps[id].value,null)
  assert.equal(stored.data.care[id].value.kind,'diaper')
})
