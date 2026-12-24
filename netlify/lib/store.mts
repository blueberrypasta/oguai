import { createHash } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import { storedTimeZone } from '../../src/lib/care'
import { emptyState,isAppState,mergeAppState,type AppState } from '../../src/lib/merge'

export const sha256=(value:string)=>createHash('sha256').update(value).digest('hex')
export const userHash=(email:string)=>sha256(email.trim().toLowerCase())
const store=()=>getStore({name:'baby-leaps-sync',consistency:'strong'})
type Saved={data:AppState;updatedAt:string;timeZone?:string}
export class StoreError extends Error {
  constructor(message:string,readonly status:number) { super(message) }
}
function decode(value:unknown):Saved {
  const saved=value as Saved
  if (!saved || !isAppState(saved.data)||typeof saved.updatedAt!=='string') throw new StoreError('저장된 기록을 확인할 수 없어요.',503)
  const timeZone=storedTimeZone.safeParse(saved.timeZone)
  return {updatedAt:saved.updatedAt,data:{...saved.data,care:saved.data.care??{}},timeZone:timeZone.success?timeZone.data:undefined}
}
export async function readState(email:string) {
  const value=await store().get('user:'+userHash(email),{type:'json'})
  return value===null?null:decode(value)
}
export async function updateState(email:string,update:(state:AppState,timeZone?:string)=>AppState,browserTimeZone?:string) {
  const blobs=store()
  const key='user:'+userHash(email)
  for (let attempt=0;attempt<8;attempt++) {
    const previous=await blobs.getWithMetadata(key,{type:'json'})
    if (previous&&!previous.etag) throw new StoreError('동기화 버전을 확인할 수 없어요.',503)
    const saved=previous?decode(previous.data):null
    const base=saved?.data??emptyState()
    const timeZone=saved?.timeZone??browserTimeZone
    const data=mergeAppState(base,update(base,timeZone))
    const serialized=JSON.stringify(data)
    if (Buffer.byteLength(serialized)>5_000_000) throw new StoreError('동기화 용량을 초과했어요.',413)
    if (!isAppState(data)) throw new StoreError('기록 형식 또는 개수 제한을 확인해 주세요.',400)
    if (saved && timeZone===saved.timeZone && serialized===JSON.stringify(previous?.data.data)) return saved
    const updated={data,updatedAt:new Date().toISOString(),timeZone}
    if ((await blobs.setJSON(key,updated,previous?{onlyIfMatch:previous.etag}:{onlyIfNew:true})).modified) return updated
  }
  throw new StoreError('다른 기기에서 저장 중이에요. 잠시 후 다시 시도해요.',409)
}
