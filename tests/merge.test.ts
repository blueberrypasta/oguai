import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyProfile,emptyState,isAppState,mergeAppState,replaceState,type Diary } from '../src/lib/merge'
const story:Diary={type:'스토리',leap:1,title:'테스트',text:'',photo:'',created:1}
test('simultaneous device edits survive and merge commutes',()=>{
  const a=emptyState(),b=emptyState()
  a.diary.one={at:10,value:story}
  b.diary.two={at:10,value:{...story,title:'둘'}}
  a.checks.x={at:3,value:true}
  b.checks.x={at:4,value:false}
  const result=mergeAppState(a,b)
  assert.deepEqual(Object.keys(result.diary),['one','two'])
  assert.equal(result.checks.x.value,false)
  assert.deepEqual(result,mergeAppState(b,a))
  assert.deepEqual(result,mergeAppState(result,result))
})
test('deletions and chat reset survive stale device writes',()=>{
  const a=emptyState(),b=emptyState()
  a.diary.one={at:10,value:null}
  b.diary.one={at:10,value:story}
  b.chat.old={at:9,value:{role:'user',text:'old',created:9}}
  b.chat.new={at:12,value:{role:'model',text:'new',created:12}}
  a.chatCleared=10
  const result=mergeAppState(a,b)
  assert.equal(result.diary.one.value,null)
  assert.deepEqual(Object.keys(result.chat),['new'])
})
test('replace generates tombstones and validates boundary data',()=>{
  const a=emptyState(),b=emptyState()
  a.diary.one={at:10,value:story}
  b.profile={at:20,value:{...emptyProfile,name:'테스트'}}
  b.chat.keep={at:9,value:{role:'model',text:'테스트',created:9}}
  const result=mergeAppState(replaceState(a,b),a)
  assert.equal(result.diary.one.value,null)
  assert.equal(result.profile.value?.name,'테스트')
  assert.deepEqual(Object.keys(result.chat),['keep'])
  assert.ok(isAppState(result))
  assert.ok(!isAppState({...result,profile:{at:10,value:{...emptyProfile,photo:'https://example.test'}}}))
  assert.ok(!isAppState({...result,checks:{test:{at:-1,value:true}}}))
})
test('birth time accepts HH:mm, blank and legacy profiles',()=>{
  const profile={name:'테스트',due:'',birth:'',photo:''}
  const state={...emptyState(),profile:{at:1,value:profile}}
  assert.ok(isAppState(state))
  for(const birthTime of ['','00:00','09:05','23:59',undefined]){
    assert.ok(isAppState({...state,profile:{at:1,value:{...profile,birthTime}}}))
  }
  for(const birthTime of ['9:05','24:00','12:60','12:00:00','12:00\n',null,1200]){
    assert.equal(isAppState({...state,profile:{at:1,value:{...profile,birthTime}}}),false)
  }
})
test('profile merge preserves the newer birth time or an explicit clear',()=>{
  const legacy={...emptyState(),profile:{at:1,value:{name:'테스트',due:'',birth:'',photo:''}}}
  const updated={...emptyState(),profile:{at:2,value:{...legacy.profile.value,birthTime:'09:05'}}}
  const cleared={...emptyState(),profile:{at:3,value:{...updated.profile.value,birthTime:''}}}
  assert.deepEqual(mergeAppState(legacy,updated).profile,updated.profile)
  assert.deepEqual(mergeAppState(updated,legacy).profile,updated.profile)
  assert.deepEqual(mergeAppState(cleared,updated).profile,cleared.profile)
})
