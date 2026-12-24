import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import handleSync from '../netlify/functions/sync.mts'
import { emptyState } from '../src/lib/merge'

test('concurrent PUTs retry conditional Blob writes without dropping either record',async t=>{
  const email='parent@example.test'
  const env = new Map([['ALLOWED_EMAILS', ' PARENT@EXAMPLE.TEST ']])
  const globals={
    Netlify:{env:{get:(key:string)=>env.get(key)}},
    netlifyIdentityContext:{user:{email,sub:'test',app_metadata:{provider:'google'}}},
    netlifyBlobsContext:Buffer.from(JSON.stringify({siteID:'site',token:'test-token',edgeURL:'https://blobs.example.test',uncachedEdgeURL:'https://blobs.example.test'})).toString('base64')
  }
  const original=Object.fromEntries(Object.keys(globals).map(key=>[key,Reflect.get(globalThis,key)]))
  Object.assign(globalThis,globals)
  t.after(()=>Object.assign(globalThis,original))
  let saved:string|undefined
  let version=0
  let conflicts=0
  let initialReads=0
  let release:()=>void=()=>{}
  const bothReading=new Promise<void>(resolve=>{release=resolve})
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=decodeURIComponent(String(input))
    assert.ok(url.includes('user:'+createHash('sha256').update(email).digest('hex')))
    const headers=new Headers(init?.headers)
    const etag=`"${version}"`
    if(init?.method?.toUpperCase()==='GET') {
      const response=saved?new Response(saved,{headers:{etag}}):new Response(null,{status:404})
      if(!version&&++initialReads<=2) {if(initialReads===2)release();await bothReading}
      return response
    }
    assert.equal(init?.method?.toUpperCase(),'PUT')
    if(saved?headers.get('if-match')!==etag:headers.get('if-none-match')!=='*') {
      conflicts++
      return new Response(null,{status:412})
    }
    saved=String(init?.body)
    return new Response(null,{status:200,headers:{etag:`"${++version}"`}})
  })
  const request=(id:string)=>{
    const data=emptyState()
    data.checks[id]={at:1,value:true}
    return new Request('https://app.example.test/api/sync',{method:'PUT',body:JSON.stringify(data)})
  }
  const result=await Promise.all([handleSync(request('first')),handleSync(request('second'))])
  assert.deepEqual(result.map(r=>r.status),[200,200])
  assert.equal(conflicts,1)
  const final=await handleSync(new Request('https://app.example.test/api/sync'))
  assert.deepEqual(Object.keys((await final.json()).data.checks),['first','second'])
  env.set('ALLOWED_EMAILS','other@example.test')
  assert.equal((await handleSync(request('blocked'))).status,403)

  env.set('ALLOWED_EMAILS',email)
  const oversized=emptyState()
  const bigPhoto='data:image/jpeg;base64,'+'A'.repeat(400_000)
  for (let i=0;i<14;i++) {
    oversized.care!['d-'+i]={at:1,value:{kind:'diaper',diaperType:'pee',photo:bigPhoto,time:'2026-12-13T07:00:00Z'}}
  }
  const tooBigRes=await handleSync(new Request('https://app.example.test/api/sync',{method:'PUT',body:JSON.stringify(oversized)}))
  assert.equal(tooBigRes.status,413)
  assert.equal((await tooBigRes.json()).error,'동기화 용량을 초과했어요.')

  const badPhotoState=emptyState()
  badPhotoState.care!.bad={at:1,value:{kind:'diaper',diaperType:'pee',photo:'data:image/png;base64,AAAA' as unknown as string,time:'2026-12-13T07:00:00Z'}}
  const badPhotoRes=await handleSync(new Request('https://app.example.test/api/sync',{method:'PUT',body:JSON.stringify(badPhotoState)}))
  assert.equal(badPhotoRes.status,400)
})
