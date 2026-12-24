import type { Config } from '@netlify/functions'
import { storedTimeZone } from '../../src/lib/care'
import { isAppState, syncMaxBytes } from '../../src/lib/merge'
import { account,json } from '../shared.mts'
import { readState,StoreError,updateState } from '../lib/store.mts'
export const config:Config={path:'/api/sync',method:['GET','PUT']}
export default async (request:Request)=>{
  try {
    const email=await account()
    if (typeof email!=='string') return email
    if (request.method==='GET') return json(await readState(email)??{data:null,updatedAt:null})
    const raw=await request.text()
    if (Buffer.byteLength(raw)>syncMaxBytes) return json({error:'동기화 용량을 초과했어요.'},413)
    let input:unknown
    try { input=JSON.parse(raw) } catch { return json({error:'JSON을 확인해 주세요.'},400) }
    if (!isAppState(input)) return json({error:'백업 형식을 확인해 주세요.'},400)
    const data=input
    const timeZone=storedTimeZone.safeParse(request.headers.get('X-Care-Time-Zone'))
    return json(await updateState(email,()=>data,timeZone.success?timeZone.data:undefined))
  } catch(error) {
    return error instanceof StoreError?json({error:error.message},error.status):json({error:'동기화 서버에 연결할 수 없어요.'},503)
  }
}
