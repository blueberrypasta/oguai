import { z } from 'zod'
export const cors={
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':'Content-Type, Authorization',
}
export const oauthJson=(body:unknown,status=200)=>Response.json(body,{status,headers:{...cors,'Cache-Control':'no-store','Pragma':'no-cache'}})
export const preflight=()=>new Response(null,{status:204,headers:cors})
export const redirectUri=z.string().max(2048).refine(value=>{
  try {
    const uri=new URL(value)
    const loopback=['localhost','127.0.0.1','[::1]'].includes(uri.hostname)
    return !value.includes('#')&&!uri.username&&!uri.password&&(uri.protocol==='https:'||loopback&&uri.protocol==='http:')
  } catch { return false }
})
export async function fields(request:Request):Promise<unknown> {
  const type=request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  const body=await request.text()
  if (body.length>16000) throw new Error('Request too large')
  if (type==='application/json') return JSON.parse(body)
  if (type==='application/x-www-form-urlencoded') return params(new URLSearchParams(body))
  throw new Error('Unsupported content type')
}
export function params(input:URLSearchParams) {
  if ([...input.keys()].some(key=>input.getAll(key).length!==1)) throw new Error('Duplicate parameter')
  return Object.fromEntries(input)
}
