import { careSchema, normalizeFeedingTimes, type CareEntry } from './care'
import type { GeminiAction } from './gemini'
import { nextStamp,type AppState,type Diary } from './merge'
import { patchDiaper,patchDiary,patchFeeding } from './record-edits'

export function applyAssistantRecords(state: AppState, actions: GeminiAction[], leap: number, photo?: string, fallbackText?: string) {
  const at=nextStamp(state), created=Date.now()
  const care={...state.care}, diary={...state.diary}
  const pastCare=new Map<string,CareEntry|null>(), pastDiary=new Map<string,Diary|null>()
  function setCare(id:string,value:CareEntry|null) {
    if (!pastCare.has(id)) pastCare.set(id,care[id]?.value??null)
    care[id]={at,value}
  }
  function setDiary(id:string,value:Diary|null) {
    if (!pastDiary.has(id)) pastDiary.set(id,diary[id]?.value??null)
    diary[id]={at,value}
  }
  let pendingPhoto=photo
  for (const action of actions) {
    switch (action.action) {
      case 'log_feeding': {
        const candidate=careSchema.safeParse(normalizeFeedingTimes({kind:'feeding',method:action.method,
          amountMl:action.amountMl,durationMin:action.durationMin,endTime:action.endTimeIso,
          note:action.note,time:action.timeIso??new Date(created).toISOString(),source:'gemini'}))
        if (candidate.success) setCare(crypto.randomUUID(),candidate.data)
        break
      }
      case 'log_diaper':
        setCare(crypto.randomUUID(),{kind:'diaper',diaperType:action.diaperType,
          urineColor:action.diaperType==='poop'?undefined:action.urineColor,
          color:action.diaperType==='pee'?undefined:action.color,
          note:action.note,time:action.timeIso??new Date(created).toISOString(),source:'gemini'})
        break
      case 'log_diary':
        setDiary(crypto.randomUUID(),{type:action.category??(pendingPhoto?'사진':'스토리'),leap:action.leap??leap,
          title:'',text:action.text,photo:pendingPhoto??'',created,source:'gemini'})
        pendingPhoto=undefined
        break
      case 'update_feeding': {
        const entry=care[action.id]?.value
        if (entry?.kind==='feeding') {
          const candidate=careSchema.safeParse(patchFeeding(entry,{...action,endTime:action.endTimeIso}))
          if (candidate.success) setCare(action.id,candidate.data)
        }
        break
      }
      case 'update_diaper': {
        const entry=care[action.id]?.value
        if (entry?.kind==='diaper') setCare(action.id,patchDiaper(entry,action))
        break
      }
      case 'update_diary': {
        const entry=diary[action.id]?.value
        if (entry) setDiary(action.id,patchDiary(entry,action))
        break
      }
      case 'delete_care_log':
        if (care[action.id]?.value) setCare(action.id,null)
        break
      case 'delete_diary':
        if (diary[action.id]?.value) setDiary(action.id,null)
        break
    }
  }
  if (pendingPhoto) {
    setDiary(crypto.randomUUID(),{type:'사진',leap,title:'',text:fallbackText?.trim().slice(0,1000)||'AI로 분석한 사진',
      photo:pendingPhoto,created,source:'gemini'})
  }
  const count=pastCare.size+pastDiary.size
  function undo(current:AppState):AppState {
    const stamp=nextStamp(current), care={...current.care}, diary={...current.diary}
    for (const [id,value] of pastCare) if (care[id]?.at===at) care[id]={at:stamp,value}
    for (const [id,value] of pastDiary) if (diary[id]?.at===at) diary[id]={at:stamp,value}
    return {...current,care,diary}
  }
  return {state:count?{...state,care,diary}:state,count,undo}
}
