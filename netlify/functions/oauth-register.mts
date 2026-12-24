import type { Config } from '@netlify/functions'
import { z } from 'zod'
import { registerClient } from '../lib/mcp-auth.mts'
import { fields,oauthJson,preflight,redirectUri } from '../lib/oauth.mts'
export const config:Config={path:'/oauth/register',method:['POST','OPTIONS'],rateLimit:{windowSize:60,windowLimit:30,aggregateBy:['ip','domain']}}
const schema=z.object({
  redirect_uris:z.array(redirectUri).min(1).max(10),
  client_name:z.string().trim().min(1).max(100).default('MCP'),
  token_endpoint_auth_method:z.literal('none').optional(),
  grant_types:z.array(z.string()).refine(grants=>grants.includes('authorization_code')).optional(),
  response_types:z.array(z.literal('code')).optional(),
})
export default async (request:Request)=>{
  if (request.method==='OPTIONS') return preflight()
  const result=schema.safeParse(await fields(request).catch(()=>null))
  if (!result.success) return oauthJson({error:'invalid_client_metadata'},400)
  try {
    const client=await registerClient(result.data.client_name,[...new Set(result.data.redirect_uris)])
    return oauthJson({
      client_id:client.clientId,client_name:client.clientName,redirect_uris:client.redirectUris,
      client_id_issued_at:Math.floor(Date.parse(client.createdAt)/1000),token_endpoint_auth_method:'none',
      grant_types:['authorization_code'],response_types:['code'],
    },201)
  } catch { return oauthJson({error:'server_error'},503) }
}
