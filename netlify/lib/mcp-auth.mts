import { createHash,randomBytes,randomUUID,timingSafeEqual } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import { allowedEmail } from '../shared.mts'
import { sha256,userHash } from './store.mts'

const store=()=>getStore({name:'baby-leaps-mcp-auth',consistency:'strong'})
export const opaque=(prefix:string)=>prefix+randomBytes(32).toString('base64url')
export const keyPattern=/^agk_[A-Za-z0-9_-]{43}$/
const tokenPattern=/^ago_[A-Za-z0-9_-]{43}$/
export const tokenLifetime=2592000
export const scopes='care:read care:write'
type Credential={
  id:string;email:string;label:string;prefix:string;createdAt:string;lastUsedAt?:string;
  revokedAt?:string;expiresAt?:number;clientId?:string;resource?:string
}
type Index=Record<string,string>
export type OAuthClient={clientId:string;clientName:string;redirectUris:string[];createdAt:string}
export type OAuthCode={email:string;clientId:string;redirectUri:string;codeChallenge:string;expiresAt:number;resource:string}
const active=(credential:Credential|null):credential is Credential=>Boolean(credential&&!credential.revokedAt&&
  (credential.expiresAt===undefined||credential.expiresAt>Date.now()))
export const equal=(first:string,second:string)=>timingSafeEqual(
  createHash('sha256').update(first).digest(),createHash('sha256').update(second).digest(),
)
const indexKey=(email:string)=>'userkeys:'+userHash(email)
const credentialKey=(secret:string)=>(secret.startsWith('agk_')?'key:':'oauth_token:')+sha256(secret)
const descriptor=(value:Credential)=>({
  id:value.id,label:value.label,prefix:value.prefix,kind:value.clientId?'oauth':'key',
  createdAt:value.createdAt,lastUsedAt:value.lastUsedAt??null,
})

export async function issueCredential(email:string,label:string,oauth?:{clientId:string;resource:string}) {
  const blobs=store()
  const secret=opaque(oauth?'ago_':'agk_')
  const key=credentialKey(secret)
  const value:Credential={
    id:randomUUID(),email,label,prefix:secret.slice(0,12),createdAt:new Date().toISOString(),
    ...(oauth?{...oauth,expiresAt:Date.now()+tokenLifetime*1000}:{}),
  }
  // Publish the index first so a credential cannot become usable without a revocation entry.
  const index=indexKey(email)
  for (let attempt=0;attempt<8;attempt++) {
    const previous=await blobs.getWithMetadata(index,{type:'json'})
    if (previous&&!previous.etag) break
    const entries:Index=previous?.data??{}
    const result=await blobs.setJSON(index,{...entries,[value.id]:key},previous?{onlyIfMatch:previous.etag}:{onlyIfNew:true})
    if (!result.modified) continue
    if (!(await blobs.setJSON(key,value,{onlyIfNew:true})).modified) break
    return {secret,connection:descriptor(value)}
  }
  throw new Error('Credential write failed')
}

export async function listCredentials(email:string) {
  const blobs=store()
  const index:Index|null=await blobs.get(indexKey(email),{type:'json'})
  const credentials=await Promise.all(Object.values(index??{}).map(key=>blobs.get(key,{type:'json'}) as Promise<Credential|null>))
  return credentials.filter(active).filter(value=>value.email===email).map(descriptor)
    .sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
}

export async function revokeCredential(email:string,id:string) {
  const blobs=store()
  const index:Index|null=await blobs.get(indexKey(email),{type:'json'})
  if (!index||!Object.hasOwn(index,id)) return false
  const key=index[id]
  for (let attempt=0;attempt<8;attempt++) {
    const previous=await blobs.getWithMetadata(key,{type:'json'})
    const value:Credential|undefined=previous?.data
    if (!value||value.email!==email) return false
    if (value.revokedAt) return true
    if (!previous?.etag) break
    if ((await blobs.setJSON(key,{...value,revokedAt:new Date().toISOString()},{onlyIfMatch:previous.etag})).modified) return true
  }
  throw new Error('Credential revocation failed')
}

async function lookup(secret:string,resource?:string) {
  const blobs=store()
  const key=credentialKey(secret)
  const previous=await blobs.getWithMetadata(key,{type:'json'})
  const value:Credential|null=previous?.data??null
  if (!active(value)||!allowedEmail(value.email)||(value.resource&&value.resource!==resource)) return null
  if (previous?.etag) {
    // A timestamp update must never overwrite a concurrent revocation.
    const touch=await blobs.setJSON(key,{...value,lastUsedAt:new Date().toISOString()},{onlyIfMatch:previous.etag})
    if (!touch.modified) {
      const current:Credential|null=await blobs.get(key,{type:'json'})
      if (!active(current)) return null
    }
  }
  return value.email
}
export const resolveConnectionKey=(key:string)=>keyPattern.test(key)?lookup(key):null
export async function resolveMcpBearer(request:Request) {
  const secret=/^Bearer ([^\s,]+)$/i.exec(request.headers.get('Authorization')??'')?.[1]
  if (!secret||secret.length>1024) return null
  if (keyPattern.test(secret)||tokenPattern.test(secret)) {
    return lookup(secret,new URL('/mcp',request.url).href)
  }
  const fallback=Netlify.env.get('MCP_BEARER_TOKEN')
  const email=Netlify.env.get('MCP_DEFAULT_EMAIL')?.trim().toLowerCase()
  return fallback&&email&&equal(fallback,secret)&&allowedEmail(email)?email:null
}

export async function registerClient(clientName:string,redirectUris:string[]) {
  const client={clientId:randomUUID(),clientName,redirectUris,createdAt:new Date().toISOString()}
  if (!(await store().setJSON('oauth_client:'+client.clientId,client,{onlyIfNew:true})).modified) throw new Error('Client write failed')
  return client
}
export async function readClient(id:string):Promise<OAuthClient|null> {
  return store().get('oauth_client:'+id,{type:'json'})
}
export async function issueCode(value:Omit<OAuthCode,'expiresAt'>) {
  const code=opaque('')
  const saved=await store().setJSON('oauth_code:'+sha256(code),{...value,expiresAt:Date.now()+300000},{onlyIfNew:true})
  if (!saved.modified) throw new Error('Code write failed')
  return code
}
export async function consumeCode(code:string,valid:(value:OAuthCode)=>boolean):Promise<OAuthCode|null> {
  const blobs=store()
  const key='oauth_code:'+sha256(code)
  const previous=await blobs.getWithMetadata(key,{type:'json'})
  const value:OAuthCode|null=previous?.data??null
  if (!previous?.etag||!value||value.expiresAt<=Date.now()||!valid(value)) return null
  // Consume atomically before deleting. Concurrent exchanges can only win this write once.
  if (!(await blobs.setJSON(key,{expiresAt:0},{onlyIfMatch:previous.etag})).modified) return null
  await blobs.delete(key).catch(()=>{})
  return value
}
