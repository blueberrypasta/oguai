import { createHash } from 'node:crypto'
import type { Config } from '@netlify/functions'
import { z } from 'zod'
import { consumeCode,equal,issueCredential,readClient,scopes,tokenLifetime } from '../lib/mcp-auth.mts'
import { fields,oauthJson,preflight,redirectUri } from '../lib/oauth.mts'
import { allowedEmail } from '../shared.mts'
export const config:Config={path:'/oauth/token',method:['POST','OPTIONS'],rateLimit:{windowSize:60,windowLimit:60,aggregateBy:['ip','domain']}}
const schema=z.object({
  grant_type:z.literal('authorization_code'),client_id:z.uuid(),code:z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  redirect_uri:redirectUri,code_verifier:z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
  resource:z.string().max(2048).optional(),
})
export default async (request:Request)=>{
  if (request.method==='OPTIONS') return preflight()
  const result=schema.safeParse(await fields(request).catch(()=>null))
  if (!result.success) return oauthJson({error:'invalid_request'},400)
  const input=result.data
  const resource=new URL('/mcp',request.url).href
  if (input.resource&&input.resource!==resource) return oauthJson({error:'invalid_target'},400)
  try {
    const client=await readClient(input.client_id)
    if (!client) return oauthJson({error:'invalid_client'},400)
    const challenge=createHash('sha256').update(input.code_verifier).digest('base64url')
    const code=await consumeCode(input.code,value=>value.clientId===input.client_id&&value.redirectUri===input.redirect_uri&&
      value.resource===resource&&equal(challenge,value.codeChallenge)&&allowedEmail(value.email))
    if (!code) return oauthJson({error:'invalid_grant'},400)
    const token=await issueCredential(code.email,client.clientName,{clientId:client.clientId,resource})
    return oauthJson({access_token:token.secret,token_type:'Bearer',expires_in:tokenLifetime,scope:scopes})
  } catch { return oauthJson({error:'server_error'},503) }
}
