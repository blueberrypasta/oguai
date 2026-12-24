import type { Config } from '@netlify/functions'
import { z } from 'zod'
import { issueCredential,listCredentials,revokeCredential } from '../lib/mcp-auth.mts'
import { account,json } from '../shared.mts'
export const config:Config={path:'/api/mcp-keys',method:['GET','POST','DELETE'],rateLimit:{windowSize:60,windowLimit:60,aggregateBy:['ip','domain']}}
export default async (request:Request)=>{
  try {
    const email=await account()
    if (typeof email!=='string') return email
    const {origin,searchParams}=new URL(request.url)
    if (request.method==='GET') return json({connections:await listCredentials(email)})
    if (request.headers.get('Origin')&&request.headers.get('Origin')!==origin) return json({error:'요청 출처를 확인해 주세요.'},403)
    if (request.method==='POST') {
      const raw=await request.text()
      if (raw.length>2048) return json({error:'이름을 확인해 주세요.'},400)
      let input:unknown
      try { input=raw?JSON.parse(raw):{} } catch { return json({error:'JSON을 확인해 주세요.'},400) }
      const result=z.object({label:z.string().trim().max(100).optional()}).safeParse(input)
      if (!result.success) return json({error:'이름을 확인해 주세요.'},400)
      const {secret,connection}=await issueCredential(email,result.data.label||'Gemini MCP')
      return json({key:secret,connection},201)
    }
    if (request.method!=='DELETE') return json({error:'지원하지 않는 요청이에요.'},405)
    const id=searchParams.get('id')
    if (!z.uuid().safeParse(id).success||!await revokeCredential(email,id!)) return json({error:'연결을 찾을 수 없어요.'},404)
    return json({revoked:true})
  } catch { return json({error:'연결 관리 서버에 접속할 수 없어요.'},503) }
}
