import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monthsOld, focusFor, readHome, starts, priorities, palettes } from '../src/lib/home.ts'

test('calendar months, month ends and missing birthdays',()=>{
  const now = new Date(2025,1,28,12)
  assert.equal(monthsOld('2024-08-31',now),6)
  assert.equal(monthsOld('2024-09-01',now),5)
  for (const date of ['', '2025-02-30','2026-02-28']) assert.equal(monthsOld(date,now),null)
})
test('automatic display is independent of manual focus',()=>{
  for(const age of [null,0,3,5]) assert.equal(focusFor('auto',age),'feeding')
  for(const age of [6,11]) assert.equal(focusFor('auto',age),'solids')
  assert.equal(focusFor('auto',12),'growth')
  assert.equal(focusFor('solids',0),'solids')
  assert.equal(focusFor('diaper',10),'diaper')
})
test('restore independent settings and migrate old choices',()=>{
  for(const start of starts) for(const priority of Object.keys(priorities)) for(const palette of Object.keys(palettes))
    assert.deepEqual(readHome(start,priority,palette,'growth'),{start,priority,palette})
  assert.deepEqual(readHome('bad','constructor','bad',''),{start:'today',priority:'auto',palette:'peach'})
  assert.equal(readHome('','','','growth').priority,'solids')
  assert.equal(readHome('','','','newborn').priority,'feeding')
})
