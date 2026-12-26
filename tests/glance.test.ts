import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { CareEntry } from '../src/lib/care'
import { buildGlance } from '../src/lib/glance'

function localIso(year: number, month: number, day: number, hour: number, minute: number, second = 0): string {
  const d = new Date(year, month - 1, day, hour, minute, second)
  const pad = (n: number) => String(n).padStart(2, '0')
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const abs = Math.abs(off)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

describe('buildGlance', () => {
  it('returns empty state when no entries exist', () => {
    const now = new Date(2026, 11, 13, 14, 0, 0)
    assert.deepEqual(buildGlance([], now), {
      lastFeeding: null,
      lastStool: null,
      lastPee: null,
      today: [],
    })
  })

  it('finds the latest feeding, stool and pee independently across dates', () => {
    const now = new Date(2026, 11, 13, 10, 30, 0)
    const entries: CareEntry[] = [
      { kind: 'feeding', method: 'formula', amountMl: 110, time: localIso(2026, 12, 10, 8, 5), note: '메모 숨김' },
      { kind: 'diaper', diaperType: 'poop', color: 'brown', time: localIso(2026, 12, 12, 23, 15) },
      { kind: 'diaper', diaperType: 'pee', time: localIso(2026, 12, 13, 9, 45) },
    ]
    const res = buildGlance(entries, now)

    assert.equal(res.lastFeeding?.time, '08:05')
    assert.equal(res.lastFeeding?.dateLabel, '12월 10일')
    assert.equal(res.lastFeeding?.elapsed, '3일 전')
    assert.equal(res.lastFeeding?.detail, '분유 110mL')

    assert.equal(res.lastStool?.time, '23:15')
    assert.equal(res.lastStool?.dateLabel, '어제')
    assert.equal(res.lastStool?.elapsed, '11시간 15분 전')
    assert.equal(res.lastStool?.detail, '갈색')

    assert.equal(res.lastPee?.time, '09:45')
    assert.equal(res.lastPee?.elapsed, '45분 전')
    assert.equal(res.lastPee?.detail, '소변 기저귀')
    assert.deepEqual(res.today.map(item => [item.kind, item.category, item.detail]), [
      ['pee', '소변', '기저귀'],
    ])
  })

  it('counts both as stool with 대변+소변, skips future entries, sorts newest first, and keeps duplicates', () => {
    const now = new Date(2026, 11, 13, 15, 0, 0)
    const entries: CareEntry[] = [
      { kind: 'feeding', method: 'breast_left', durationMin: 12, time: localIso(2026, 12, 13, 9, 5) },
      { kind: 'diaper', diaperType: 'both', color: 'yellow', time: localIso(2026, 12, 13, 14, 40), note: '특이사항' },
      { kind: 'diaper', diaperType: 'both', color: 'yellow', time: localIso(2026, 12, 13, 14, 40) },
      { kind: 'diaper', diaperType: 'pee', time: localIso(2026, 12, 13, 14, 50) },
      { kind: 'feeding', method: 'pumped', amountMl: 90, time: localIso(2026, 12, 13, 14, 59, 40) },
      { kind: 'feeding', method: 'formula', amountMl: 140, time: localIso(2026, 12, 13, 16, 0) },
      { kind: 'diaper', diaperType: 'poop', time: localIso(2026, 12, 13, 15, 5) },
    ]

    const res = buildGlance(entries, now)

    assert.equal(res.lastFeeding?.time, '14:59')
    assert.equal(res.lastFeeding?.dateLabel, undefined)
    assert.equal(res.lastFeeding?.elapsed, '방금 전')
    assert.equal(res.lastFeeding?.detail, '유축유 90mL')

    assert.equal(res.lastStool?.time, '14:40')
    assert.equal(res.lastStool?.elapsed, '20분 전')
    assert.equal(res.lastStool?.detail, '대변+소변 · 노란색')

    assert.equal(res.today.length, 5)
    assert.deepEqual(
      res.today.map(item => [item.time, item.category, item.detail]),
      [
        ['14:59', '수유', '유축유 90mL'],
        ['14:50', '소변', '기저귀'],
        ['14:40', '대변', '대변+소변 · 노란색'],
        ['14:40', '대변', '대변+소변 · 노란색'],
        ['09:05', '수유', '모유 좌 12분'],
      ],
    )
  })

  it('uses a previous-day combination diaper for last pee and ignores future pee', () => {
    const entries: CareEntry[] = [
      { kind: 'diaper', diaperType: 'both', time: localIso(2026, 12, 12, 23, 5) },
      { kind: 'diaper', diaperType: 'poop', time: localIso(2026, 12, 13, 0, 10) },
      { kind: 'diaper', diaperType: 'pee', time: localIso(2026, 12, 13, 2, 0) },
    ]
    const res = buildGlance(entries, new Date(2026, 11, 13, 1, 20))
    assert.equal(res.lastPee?.entry, entries[0])
    assert.equal(res.lastPee?.dateLabel, '어제')
    assert.equal(res.lastPee?.elapsed, '2시간 15분 전')
    assert.equal(res.lastStool?.entry, entries[1])
    assert.equal(res.today.length, 1)
  })
})

describe('mixed bottle in latest care', () => {
  const now = new Date(2026, 11, 19, 11, 15)
  const formula: CareEntry = {kind:'feeding',method:'formula',amountMl:47,time:localIso(2026,12,19,10,30,20)}
  const expressed: CareEntry = {kind:'feeding',method:'pumped',amountMl:23,time:localIso(2026,12,19,10,30,5)}
  it('sums the paired consumed amounts without rewriting the entries', () => {
    const result = buildGlance([formula, expressed], now)
    assert.equal(result.lastFeeding?.detail, '혼합 수유 70mL · 분유 47mL + 유축유 23mL')
    assert.equal(result.lastFeeding?.time, '10:30')
    assert.equal(result.today.length, 2)
  })
  it('does not pair different minutes or ambiguous matches', () => {
    const later = {...formula,time:localIso(2026,12,19,10,31)}
    assert.equal(buildGlance([later,expressed],now).lastFeeding?.detail,'분유 47mL')
    assert.equal(buildGlance([formula,expressed,{...expressed}],now).lastFeeding?.detail,'분유 47mL')
  })
  it('marks a missing component instead of claiming a full total', () => {
    assert.match(buildGlance([formula,{...expressed,amountMl:undefined}],now).lastFeeding!.detail,/부분|미입력/)
  })
})

it('shows the latest component end for a mixed bottle and keeps each row start', () => {
  const time=localIso(2026,12,13,9,40)
  const entries: CareEntry[]=[
    {kind:'feeding',method:'formula',time,endTime:localIso(2026,12,13,9,55)},
    {kind:'feeding',method:'pumped',time:localIso(2026,12,13,9,40,20),durationMin:8},
    {kind:'feeding',method:'formula',time:localIso(2026,12,13,7,30)},
  ]
  const glance=buildGlance(entries,new Date(2026,11,13,10))
  assert.equal(glance.lastFeeding?.time,'09:40')
  assert.equal(glance.lastFeeding?.endTime,'09:55')
  assert.deepEqual(glance.today.map(item=>[item.time,item.endTime]),[
    ['09:40','09:48'],['09:40','09:55'],['07:30',undefined],
  ])
  assert.equal(Object.hasOwn(glance.today[2],'endTime'),false)
})
