import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyAssistantRecords } from '../src/lib/assistant-records'
import { buildBabyContext } from '../src/lib/context'
import { summarizeCare,type CareEntry } from '../src/lib/care'
import { phase } from '../src/lib/leaps'
import { emptyState,liveEntries,mergeAppState } from '../src/lib/merge'
import { parseGeminiActions } from '../src/lib/gemini'

const block=(body:unknown)=>'\x60\x60\x60agigyeol-actions\n'+JSON.stringify(body)+'\n\x60\x60\x60'
test('action fences are hidden and valid care and diary actions preserve repeated occurrences',()=>{
  const feeding={action:'log_feeding',method:'formula',amountMl:20,timeIso:'2026-12-12T07:00:00-08:00'}
  const diaper={action:'log_diaper',diaperType:'pee'}
  const diary={action:'log_diary',text:'첫 옹알이',category:'스토리',leap:0}
  const answer=parseGeminiActions('네, 확인했어요.\n\n'+block([feeding,diaper,diary,feeding]))
  assert.deepEqual(answer,{text:'네, 확인했어요.',actions:[feeding,diaper,diary,feeding]})
})
test('invalid quantities, actions, timestamps, fields and incomplete or oversized blocks cannot write',()=>{
  const feeding={action:'log_feeding',method:'formula',amountMl:20}
  const candidates=[
    {...feeding,amountMl:-1},{...feeding,durationMin:1441},{...feeding,timeIso:'yesterday'},
    {...feeding,timeIso:'2026-12-12T07:00:00'},{...feeding,unrecognized:true},
    {action:'delete',id:'x'},{action:'log_diaper',diaperType:'pee',color:'blue'},
    {action:'log_diary',text:' ',leap:11},feeding,
  ]
  assert.deepEqual(parseGeminiActions(block(candidates)),{text:'',actions:[feeding]})
  assert.equal(parseGeminiActions(block([feeding])+'\n예시입니다.').actions.length,0)
  assert.equal(parseGeminiActions(block(Array(11).fill(feeding))).actions.length,10)
  assert.deepEqual(parseGeminiActions('답변\n\x60\x60\x60agigyeol-actions\n['),{text:'답변',actions:[]})
  assert.deepEqual(parseGeminiActions('답변\n\x60\x60\x60agigyeol-actions\n{bad}\n\x60\x60\x60'),{text:'답변',actions:[]})
  assert.equal(parseGeminiActions('\x60\x60\x60json\n[]\n\x60\x60\x60').text,'\x60\x60\x60json\n[]\n\x60\x60\x60')
})


test('two identical diaper entries and all update and delete types parse with correct IDs',()=>{
  const stool={action:'log_diaper',diaperType:'poop'}
  assert.deepEqual(parseGeminiActions(block([stool,stool])).actions,[stool,stool])
  const changes=[
    {action:'update_feeding',id:'f1',amountMl:null,note:'수유 시작'},
    {action:'update_diaper',id:'d1',diaperType:'pee',color:null},
    {action:'update_diary',id:'j1',category:'사진',text:'일기',title:'제목',leap:0},
    {action:'delete_care_log',id:'f2'},
    {action:'delete_diary',id:'j2'},
  ]
  assert.deepEqual(parseGeminiActions(block(changes)).actions,changes)
  assert.deepEqual(parseGeminiActions(block([{action:'delete_diary',id:'bad id'},{action:'update_diary',id:'j1',photo:'unauthorized'}])).actions,[])
})

test('baby context retains dates, newest records, both histories and whole lines under 7500 chars',()=>{
  const state=emptyState()
  const now=new Date(2026,11,12,16,45)
  state.profile.value={name:'아기',birth:'2026-01-02',birthTime:'09:05',due:'2026-01-01',photo:''}
  const feeding=(day:number):CareEntry=>({kind:'feeding',method:'formula',amountMl:90,
    time:new Date(2026,11,day,21,10).toISOString(),note:'밤 수유'})
  state.care={
    recent:{at:1,value:feeding(11)},
    boundary:{at:1,value:feeding(6)},
    old:{at:1,value:feeding(5)},
    deleted:{at:1,value:null},
  }
  state.diary.story={at:1,value:{type:'사진',leap:0,title:'',text:'가'.repeat(300),photo:'',created:new Date(2026,11,10,12).getTime()}}
  const context=()=>buildBabyContext(state,now,'교정 48주',phase('2026-01-01','2026-12-12'),
    summarizeCare(liveEntries(state.care!).map(([,entry])=>entry),now))
  const first=context()
  assert.match(first,/현재 시각: 2026-12-12 16:45 \([^,]+, [+-]\d\d:\d\d\)/)
  assert.match(first,/예정일: 2026-01-01 · 출생: 2026-01-02 09:05/)
  assert.ok(first.indexOf('[recent]')<first.indexOf('[boundary]'))
  assert.match(first,/\[recent\] 2026-12-11 21:10 \| 분유 90mL \| 밤 수유/)
  assert.ok(first.includes('[story] 2026-12-10 12:00 | 사진 | '+'가'.repeat(120)))
  assert.doesNotMatch(first,/\[(old|deleted)\]|가{121}/)
  for (let i=0;i<80;i++) {
    state.care['record-'+i+'x'.repeat(50)]={at:1,value:{...feeding(11),note:'가'.repeat(2000)}}
    state.diary['diary-'+i+'y'.repeat(50)]={at:1,value:{...state.diary.story.value!,created:state.diary.story.value!.created+i}}
  }
  const full=context()
  assert.ok(full.length<=7500)
  assert.match(full,/최근 7일 돌봄 기록\n\[recent\]/)
  assert.match(full,/최근 7일 일기\n\[diary-79/)
  assert.ok(full.endsWith('가'.repeat(120)))
})

test('photo companion, updates, deletes and duplicate writes undo as one syncable batch',()=>{
  const state=emptyState()
  const feeding={kind:'feeding',method:'formula',amountMl:100,time:'2026-12-12T12:00:00Z',note:'원래'} as const
  const diary={type:'스토리',leap:0,created:1,text:'원래',title:'',photo:''} as const
  state.care={feeding:{at:1,value:feeding}}
  state.diary.original={at:1,value:diary}
  const photo='data:image/jpeg;base64,AAAA'
  const batch=applyAssistantRecords(state,[
    {action:'update_feeding',id:'feeding',amountMl:120},
    {action:'update_feeding',id:'feeding',note:null},
    {action:'delete_diary',id:'original'},
    {action:'log_diaper',diaperType:'poop'},
    {action:'log_diaper',diaperType:'poop'},
  ],0,photo,'노란색 기저귀')
  assert.equal(batch.count,5)
  assert.equal(batch.state.diary.original.value,null)
  assert.equal(liveEntries(batch.state.care!).filter(([,entry])=>entry.kind==='diaper').length,2)
  assert.deepEqual(liveEntries(batch.state.diary).map(([,entry])=>[entry.type,entry.text,entry.photo]),[['사진','노란색 기저귀',photo]])
  const undone=mergeAppState(batch.state,batch.undo(batch.state))
  assert.deepEqual(liveEntries(undone.care!),[['feeding',feeding]])
  assert.deepEqual(liveEntries(undone.diary),[['original',diary]])
  const withDiary=applyAssistantRecords(state,[{action:'log_diary',text:'사진 설명',category:'사진'}],0,photo)
  assert.equal(withDiary.count,1)
  assert.equal(liveEntries(withDiary.state.diary).find(([id])=>id!=='original')?.[1].photo,photo)
})

test('diaper photo never leaks into AI context or actions and survives AI partial edits',()=>{
  const diaperPhoto='data:image/jpeg;base64,/9j/DIAPERPHOTO'
  const state=emptyState()
  const now=new Date(2026,11,12,16,45)
  state.care={
    d1:{at:1,value:{kind:'diaper',diaperType:'both',urineColor:'pink',color:'red',photo:diaperPhoto,time:new Date(2026,11,12,15,0).toISOString(),note:'관찰'}},
  }
  const ctx=buildBabyContext(state,now,'교정 10주',phase('2026-10-01','2026-12-12'),
    summarizeCare(liveEntries(state.care).map(([,entry])=>entry),now))
  assert.match(ctx,/둘 다 기저귀 · 소변 분홍빛 · 대변 붉은색/)
  assert.equal(ctx.includes('data:image'),false)
  assert.equal(ctx.includes('DIAPERPHOTO'),false)

  assert.deepEqual(parseGeminiActions(block([
    {action:'log_diaper',diaperType:'pee',urineColor:'pale_yellow',photo:diaperPhoto},
    {action:'update_diaper',id:'d1',note:'메모',photo:diaperPhoto},
    {action:'log_diaper',diaperType:'poop',urineColor:'clear',color:'pale'},
    {action:'update_diaper',id:'d1',diaperType:'pee'},
  ])).actions,[
    {action:'log_diaper',diaperType:'poop',urineColor:'clear',color:'pale'},
    {action:'update_diaper',id:'d1',diaperType:'pee'},
  ])

  const applied=applyAssistantRecords(state,[
    {action:'log_diaper',diaperType:'poop',urineColor:'clear',color:'pale'},
    {action:'update_diaper',id:'d1',diaperType:'pee'},
  ],0)
  const edited=applied.state.care!.d1.value
  assert.equal(edited?.kind,'diaper')
  if (edited?.kind==='diaper') {
    assert.equal(edited.photo,diaperPhoto)
    assert.equal(edited.urineColor,'pink')
    assert.equal(edited.color,undefined)
  }
  const loggedPoop=liveEntries(applied.state.care!).find(([id])=>id!=='d1')?.[1]
  assert.equal(loggedPoop?.kind,'diaper')
  if (loggedPoop?.kind==='diaper') {
    assert.equal(loggedPoop.urineColor,undefined)
    assert.equal(loggedPoop.color,'pale')
  }
})
