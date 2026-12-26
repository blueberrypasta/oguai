import { randomUUID } from 'node:crypto'
import type { Config } from '@netlify/functions'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { careDate,careNote,careSchema,dateInZone,diaperFields,feedingDurationMin,feedingEndMs,feedingFields,isoTime,normalizeFeedingTimes,stripCarePhoto,summarizeCare,type CareEntry } from '../../src/lib/care'
import { patchDiaper,patchDiary,patchFeeding } from '../../src/lib/record-edits'
import { diaryFields,diaryPatchFields,recordId } from '../../src/lib/gemini'
import { validDate,phase,leapDates,windows } from '../../src/lib/leaps'
import { deletePumpEntry,deleteSleepEntry,deleteTempEntry,emptyState,liveEntries,nextStamp,savePumpEntry,saveSleepEntry,saveTempEntry,type AppState } from '../../src/lib/merge'
import { sleepKinds,sleepSchema,summarizeSleep,activeSleep } from '../../src/lib/sleeps'
import { pumpSchema } from '../../src/lib/pumps'
import { feverAlert,tempFields,tempSchema,tempStatusLabels,isValidTempEntry } from '../../src/lib/temps'
import { applySleepAction } from '../lib/sleep-action.mts'
import { leaps } from '../../src/data/leaps'
import { resolveMcpBearer } from '../lib/mcp-auth.mts'
import { readState,StoreError,updateState } from '../lib/store.mts'

export const config:Config={path:'/mcp',rateLimit:{windowSize:60,windowLimit:100,aggregateBy:['ip','domain']}}
const cors={
  'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Expose-Headers':'WWW-Authenticate, Mcp-Session-Id',
  'Cache-Control':'no-store',
}
const reply=(value:object)=>({content:[{type:'text' as const,text:JSON.stringify(value)}]})
class CareToolError extends Error {}
const logged=(name:string)=>console.info('MCP tool called',{name})
function optionalPatch<T>(value:T|null|undefined,prior:T|undefined):T|undefined {
  return value===undefined?prior:value??undefined
}
const pumpTime=isoTime.refine(time=>Date.parse(time)<=Date.now(),'미래 시각은 기록할 수 없어요.')
const careKinds = ['feeding','diaper','pumping','sleep','temperature'] as const
const entries=(state:AppState)=>liveEntries(state.care??{})
const zone=(state:AppState,timeZone?:string)=>state.profile.value?.timeZone??timeZone??'UTC'
function leapStatus(state:AppState,now:Date,timeZone?:string) {
  const due=state.profile.value?.due??''
  const current=phase(due,dateInZone(now,zone(state,timeZone)))
  const next=current.index+1
  const nextDates=validDate(due)&&next<windows.length?leapDates(due,next):null
  return {
    correctedWeeks:current.age===null?null:Math.floor(current.age/7),correctedAgeDays:current.age,
    leap:current.index<0?null:{number:current.index+1,title:leaps[current.index].title,stage:current.storm?'storm':'sunny'},
    remainingDays:current.remaining,
    nextLeap:nextDates?{number:next+1,title:leaps[next].title,startsOn:nextDates[0],sunnyOn:nextDates[1]}:null,
  }
}
function serverFor(email:string) {
  const server=new McpServer({name:'agigyeol',version:'1.0.0'})
  const read=async()=>await readState(email)??{data:emptyState(),timeZone:undefined}
  const readOnly={readOnlyHint:true,openWorldHint:false}
  const append={readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}
  const edit={...append,idempotentHint:true}
  const remove={...edit,destructiveHint:true}
  async function mutate(name:string,id:string,message:string,edit:(state:AppState)=>{state:AppState;result:object}|undefined) {
    logged(name)
    let result:object={}
    try {
      await updateState(email,state=>{
        const updated=edit(state)
        if (!updated) throw new CareToolError(message)
        result=updated.result
        return updated.state
      })
      return reply(result)
    } catch(error) {
      if (!(error instanceof CareToolError)) throw error
      return {isError:true,...reply({error:error.message,id})}
    }
  }
  async function saveCare(entry:CareEntry) {
    const id=randomUUID()
    await updateState(email,state=>({...state,care:{...state.care,[id]:{at:nextStamp(state),value:entry}}}))
    return reply({id,...stripCarePhoto(entry)})
  }
  server.registerTool('get_today_summary',{description:'Read today’s care totals and leap status.',annotations:readOnly},async()=>{
    logged('get_today_summary')
    const {data:state,timeZone}=await read(),now=new Date()
    const summary=summarizeCare(entries(state).map(([,entry])=>entry),now,zone(state,timeZone))
    // Return feeding statistics without exposing notes in the summary.
    const {lastFeeding,...totals}=summary
    const endMs=lastFeeding?feedingEndMs(lastFeeding):null
    const durationMin=lastFeeding?feedingDurationMin(lastFeeding):undefined
    const sleep=summarizeSleep(state.sleeps,now,zone(state,timeZone)),running=activeSleep(state.sleeps)
    const fever=feverAlert(state.temps,now)
    return reply({...totals,lastFeeding:lastFeeding?{time:lastFeeding.time,method:lastFeeding.method,amountMl:lastFeeding.amountMl,
      ...(endMs===null?{}:{endTime:new Date(endMs).toISOString(),...(durationMin===undefined?{}:{durationMin})})}:null,
      sleep:{...sleep,running:running?{id:running.id,kind:running.entry.kind,start:running.entry.start}:null},
      feverAlert:fever&&{
        latest:fever.latest&&{tempC:fever.latest.entry.tempC,fahrenheit:fever.latest.fahrenheit,status:fever.latest.status,statusLabel:tempStatusLabels[fever.latest.status],
          method:fever.latest.entry.method,time:fever.latest.entry.time,minutesAgo:fever.latest.elapsedMin},
        deltaC:fever.deltaC,
        lastMedicine:fever.lastMedicine&&{medicine:fever.lastMedicine.medicine,dose:fever.lastMedicine.dose,time:fever.lastMedicine.time,minutesAgo:fever.lastMedicine.elapsedMin},
        entriesLast24h:fever.count,
      },
      ...leapStatus(state,now,timeZone)})
  })
  server.registerTool('list_care_logs',{
    description:'Read recent care or growth journal entries. Select pumping, sleep, or temperature explicitly. The default all includes feeding, diaper, and diary.',
    annotations:readOnly,
    inputSchema:{limit:z.number().int().min(1).max(50).default(20),kind:z.enum(['all',...careKinds,'diary']).default('all'),date:careDate.optional()},
  },async({limit,kind,date})=>{
    logged('list_care_logs')
    const {data:state,timeZone}=await read()
    const care=entries(state).map(([id,entry])=>({id,...stripCarePhoto(entry)}))
    const diary=liveEntries(state.diary).map(([id,{photo:_,...entry}])=>({id,...entry,kind:'diary' as const,time:new Date(entry.created).toISOString()}))
    const pumps=liveEntries(state.pumps??{}).map(([id,entry])=>({id,...entry,kind:'pumping' as const}))
    const sleeps=liveEntries(state.sleeps??{}).map(([id,{kind:sleepKind,...entry}])=>({id,...entry,kind:'sleep' as const,sleepKind,time:entry.start}))
    const temps=liveEntries(state.temps??{}).map(([id,entry])=>({id,...entry,kind:'temperature' as const}))
    const byKind={pumping:pumps,sleep:sleeps,temperature:temps}
    const logs=(kind in byKind ? byKind[kind as keyof typeof byKind] : [...care,...diary])
      .filter(item=>(kind==='all'||item.kind===kind)&&(!date||dateInZone(new Date(item.time),zone(state,timeZone))===date))
      .sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)||a.id.localeCompare(b.id)).slice(0,limit)
    return reply({logs})
  })
  server.registerTool('log_feeding',{
    description:'Append a completed feeding.',annotations:append,
    inputSchema:{method:feedingFields.method,amount_ml:feedingFields.amountMl,duration_min:feedingFields.durationMin,time_iso:isoTime.optional(),end_time_iso:isoTime.optional(),note:careNote},
  },async({method,amount_ml,duration_min,time_iso,end_time_iso,note})=>{
    logged('log_feeding')
    const candidate=careSchema.safeParse(normalizeFeedingTimes({kind:'feeding',method,amountMl:amount_ml,
      durationMin:duration_min,time:time_iso??new Date().toISOString(),endTime:end_time_iso,note,source:'mcp'}))
    if (!candidate.success) return {isError:true,...reply({error:candidate.error.issues[0].message})}
    return saveCare(candidate.data)
  })
  server.registerTool('log_diaper',{
    description:'Append a completed diaper change.',annotations:append,
    inputSchema:{type:diaperFields.diaperType,urine_color:diaperFields.urineColor,color:diaperFields.color,time_iso:isoTime.optional(),note:careNote},
  },async({type,urine_color,color,time_iso,note})=>{
    logged('log_diaper')
    return saveCare({kind:'diaper',diaperType:type,urineColor:type==='poop'?undefined:urine_color,color:type==='pee'?undefined:color,time:time_iso??new Date().toISOString(),note,source:'mcp'})
  })
  server.registerTool('log_pumping',{
    description:'Append a pumping session with optional total amount in mL and side.',annotations:append,
    inputSchema:{amount_ml:pumpSchema.shape.amountMl,side:pumpSchema.shape.side,time_iso:pumpTime.optional(),note:careNote},
  },async({amount_ml,side,time_iso,note})=>{
    logged('log_pumping')
    const id=randomUUID()
    const entry=pumpSchema.parse({time:time_iso??new Date().toISOString(),amountMl:amount_ml,side,note})
    await updateState(email,state=>savePumpEntry(state,id,entry))
    return reply({id,kind:'pumping',...entry})
  })
  server.registerTool('log_temperature',{
    description:'Append a body temperature reading in °C and/or a fever medicine dose (e.g. 타이레놀 2.5ml). Provide tempC, medicine, or both.',annotations:append,
    inputSchema:{tempC:tempFields.tempC,method:tempFields.method,medicine:tempFields.medicine,dose:tempFields.dose,note:careNote,time:isoTime.optional()},
  },async({tempC,method,medicine,dose,note,time})=>{
    logged('log_temperature')
    if (tempC===undefined&&medicine===undefined) return {isError:true,...reply({error:'체온(tempC)이나 약 이름(medicine)을 입력해 주세요.'})}
    const id=randomUUID(),entry={time:time??new Date().toISOString(),tempC,method,medicine,dose,note,source:'mcp' as const}
    if (!isValidTempEntry(entry)) return {isError:true,...reply({error:'체온·약 정보를 확인해 주세요.'})}
    await updateState(email,state=>saveTempEntry(state,id,entry))
    return reply({id,...entry})
  })
  server.registerTool('log_sleep',{
    description:'Start, stop, or log a sleep. action=start/stop toggles a live timer; action=log records a finished sleep from durationMin or start+end.',annotations:append,
    inputSchema:{action:z.enum(['start','stop','log']),sleepKind:z.enum(sleepKinds).optional(),durationMin:z.number().positive().max(1440).optional(),
      start:isoTime.optional(),end:isoTime.optional(),note:careNote},
  },async({action,sleepKind,durationMin,start,end,note})=>{
    logged('log_sleep')
    const id=randomUUID(),now=new Date()
    let result:object={id}
    try {
      await updateState(email,state=>{
        const applied=applySleepAction(state,{action,sleepKind,durationMin,start,end,note},now,id,'mcp')
        result=applied.result
        return applied.state
      })
      return reply(result)
    } catch(error) {
      if (!(error instanceof StoreError)) throw error
      return {isError:true,...reply({error:error.message})}
    }
  })
  server.registerTool('log_diary',{description:'Append a growth journal entry.',annotations:append,inputSchema:diaryFields},async({category,text,leap})=>{
    logged('log_diary')
    const id=randomUUID(),now=new Date()
    await updateState(email,(state,timeZone)=>{
      const value={type:category??'스토리',leap:leap??((leapStatus(state,now,timeZone).leap?.number)??0),
        title:text.split('\n')[0].slice(0,100),text,photo:'',created:now.getTime(),source:'mcp' as const}
      return {...state,diary:{...state.diary,[id]:{at:nextStamp(state),value}}}
    })
    return reply({id})
  })
  server.registerTool('get_leap_status',{description:'Read due-date-based leap status.',annotations:readOnly},async()=>{
    logged('get_leap_status')
    const {data,timeZone}=await read()
    const {birth,birthTime}=data.profile.value??{}
    return reply({
      ...leapStatus(data,new Date(),timeZone),
      ...(birth&&{birth}),
      ...(birthTime&&{birthTime}),
    })
  })
  server.registerTool('update_feeding',{
    description:'Update a feeding by its record ID.',annotations:edit,
    inputSchema:{id:recordId,method:feedingFields.method.optional(),amount_ml:feedingFields.amountMl.nullable(),
      duration_min:feedingFields.durationMin.nullable(),time_iso:isoTime.optional(),end_time_iso:isoTime.nullable().optional(),note:careNote.nullable()},
  },async({id,method,amount_ml,duration_min,time_iso,end_time_iso,note})=>mutate('update_feeding',id,'수정할 수유 기록을 찾을 수 없어요.',state=>{
    const prior=state.care?.[id]?.value
    if (prior?.kind!=='feeding') return
    const candidate=careSchema.safeParse(patchFeeding(prior,{method,amountMl:amount_ml,durationMin:duration_min,
      timeIso:time_iso,endTime:end_time_iso,note}))
    if (!candidate.success) throw new CareToolError(candidate.error.issues[0].message)
    const updated=candidate.data
    return {state:{...state,care:{...state.care,[id]:{at:nextStamp(state),value:updated}}},result:{id,...updated}}
  }))
  server.registerTool('update_diaper',{
    description:'Update a diaper change by its record ID.',annotations:edit,
    inputSchema:{id:recordId,type:diaperFields.diaperType.optional(),urine_color:diaperFields.urineColor.nullable(),color:diaperFields.color.nullable(),
      time_iso:isoTime.optional(),note:careNote.nullable()},
  },async({id,type,urine_color,color,time_iso,note})=>mutate('update_diaper',id,'수정할 기저귀 기록을 찾을 수 없어요.',state=>{
    const prior=state.care?.[id]?.value
    if (prior?.kind!=='diaper') return
    const updated=patchDiaper(prior,{diaperType:type,urineColor:urine_color,color,timeIso:time_iso,note})
    return {state:{...state,care:{...state.care,[id]:{at:nextStamp(state),value:updated}}},result:{id,...stripCarePhoto(updated)}}
  }))
  server.registerTool('update_pumping',{
    description:'Update a pumping session. Use null to clear optional fields.',annotations:edit,
    inputSchema:{id:recordId,amount_ml:pumpSchema.shape.amountMl.nullable(),side:pumpSchema.shape.side.nullable(),
      time_iso:pumpTime.optional(),note:careNote.nullable()},
  },async({id,amount_ml,side,time_iso,note})=>mutate('update_pumping',id,'수정할 유축 기록을 찾을 수 없어요.',state=>{
    const prior=state.pumps?.[id]?.value
    if (!prior) return
    const entry=pumpSchema.parse({...prior,time:time_iso??prior.time,amountMl:optionalPatch(amount_ml,prior.amountMl),
      side:optionalPatch(side,prior.side),note:optionalPatch(note,prior.note)})
    return {state:savePumpEntry(state,id,entry),result:{id,kind:'pumping',...entry}}
  }))
  server.registerTool('update_sleep',{
    description:'Update a sleep by record ID. Set end to finish a running timer.',annotations:edit,
    inputSchema:{id:recordId,sleepKind:z.enum(sleepKinds).optional(),start:isoTime.optional(),end:isoTime.optional(),note:careNote.nullable()},
  },async({id,sleepKind,start,end,note})=>mutate('update_sleep',id,'수정할 수면 기록을 찾을 수 없어요.',state=>{
    const prior=state.sleeps?.[id]?.value
    if (!prior) return
    const candidate=sleepSchema.safeParse({...prior,kind:sleepKind??prior.kind,start:start??prior.start,
      end:end??prior.end,note:optionalPatch(note,prior.note)})
    if (!candidate.success) throw new CareToolError('수면 시작·종료 시각을 확인해 주세요.')
    const entry=candidate.data
    return {state:saveSleepEntry(state,id,entry),result:{id,...entry,kind:'sleep',sleepKind:entry.kind,time:entry.start}}
  }))
  server.registerTool('update_temperature',{
    description:'Update temperature or medicine by record ID. Use null to clear optional fields.',annotations:edit,
    inputSchema:{id:recordId,tempC:tempFields.tempC.nullable(),method:tempFields.method.nullable(),
      medicine:tempFields.medicine.nullable(),dose:tempFields.dose.nullable(),time:isoTime.optional(),note:careNote.nullable()},
  },async({id,tempC,method,medicine,dose,time,note})=>mutate('update_temperature',id,'수정할 체온 기록을 찾을 수 없어요.',state=>{
    const prior=state.temps?.[id]?.value
    if (!prior) return
    const candidate=tempSchema.safeParse({...prior,time:time??prior.time,tempC:optionalPatch(tempC,prior.tempC),
      method:optionalPatch(method,prior.method),medicine:optionalPatch(medicine,prior.medicine),
      dose:optionalPatch(dose,prior.dose),note:optionalPatch(note,prior.note)})
    if (!candidate.success) throw new CareToolError('체온·약 정보를 확인해 주세요.')
    const entry=candidate.data
    return {state:saveTempEntry(state,id,entry),result:{id,kind:'temperature',...entry}}
  }))
  server.registerTool('update_diary',{
    description:'Update a growth journal entry by its record ID.',annotations:edit,inputSchema:{id:recordId,...diaryPatchFields},
  },async({id,...patch})=>mutate('update_diary',id,'수정할 일기를 찾을 수 없어요.',state=>{
    const prior=state.diary[id]?.value
    if (!prior) return
    const updated=patchDiary(prior,patch)
    const {type,leap,title,text}=updated
    return {state:{...state,diary:{...state.diary,[id]:{at:nextStamp(state),value:updated}}},result:{id,updated:true,type,leap,title,text}}
  }))
  server.registerTool('delete_care_log',{
    description:'Delete a care record by its record ID.',annotations:remove,inputSchema:{id:recordId,kind:z.enum(careKinds).optional()},
  },async({id,kind})=>mutate('delete_care_log',id,'삭제할 돌봄 기록을 찾을 수 없어요.',state=>{
    const prior=state.care?.[id]?.value
    const matches=[
      ...(prior&&(!kind||kind===prior.kind)?[{kind:prior.kind,remove:()=>({...state,care:{...state.care,[id]:{at:nextStamp(state),value:null}}})}]:[]),
      ...([
        ['pumping',state.pumps,deletePumpEntry],
        ['sleep',state.sleeps,deleteSleepEntry],
        ['temperature',state.temps,deleteTempEntry],
      ] as const).flatMap(([type,map,remove])=>map?.[id]?.value&&(!kind||kind===type)?[{kind:type,remove:()=>remove(state,id)}]:[]),
    ]
    if (matches.length>1) throw new CareToolError('같은 ID의 기록이 여러 종류에 있어요. 종류를 지정해 주세요.')
    const [match]=matches
    if (!match) return
    return {state:match.remove(),result:{id,deleted:true,kind:match.kind}}
  }))
  server.registerTool('delete_diary',{
    description:'Delete a growth journal entry by its record ID.',annotations:remove,inputSchema:{id:recordId},
  },async({id})=>mutate('delete_diary',id,'삭제할 일기를 찾을 수 없어요.',state=>{
    if (!state.diary[id]?.value) return
    return {state:{...state,diary:{...state.diary,[id]:{at:nextStamp(state),value:null}}},result:{id,deleted:true}}
  }))
  return server
}
export default async (request:Request)=>{
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers:cors})
  if (request.method!=='POST') return new Response(null,{status:405,headers:{...cors,Allow:'POST, OPTIONS'}})
  try {
    const email=await resolveMcpBearer(request)
    if (!email) return new Response(null,{status:401,headers:{...cors,
      'WWW-Authenticate':`Bearer resource_metadata="${new URL(request.url).origin}/.well-known/oauth-protected-resource"`,
    }})
    const server=serverFor(email)
    const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true})
    try {
      await server.connect(transport)
      const response=await transport.handleRequest(request)
      const headers=new Headers(response.headers)
      Object.entries(cors).forEach(([name,value])=>headers.set(name,value))
      return new Response(response.body,{status:response.status,headers})
    } finally { await server.close() }
  } catch { return new Response(null,{status:503,headers:cors}) }
}
