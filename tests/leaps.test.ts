import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addDays,babyLeapAnchorIndex,daysBetween,leapDates,phase,todayISO,validDate,windows } from '../src/lib/leaps'
import { categories,leaps } from '../src/data/leaps'
const due='2024-02-25'
test('calendar math survives leap day and DST',()=>{
  assert.equal(addDays(due,4),'2024-02-29')
  assert.equal(daysBetween('2024-03-09','2024-03-11'),2)
  assert.equal(validDate('2024-02-30'),false)
  assert.equal(phase('').age,null)
  const local=new Date(2025,0,2,0,30)
  assert.equal(todayISO(local),'2025-01-02')
})
test('all storm boundaries round to the first applicable local day',()=>{
  assert.deepEqual(phase(due,addDays(due,-2)),{age:-2,index:-1,storm:false,remaining:34})
  windows.forEach(([a,b],i)=>{
    const [start,end]=leapDates(due,i)
    assert.equal(daysBetween(due,start),Math.ceil(a*7))
    assert.equal(daysBetween(due,end),Math.ceil(b*7))
    assert.equal(phase(due,addDays(start,-1)).index,i-1)
    assert.equal(phase(due,start).storm,true)
    assert.equal(phase(due,addDays(end,-1)).storm,true)
    assert.equal(phase(due,end).storm,false)
  })
  assert.equal(phase(due,leapDates(due,9)[1]).remaining,null)
})
test('ten original content sets cover the four skill categories and valid play links',()=>{
  assert.equal(leaps.length,10)
  for(const leap of leaps) {
    assert.equal(leap.signs.length,5)
    assert.equal(leap.skills.length,9)
    assert.equal(leap.plays.length,5)
    assert.deepEqual([...new Set(leap.skills.map(s=>s.category))],categories)
    assert.ok(leap.skills.every(s=>leap.plays[s.play]?.tip))
  }
})

test('registered baby anchors to the first leap until an actual leap starts', () => {
  assert.equal(babyLeapAnchorIndex(phase('', due)), 0)
  assert.equal(babyLeapAnchorIndex(phase(due, addDays(due, -1))), 0)
  assert.equal(babyLeapAnchorIndex(phase(due, addDays(due, 31))), 0)
  windows.forEach((_, index) => {
    const [start, end] = leapDates(due, index)
    assert.equal(babyLeapAnchorIndex(phase(due, start)), index)
    assert.equal(babyLeapAnchorIndex(phase(due, end)), index)
  })
})

test('all ten leaps have a picture-book image path and Korean scene copy', () => {
  assert.equal(leaps.length, 10)
  leaps.forEach((leap, index) => {
    assert.equal(leap.image, `/leaps/leap-${String(index + 1).padStart(2, '0')}.webp`)
    assert.ok(leap.sceneAlt.trim())
    assert.ok(leap.storyCaption.trim())
  })
})
