import type { Config } from '@netlify/functions'
import { scopes } from '../lib/mcp-auth.mts'
import { oauthJson,preflight } from '../lib/oauth.mts'
export const config:Config={
  path:['/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/mcp','/.well-known/oauth-authorization-server'],
  method:['GET','OPTIONS'],
}
export default (request:Request)=>{
  if (request.method==='OPTIONS') return preflight()
  const {origin,pathname}=new URL(request.url)
  const scopes_supported=scopes.split(' ')
  return oauthJson(pathname.endsWith('oauth-authorization-server')?{
    issuer:origin,authorization_endpoint:origin+'/oauth/authorize',token_endpoint:origin+'/oauth/token',
    registration_endpoint:origin+'/oauth/register',response_types_supported:['code'],
    grant_types_supported:['authorization_code'],code_challenge_methods_supported:['S256'],
    token_endpoint_auth_methods_supported:['none'],scopes_supported,
  }:{resource:origin+'/mcp',authorization_servers:[origin],bearer_methods_supported:['header'],scopes_supported})
}
