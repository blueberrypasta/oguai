import { useState } from 'react'
import { DayPicker } from './DayPicker'
import { averageFeedingGap, babyDay, formatMinutes } from './lib/daily'
import { groupBottleSessions } from './lib/bottleSessions'
import { todayISO } from './lib/leaps'
import { liveEntries, type AppState, type Profile } from './lib/merge'
import { sleepDayBounds, sleepIntervals, summarizeSleep } from './lib/sleeps'
import './pattern-clock.css'

const point = (minute: number, radius: number) => {
  const angle = minute / 1440 * Math.PI * 2
  return {x: 140 + Math.sin(angle) * radius, y: 140 - Math.cos(angle) * radius}
}
const dialMinute = (ms: number) => {
  const date = new Date(ms)
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60
}

export function PatternClock({state, profile, now}: {state: AppState; profile: Profile; now: Date}) {
  const today = todayISO(now)
  const [selected, select] = useState<string | null>(null)
  const day = selected ?? today
  const [from, to] = sleepDayBounds(day)
  const through = Math.min(to, +now)
  const inDay = (time: string) => Date.parse(time) >= from && Date.parse(time) < to && Date.parse(time) <= +now
  const care = liveEntries(state.care ?? {}).map(([, entry]) => entry).filter(entry => inDay(entry.time))
  const pumps = liveEntries(state.pumps ?? {}).filter(([, entry]) => inDay(entry.time))
  const summary = summarizeSleep(state.sleeps, now, undefined, day)
  const ranges = sleepIntervals(liveEntries(state.sleeps ?? {}).map(([, entry]) => entry), from, through)
  // Project elapsed intervals onto wall-clock minutes, including repeated hours on DST days.
  const asleep = new Uint8Array(1440)
  for (const range of ranges) {
    for (let ms = Math.floor(range.start / 60000) * 60000; ms < range.end; ms += 60000) asleep[Math.floor(dialMinute(ms))] = 1
  }
  const arcs: {start: number; length: number}[] = []
  for (let minute = 0; minute < asleep.length; minute++) {
    if (!asleep[minute]) continue
    if (minute === 0 || !asleep[minute - 1]) arcs.push({start: minute, length: 1})
    else arcs[arcs.length - 1].length++
  }
  return <section className="pattern-clock list-card" aria-label="24시간 패턴">
    <div className="spread"><h2>24시간 패턴</h2></div>
    <DayPicker day={day} today={today} select={date => select(date === today ? null : date)}/>
    <div className="pattern-summary">
      {[['총 수면', summary.totalMin], ['깨어있는 시간', summary.awakeMin], ['평균 수유 텀', averageFeedingGap(care)]].map(([label, value]) =>
        <div key={label}><small>{label}</small><strong>{formatMinutes(value as number | null)}</strong></div>)}
    </div>
    <svg viewBox="0 0 280 280" role="img" aria-label={`${day} 수면과 돌봄 기록 시계`}>
      <circle cx="140" cy="140" r="88" fill="none" stroke="var(--pill)" strokeWidth="30"/>
      {[0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22].map(hour => {
        const {x, y} = point(hour * 60, 119)
        return <text key={hour} x={x} y={y} dominantBaseline="central" textAnchor="middle">{hour}</text>
      })}
      {arcs.map(({start, length}) => <circle key={start} cx="140" cy="140" r="88" pathLength="1440" fill="none"
        stroke="var(--sleep)" strokeWidth="24" strokeDasharray={`${length} ${1440 - length}`} strokeDashoffset={-start} transform="rotate(-90 140 140)"/>)}
      {groupBottleSessions(care.filter(entry => entry.kind === 'feeding')).map((session, index) => {
        const angle = dialMinute(Date.parse(session.time))
        const a = point(angle, 73), b = point(angle, 102)
        return <line key={index} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--feeding)" strokeWidth="3"><title>{session.detail ?? '수유'}</title></line>
      })}
      {care.flatMap((entry, index) => entry.kind === 'diaper' ? [
        ...(entry.diaperType !== 'poop' ? [{index, time: entry.time, kind: 'pee', radius: 78}] : []),
        ...(entry.diaperType !== 'pee' ? [{index, time: entry.time, kind: 'poop', radius: 91}] : []),
      ] : []).map(({index, time, kind, radius}) => {
        const {x, y} = point(dialMinute(Date.parse(time)), radius)
        return <circle key={`${index}-${kind}`} cx={x} cy={y} r="3.5" fill={`var(--${kind})`}/>
      })}
      {pumps.map(([id, entry]) => {
        const {x, y} = point(dialMinute(Date.parse(entry.time)), 101)
        return <circle key={id} cx={x} cy={y} r="4" fill="var(--pump)"/>
      })}
      <text className="clock-center" x="140" y="140" dominantBaseline="central" textAnchor="middle">{babyDay(profile, day) ?? day.slice(5).replace('-', '.')}</text>
    </svg>
    <div className="clock-legend">{[['sleep', '수면'], ['feeding', '수유'], ['pee', '소변'], ['poop', '대변'], ['pump', '유축']].map(([kind, label]) =>
      <span key={kind}><i className={`event-dot ${kind}`}/>{label}</span>)}</div>
  </section>
}
