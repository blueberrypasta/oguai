import assert from 'node:assert/strict'
import { test } from 'node:test'
import { careSchema,colorLabels,describeCare,lastFeedingText,maxCarePhotoLength,stripCarePhoto,summarizeCare,urineColorLabels,type CareEntry } from '../src/lib/care'
import { emptyState,isAppState,liveEntries,mergeAppState,nextStamp,replaceState,syncMaxBytes,syncPayloadTooLarge } from '../src/lib/merge'
import { patchDiaper } from '../src/lib/record-edits'

const formula={kind:'feeding',method:'formula',time:'2026-12-13T07:10:00Z',amountMl:20,source:'gemini'} as const
const diaper={kind:'diaper',diaperType:'both',color:'yellow',time:'2026-12-13T07:20:00Z',source:'mcp'} as const

test('legacy state validates and migrates, care edits merge and tombstones survive stale sync',()=>{
  const {care:_,...old}=emptyState()
  assert.ok(isAppState(old))
  assert.deepEqual(mergeAppState(old,old).care,{})
  const left={...old,care:{feeding:{at:10,value:formula}}}
  const right={...old,care:{diaper:{at:11,value:diaper}}}
  const merged=mergeAppState(left,right)
  assert.deepEqual(merged,mergeAppState(right,left))
  assert.ok(isAppState(merged))
  const deleted=mergeAppState(merged,{...old,care:{feeding:{at:10,value:null}}})
  assert.deepEqual(liveEntries(mergeAppState(deleted,left).care??{}),[['diaper',diaper]])
  const restored=replaceState(merged,old)
  assert.equal(restored.care?.diaper.value,null)
  assert.ok(restored.care!.diaper.at>11)
  assert.equal(nextStamp({...old,care:{feeding:{at:Date.now()+1000,value:formula}}})>Date.now(),true)
  assert.equal(isAppState({...old,care:{bad:{at:1,value:{...formula,amountMl:-1}}}}),false)
  assert.equal(careSchema.safeParse({...diaper,time:'2026-02-30T04:00:00Z'}).success,false)
})

test('today uses the account date and counts combination diapers and breast duration',()=>{
  const entries:CareEntry[]=[
    formula,diaper,
    {kind:'feeding',method:'pumped',amountMl:15,time:'2026-12-13T06:00:00Z'},
    {kind:'feeding',method:'breast_left',durationMin:12,time:'2026-12-13T05:00:00Z'},
    {kind:'feeding',method:'formula',amountMl:90,time:'2026-12-12T05:00:00Z'},
    {kind:'diaper',diaperType:'pee',time:'2026-12-13T00:00:00Z'},
  ]
  const summary=summarizeCare(entries,new Date('2026-12-13T07:30:00Z'),'America/Los_Angeles')
  assert.deepEqual(summary,{date:'2026-12-12',feedings:3,totalMl:35,breastMinutes:12,breastCount:1,pee:2,poop:1,lastFeeding:formula,elapsedMinutes:20})
  assert.equal(lastFeedingText(summary),'20분 전 · 분유 20mL')
  const afterMidnight=summarizeCare(entries,new Date('2026-12-13T08:30:00Z'),'America/Los_Angeles')
  assert.equal(afterMidnight.feedings,0)
  assert.equal(afterMidnight.breastCount,0)
  assert.equal(lastFeedingText(afterMidnight),'1시간 20분 전 · 분유 20mL')
})

test('counts all direct breastfeeding methods without a duration',()=>{
  const entries:CareEntry[]=[
    {kind:'feeding',method:'breast_both',time:formula.time},
    {kind:'feeding',method:'breast_left',time:formula.time},
    {kind:'feeding',method:'breast_right',time:formula.time},
    {kind:'feeding',method:'pumped',amountMl:15,time:formula.time},
    formula,
  ]
  const summary=summarizeCare(entries,new Date('2026-12-13T07:30:00Z'),'America/Los_Angeles')
  assert.equal(summary.breastCount,3)
  assert.equal(summary.breastMinutes,0)
})

test('diaper urineColor, expanded stool colors, photo validation, partial edits and sync capacity',()=>{
  const jpeg='data:image/jpeg;base64,/9j/2Q=='
  for (const color of Object.keys(colorLabels)) {
    assert.equal(careSchema.safeParse({kind:'diaper',diaperType:'poop',color,time:'2026-12-13T07:20:00Z'}).success,true)
  }
  for (const urineColor of Object.keys(urineColorLabels)) {
    assert.equal(careSchema.safeParse({kind:'diaper',diaperType:'pee',urineColor,time:'2026-12-13T07:20:00Z',photo:jpeg}).success,true)
  }
  const both:Extract<CareEntry,{kind:'diaper'}>={
    kind:'diaper',diaperType:'both',urineColor:'pink',color:'pale',photo:jpeg,time:'2026-12-13T07:20:00Z',note:'확인',
  }
  assert.equal(careSchema.safeParse(both).success,true)
  assert.equal(describeCare(both),'둘 다 기저귀 · 소변 분홍빛 · 대변 회백색')
  assert.equal(describeCare(both).includes('data:image'),false)
  assert.deepEqual(stripCarePhoto(both),{
    kind:'diaper',diaperType:'both',urineColor:'pink',color:'pale',time:'2026-12-13T07:20:00Z',note:'확인',
  })

  for (const badPhoto of ['', 'https://example.test/x.jpg', 'data:image/png;base64,AAAA', 'data:image/jpeg;base64,!', 'data:image/jpeg;base64,'+'A'.repeat(maxCarePhotoLength)]) {
    assert.equal(careSchema.safeParse({...both,photo:badPhoto}).success,false)
    const state={...emptyState(),care:{bad:{at:1,value:{...both,photo:badPhoto}}}}
    assert.equal(isAppState(state),false)
  }

  const keepPhotoNote=patchDiaper(both,{note:'수정'})
  assert.equal(keepPhotoNote.photo,jpeg)
  assert.equal(keepPhotoNote.urineColor,'pink')
  assert.equal(keepPhotoNote.color,'pale')

  const toPee=patchDiaper(both,{diaperType:'pee'})
  assert.equal(toPee.photo,jpeg)
  assert.equal(toPee.urineColor,'pink')
  assert.equal(toPee.color,undefined)

  const toPoop=patchDiaper(both,{diaperType:'poop'})
  assert.equal(toPoop.photo,jpeg)
  assert.equal(toPoop.urineColor,undefined)
  assert.equal(toPoop.color,'pale')

  assert.equal(syncPayloadTooLarge(emptyState()),false)
  assert.equal(syncPayloadTooLarge({big:'a'.repeat(syncMaxBytes)}),true)
})
