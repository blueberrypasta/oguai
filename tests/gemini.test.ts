import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contents,isPrompt } from '../src/lib/gemini'
import handleGemini from '../netlify/functions/gemini.mts'

test('Gemini falls back from Hydrogen 429 through Flash 404 and returns a Korean reply',async t=>{
  const oldKey=process.env.GEMINI_API_KEY
  const oldBase=process.env.GOOGLE_GEMINI_BASE_URL
  const oldNetlify=Reflect.get(globalThis,'Netlify')
  const oldIdentity=Reflect.get(globalThis,'netlifyIdentityContext')
  process.env.GEMINI_API_KEY='test-key'
  process.env.GOOGLE_GEMINI_BASE_URL='https://gemini.example.test'
  Object.assign(globalThis,{
    Netlify:{env:{get:(key:string)=>({GEMINI_API_KEY:'test-key',ALLOWED_EMAILS:'parent@example.test'} as Record<string,string>)[key]}},
    netlifyIdentityContext:{user:{email:'parent@example.test',sub:'test',app_metadata:{provider:'google'}}},
  })
  t.after(()=>{
    if(oldKey===undefined)delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY=oldKey
    if(oldBase===undefined)delete process.env.GOOGLE_GEMINI_BASE_URL
    else process.env.GOOGLE_GEMINI_BASE_URL=oldBase
    Object.assign(globalThis,{Netlify:oldNetlify,netlifyIdentityContext:oldIdentity})
  })
  const calls:string[]=[]
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=input instanceof Request?input.url:String(input)
    calls.push(url)
    assert.equal(new URL(url).hostname,'gemini.example.test')
    if(init?.body) {
      const upstream=JSON.parse(String(init.body))
      assert.match(upstream.systemInstruction.parts[0].text,/안내/)
      assert.equal(upstream.generationConfig.maxOutputTokens,2048)
      if (calls.length <= 2) assert.equal(upstream.generationConfig.thinkingConfig.thinkingLevel,'LOW')
      assert.equal(upstream.contents.at(-1).parts[1].inlineData.mimeType,'image/jpeg')
    }
    if(calls.length===1)return Response.json({error:{code:429,message:'Rate limit',status:'RESOURCE_EXHAUSTED'}},{status:429})
    if(calls.length===2)return Response.json({error:{code:404,message:'Model unavailable',status:'NOT_FOUND'}},{status:404})
    return Response.json({candidates:[{content:{role:'model',parts:[{text:'편안한 목소리로 이야기를 건네 보세요.'}]}}]})
  })
  const response=await handleGemini(new Request('https://app.example.test/api/gemini',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'오늘의 놀이',history:[],babyContext:'비어 있음',image:'data:image/jpeg;base64,/9j/2Q=='}),
  }))
  assert.equal(response.status,200)
  assert.equal(calls.length,3)
  assert.match(calls[0],/gemini-4-hydrogen:generateContent/)
  assert.match(calls[1],/gemini-3\.8-flash:generateContent/)
  assert.match(calls[2],/gemini-flash-latest:generateContent/)
  assert.deepEqual(await response.json(),{reply:'편안한 목소리로 이야기를 건네 보세요.',model:'gemini-flash-latest'})
})


test('photo-only turns require a bounded JPEG URL and send inline data after text',()=>{
  const input={message:'',history:[],babyContext:'기록',image:'data:image/jpeg;base64,/9j/2Q=='}
  assert.equal(isPrompt(input),true)
  assert.deepEqual(contents(input).at(-1)?.parts[1],{inlineData:{mimeType:'image/jpeg',data:'/9j/2Q=='}})
  assert.equal(isPrompt({...input,image:undefined}),false)
  for (const image of ['data:image/png;base64,AAAA','data:image/jpeg;base64,!', 'data:image/jpeg;base64,'+'A'.repeat(420000)]) {
    assert.equal(isPrompt({...input, message:'사진 분석', image}),false)
  }
})
