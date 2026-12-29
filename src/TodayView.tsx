import { useEffect, useState, type ReactNode } from 'react'
import { ChevronRight, CloudSun, Mic, Plus, Syringe, Thermometer } from 'lucide-react'
import { CareForm, newDiaper, newFeeding } from './Care'
import { DayPicker } from './DayPicker'
import { GrowthCharts } from './GrowthCharts'
import { PumpSection } from './PumpSection'
import { estimateNextFeeding } from './lib/nextFeed'
import { groupBottleSessions } from './lib/bottleSessions'
import { dateInZone, describeCare, summarizeCare, type CareEntry } from './lib/care'
import { averageFeedingGap, babyDay, formatMinutes } from './lib/daily'
import { buildGlance, formatElapsedKo } from './lib/glance'
import { babyLeapAnchorIndex, phase, todayISO, windows } from './lib/leaps'
import { leaps } from './data/leaps'
import { defaultVaccineRegion, vaccineSchedules } from './data/vaccines'
import { localGet } from './lib/client'
import { babyVaccineAnchorIndex, daysUntilISO, expectedVaccineDate, stageCompletion } from './lib/vaccines'
import {
  deleteSleepEntry, deleteTempEntry, deleteTodoItem, liveEntries, saveSleepEntry, saveTempEntry, saveTodoItem, stopSleepTimers, type AppState, type Profile,
} from './lib/merge'
import { formatPumpAmount, parseLocalDateTimeInput, summarizePumpsHome, type PumpEntry, type PumpRecord } from './lib/pumps'
import { activeSleep, sleepDayBounds, sleepDurationMin, sleepLabels, sleepSchema, summarizeSleep, type SleepEntry } from './lib/sleeps'
import { todoSchema } from './lib/todos'
import { summarizeSolids } from './lib/solids'
import { describeTemp, feverAlert, liveTemps, type TempEntry } from './lib/temps'
import { focusFor, monthsOld, priorities, type Priority } from './lib/home'
import { HomeGuide, Horizon } from './HomeGuide'
import { FeverBlock, TempForm } from './Fever'
import { SleepMotionBadge } from './MotionArt'
import type { View } from './Shell'
import { toLocalDateTimeInputValue, type WeightEntry, type WeightRecord } from './lib/weights'
import { Modal } from './views'

type Props = {
  state: AppState; profile: Profile; now: Date; care: [string, CareEntry][]; pumps: PumpRecord[]; weights: WeightRecord[]
  change: (update: (state: AppState) => AppState) => void
  saveCare: (id: string, entry: CareEntry | null) => void
  savePump: (id: string, entry: PumpEntry) => void; removePump: (id: string) => void
  saveWeight: (id: string, entry: WeightEntry) => void; removeWeight: (id: string) => void
  voice: ReactNode; onboarding: ReactNode
  priority: Priority; openMeals: (date:string,add:boolean)=>void; actual: ReturnType<typeof phase>; openView: (view: View) => void
}

function SleepForm({entry, initial, onSave}: {entry?: SleepEntry; initial: Date; onSave: (value: SleepEntry) => void}) {
  const initialStart = toLocalDateTimeInputValue(entry ? new Date(entry.start) : initial)
  const initialEnd = entry?.end ? toLocalDateTimeInputValue(new Date(entry.end)) : ''
  const [error, setError] = useState(false)
  return <form className="form" onSubmit={event => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const startText = String(fields.get('start')), endText = String(fields.get('end'))
    const start = entry && startText === initialStart ? entry.start : parseLocalDateTimeInput(startText)?.toISOString()
    const end = entry && endText === initialEnd ? entry.end : parseLocalDateTimeInput(endText)?.toISOString()
    const result = sleepSchema.safeParse({
      start, end, kind: fields.get('kind'), note: String(fields.get('note')).trim() || undefined, source: entry?.source ?? 'app',
    })
    if (result.success && (!endText || end) && (entry && !entry.end || end) && start && Date.parse(start) <= Date.now()) onSave(result.data)
    else setError(true)
  }}>
    <label>수면 종류<select name="kind" defaultValue={entry?.kind ?? 'nap'}>
      <option value="nap">낮잠</option><option value="night">밤잠</option>
    </select></label>
    <label>시작<input name="start" type="datetime-local" required defaultValue={initialStart}/></label>
    <label>종료<input name="end" type="datetime-local" required={!entry || Boolean(entry.end)} defaultValue={initialEnd}/></label>
    <label>메모<input name="note" maxLength={2000} defaultValue={entry?.note}/></label>
    {error && <p role="alert" className="error">시작과 종료 시각을 확인해 주세요.</p>}
    <button className="primary">수면 저장</button>
  </form>
}

function TodayTodos({state, change}: Pick<Props, 'state' | 'change'>) {
  const [text, setText] = useState('')
  const items = liveEntries(state.todos ?? {}).sort(([, a], [, b]) => Number(a.done) - Number(b.done) || a.created - b.created)
  return <section className="today-todos today-card">
    <h2>오늘 할 일</h2>
    {items.map(([id, item]) => <div className="todo-row" key={id}>
      <button className="todo-check" aria-label={item.text} aria-pressed={item.done} onClick={() => change(current => {
        const value = current.todos?.[id]?.value
        return value ? saveTodoItem(current, id, {...value, done: !value.done}) : current
      })}>{item.done ? '✓' : ''}</button>
      <span className={item.done ? 'todo-done' : ''}>{item.text}</span>
      <button className="icon" aria-label={`${item.text} 삭제`} onClick={() => change(current => deleteTodoItem(current, id))}>×</button>
    </div>)}
    <form className="todo-add" onSubmit={event => {
      event.preventDefault()
      const parsed = todoSchema.safeParse({text, done: false, created: Date.now()})
      if (!parsed.success) return
      const id = crypto.randomUUID()
      change(current => saveTodoItem(current, id, parsed.data))
      setText('')
    }}>
      <input aria-label="새 할 일" placeholder="할 일 추가" maxLength={200} value={text} onChange={event => setText(event.target.value)}/>
      <button className="secondary" disabled={!text.trim()}>추가</button>
    </form>
  </section>
}

const quickTabs = ['수유', '기저귀', '수면', '체온·약', '유축', '몸무게·키'] as const
type Edit =
  | {kind: 'care'; entries: [string, CareEntry][]; which: number}
  | {kind: 'sleep'; id: string; entry: SleepEntry}
  | {kind: 'pump'; record: PumpRecord}
  | {kind: 'temp'; id: string; entry: TempEntry}

export function TodayView(props: Props) {
  const {state, profile, now, care, pumps, weights, change, saveCare, savePump, removePump, voice, onboarding, priority, actual, openView} = props
  const [selected, select] = useState<string | null>(null)
  const [quick, setQuick] = useState<(typeof quickTabs)[number] | null>(null)
  const [notice, setNotice] = useState('')
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [editing, edit] = useState<Edit | null>(null)
  const [removing, remove] = useState<{label: string; apply: () => void} | null>(null)
  const [sleepKind, setSleepKind] = useState<SleepEntry['kind']>('nap')
  const [tick, tickAt] = useState(() => new Date())
  const running = activeSleep(state.sleeps)
  const current = +tick > +now ? tick : now
  const today = todayISO(current)
  const day = selected ?? today
  const tickInterval = running ? 1000 : day === today ? 60_000 : null
  useEffect(() => {
    if (tickInterval === null) return
    const interval = setInterval(() => tickAt(new Date()), tickInterval)
    return () => clearInterval(interval)
  }, [tickInterval])
  const [from, to] = sleepDayBounds(day)
  const entries = care.map(([, value]) => value)
  const nextFeed = day === today ? estimateNextFeeding({entries, now: current, profile, weights}) : null
  const nowTimeLabel = current.toLocaleTimeString('ko-KR', {hour: 'numeric', minute: '2-digit'})
  const dayCare = entries.filter(entry => todayISO(new Date(entry.time)) === day)
  const dayNow = new Date(Math.min(to - 1, Math.max(from, +current)))
  const careSummary = summarizeCare(dayCare, dayNow)
  const sleepSummary = summarizeSleep(state.sleeps, current, undefined, day)
  const last = buildGlance(entries, current)
  const nightAndNaps = liveEntries(state.sleeps ?? {})
  const latestSleep = nightAndNaps.filter(([, entry]) => Date.parse(entry.start) <= +current)
    .sort(([, a], [, b]) => Date.parse(b.end ?? b.start) - Date.parse(a.end ?? a.start))[0]?.[1]
  const lastPump = summarizePumpsHome(pumps, current)
  const fever = feverAlert(state.temps, current)
  const dayTemps = liveTemps(state.temps).filter(({entry}) => todayISO(new Date(entry.time)) === day)
  const solidsDay = summarizeSolids(liveEntries(state.solids ?? {}).map(([, entry]) => entry).filter(entry => todayISO(new Date(entry.time)) === day))
  const bottleCount = careSummary.feedings - careSummary.breastCount
  const intake = [`젖병 ${Number(careSummary.totalMl.toFixed(1))}mL`, careSummary.breastCount ? `직수 ${careSummary.breastCount}회${careSummary.breastMinutes ? ' ' + careSummary.breastMinutes + '분' : ''}` : '']
    .filter(Boolean).join(' · ')
  const sleepSegment = sleepSummary.totalMin ? formatMinutes(sleepSummary.totalMin) : '—'
  const leap = leaps[babyLeapAnchorIndex(actual)]
  const vaccineToday = dateInZone(current, profile.timeZone)
  const savedRegion = localGet('oguai:vaccine-region')
  const region = savedRegion === 'us' || savedRegion === 'kr' ? savedRegion : defaultVaccineRegion(profile.timeZone)
  const vaccines = Object.fromEntries(liveEntries(state.vaccines ?? {}))
  const vaccineStage = vaccineSchedules[region][babyVaccineAnchorIndex(region, profile, vaccines, vaccineToday)]
  const vaccineDate = expectedVaccineDate(profile, vaccineStage.months)
  const vaccineDays = vaccineDate ? daysUntilISO(vaccineDate, vaccineToday) : null
  const { done: vaccineDone, total: vaccineTotal } = stageCompletion(vaccineStage, vaccines)
  const leapProgress = actual.index >= 0 && actual.age !== null ? (() => {
    const [a] = windows[actual.index], sunnyEnd = windows[actual.index + 1]?.[0] ?? windows[actual.index][1] + 5
    return Math.max(0, Math.min(1, (actual.age / 7 - a) / (sunnyEnd - a)))
  })() : 0
  const idOf = new Map(care.map(([id, value]) => [value, id]))
  const formatKo = (time: string) => new Date(time).toLocaleTimeString('ko-KR', {hour: 'numeric', minute: '2-digit'})
  const timeline = [
    ...groupBottleSessions(dayCare).map(session => ({
      key: idOf.get(session.entries[0])!, time: session.time, endTime: session.endTime,
      kind: session.entries[0].kind === 'feeding' ? 'feeding' : session.entries[0].diaperType === 'pee' ? 'pee' : 'poop',
      label: session.detail ?? describeCare(session.entries[0]),
      note: session.entries.map(item => item.note).filter(Boolean).join(' · '),
      open: () => edit({kind: 'care', entries: session.entries.map(entry => [idOf.get(entry)!, entry]), which: 0}),
    })),
    ...nightAndNaps.filter(([, entry]) =>
      Date.parse(entry.start) < to && (entry.end ? Date.parse(entry.end) > from : +current >= from),
    ).map(([id, entry]) => ({
      key: id, time: new Date(Math.max(from, Date.parse(entry.start))).toISOString(), kind: 'sleep',
      label: `${sleepLabels[entry.kind]} ${entry.end ? formatMinutes(sleepDurationMin(entry, current)) : '진행 중'}`,
      note: [Date.parse(entry.start) < from ? '전날부터' : '', entry.note].filter(Boolean).join(' · '),
      open: () => edit({kind: 'sleep', id, entry}),
    })),
    ...dayTemps.map(({id, entry}) => ({
      key: id, time: entry.time, kind: 'temp', label: describeTemp(entry), note: entry.note, open: () => edit({kind: 'temp', id, entry}),
    })),
    ...pumps.filter(({entry}) => todayISO(new Date(entry.time)) === day).map(record => ({
      key: record.id, time: record.entry.time, kind: 'pump', label: `유축 ${formatPumpAmount(record.entry.amountMl)}`,
      note: record.entry.note, open: () => edit({kind: 'pump', record}),
    })),
  ].sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
  const latest = [
    {kind: 'poop', label: '대변', item: last.lastStool},
    {kind: 'pee', label: '소변', item: last.lastPee},
    {kind: 'sleep', label: '수면', item: latestSleep ? {
      detail: sleepLabels[latestSleep.kind],
      elapsed: latestSleep.end ? formatElapsedKo(+current - Date.parse(latestSleep.end)) : '진행 중',
    } : null},
  ]
  const defaultTime = day === today ? undefined : new Date(day + 'T12:00:00').toISOString()

  function toggleSleep() {
    const timestamp = new Date()
    const start = timestamp.toISOString(), id = crypto.randomUUID()
    change(value => {
      if (running) return stopSleepTimers(value, new Date(Math.max(+timestamp, Date.parse(running.entry.start) + 1)), running.id)
      return activeSleep(value.sleeps) ? value : saveSleepEntry(value, id, {start, kind: sleepKind, source: 'app'})
    })
    tickAt(timestamp)
    setNotice(running ? '수면을 종료했어요.' : `${sleepLabels[sleepKind]}을 시작했어요.`)
    select(null)
    setQuick(null)
  }
  function instant(entry: CareEntry) {
    saveCare(crypto.randomUUID(), entry)
    setNotice(describeCare(entry) + ' 기록을 저장했어요.')
    select(null)
    setQuick(null)
  }
  function saveTemp(entry: TempEntry, id: string = crypto.randomUUID()) {
    change(currentState => saveTempEntry(currentState, id, entry))
    setNotice('체온·약 기록을 저장했어요.')
    select(todayISO(new Date(entry.time)))
    setQuick(null)
    edit(null)
  }
  function saveTimedSleep(value: SleepEntry, id: string = crypto.randomUUID()) {
    change(currentState => saveSleepEntry(currentState, id, value))
    select(todayISO(new Date(value.start)))
    setQuick(null)
    edit(null)
  }
  const timerSeconds = running ? Math.max(0, Math.floor((+current - Date.parse(running.entry.start)) / 1000)) : 0
  const timer = [Math.floor(timerSeconds / 3600), Math.floor(timerSeconds / 60) % 60, timerSeconds % 60].map(n => String(n).padStart(2, '0')).join(':')
  const currentCare = editing?.kind === 'care' ? editing.entries[editing.which] : null
  const age = monthsOld(profile.birth,current)
  const focus = focusFor(priority,age)
  const dayPumps = pumps.filter(({entry}) => todayISO(new Date(entry.time)) === day)
  const highlight = {
    feeding: intake,
    sleep: sleepSegment,
    diaper: `소변 ${careSummary.pee} · 대변 ${careSummary.poop}`,
    pump: dayPumps.some(({entry})=>entry.amountMl!==undefined) ? formatPumpAmount(dayPumps.reduce((sum,{entry})=>sum+(entry.amountMl??0),0)) : '—',
    temperature: timeline.find(item=>item.kind==='temp')?.label ?? '기록 없음',
    growth: '성장 곡선 보기',
    vaccines: vaccineStage.label + ' · ' + vaccineDone + '/' + vaccineTotal,
    solids: solidsDay.count + '회' + (solidsDay.measured ? ' · '+solidsDay.totalGrams+'g' : ''),
  }[focus]
  function openFocus() {
    if (focus==='solids') return props.openMeals(day,false)
    if (focus==='growth'||focus==='vaccines') return openView(focus)
    setQuick(({feeding:'수유',sleep:'수면',diaper:'기저귀',pump:'유축',temperature:'체온·약'} as const)[focus])
  }
  return <div className="today-view">
    {onboarding}
    {fever && <FeverBlock alert={fever} feedingText={intake} onAdd={() => setQuick('체온·약')}/>}
    <div className="today-heading spread">
      <DayPicker day={day} today={today} select={value => select(value === today ? null : value)}/>
      <button className="icon" aria-label="마이크" onClick={() => setVoiceOpen(true)}><Mic size={18}/></button>
    </div>
    <section className={`focus ${focus==='feeding'?'newborn':'growth'}`} aria-label={priorities[focus]+' 중심 요약'}>
      <button className="focus-action" onClick={openFocus}>
        <span>{priorities[focus]} {focus==='solids'||focus==='growth'||focus==='vaccines'?'보기':'기록'} <ChevronRight size={15}/></span>
        <Horizon/>
      </button>
      {focus!=='feeding' && <div className="priority-value" key={focus}>
        <strong>{highlight}</strong>
        {focus==='solids' && <small>{[...new Set(solidsDay.items.map(item=>item.name))].slice(0,3).join(', ') || '기록한 재료가 없어요'}</small>}
      </div>}
      <div className="focus-main">
        <p className="focus-label">{day === today ? '오늘' : '이 날'} 먹은 양</p>
        <p className="focus-total"><strong key={careSummary.totalMl}>{Number(careSummary.totalMl.toFixed(1))}</strong><span>mL</span></p>
        <p className="focus-sub">{bottleCount > 0 ? `젖병 ${bottleCount}회` : '젖병 0회'}{careSummary.breastCount > 0 && ` · 직수 ${careSummary.breastCount}회${careSummary.breastMinutes ? ' ' + careSummary.breastMinutes + '분' : ''}`}</p>
      </div>
      <div className="focus-since">
        <p>마지막 수유</p>
        <strong>{day === today ? last.lastFeeding?.elapsed ?? '—' : '—'}</strong>
        {day === today && last.lastFeeding && <>
          {last.lastFeeding.endTime && <small className="focus-since-range">{last.lastFeeding.time}~{last.lastFeeding.endTime}</small>}
          <small>{last.lastFeeding.detail}</small>
        </>}
      </div>
      <dl className="focus-facts">
        <div><dt>평균 텀</dt><dd>{formatMinutes(averageFeedingGap(dayCare))}</dd></div>
        <div><dt>기저귀</dt><dd><i className="event-dot pee"/><span className="sr-only">소변</span>{careSummary.pee} <i className="event-dot poop"/><span className="sr-only">대변</span>{careSummary.poop}</dd></div>
        <div><dt>수면</dt><dd><i className="event-dot sleep"/><span className="sr-only">수면</span>{sleepSegment}</dd></div>
      </dl>
    </section>
    {day===today && state.profile.value && <HomeGuide age={age} solids={focus==='solids'}/>}
    {state.profile.value && <div className="today-milestones">
      <button onClick={() => openView('leaps')}>
        <span className="milestone-label"><CloudSun size={16} aria-hidden="true"/> 성장 · 발달 <ChevronRight size={14} aria-hidden="true"/></span>
        <strong>도약 {leap.number} · {leap.title}</strong>
        <small>{actual.index < 0 ? actual.remaining === null ? '예정일 설정' : `첫 도약 D-${actual.remaining}`
          : actual.storm ? '까다로운 시기' : '맑은 시기'}</small>
        <progress aria-label="도약 진행" max={1} value={leapProgress}/>
      </button>
      <button onClick={() => openView('vaccines')}>
        <span className="milestone-label"><Syringe size={16} aria-hidden="true"/> 예방·검진 <ChevronRight size={14} aria-hidden="true"/></span>
        <strong>{vaccineStage.label}</strong>
        <small>{vaccineDays !== null && vaccineDays > 0 ? `D-${vaccineDays}` : `${vaccineDone}/${vaccineTotal}`}</small>
        <progress aria-label="이 시기 필수 접종 완료율" max={vaccineTotal} value={vaccineDone}/>
      </button>
    </div>}
    {day !== today && <p className="daily-help">원탭 기록은 현재 시각으로 저장돼요.</p>}
    <p className="record-status" role="status">{notice}</p>
    {running && <div className="active-sleep"><span className="active-sleep-lead"><SleepMotionBadge/><span>{sleepLabels[running.entry.kind]} <strong>{timer}</strong></span></span>
      <button onClick={toggleSleep}>종료</button></div>}
    <section className="today-card" aria-labelledby="today-care-heading">
      <div className="today-card-head">
        <h2 id="today-care-heading">돌봄 타임라인</h2>
        <span className="timeline-order-badge">최신순</span>
      </div>
      {(timeline.length > 0 || nextFeed) && <ol className="daily-timeline">
        {nextFeed && <>
          <li className={`timeline-forecast is-${nextFeed.status}`}>
            <button onClick={() => setQuick('수유')}>
              <time dateTime={new Date(nextFeed.targetMs).toISOString()}>{nextFeed.timeLabel}</time>
              <i className="forecast-dot" aria-hidden="true"/>
              <span className="forecast-copy">
                <strong>{nextFeed.headline}</strong>
                <span className="forecast-badge">{nextFeed.badge}</span>
                <small>{nextFeed.basis}</small>
                <small>{nextFeed.windowLabel} 사이 · 아기 신호 우선</small>
              </span>
            </button>
          </li>
          <li className="timeline-now-line" role="separator" aria-label="현재 시각 구분선">
            <i aria-hidden="true"/>
            <span>지금 · {nowTimeLabel}</span>
          </li>
        </>}
        {timeline.map(item => <li key={`${item.kind}-${item.key}`}>
          <button onClick={item.open}>
            <time dateTime={item.time}>{formatKo(item.time)}
              {'endTime' in item && typeof item.endTime === 'string' && <span className="timeline-end-time">~{formatKo(item.endTime)}</span>}
            </time>
            <i className={`event-dot ${item.kind}`}/><span><strong>{item.label}</strong>{item.note && <small>{item.note}</small>}</span>
          </button>
        </li>)}
      </ol>}
      {!timeline.length && <p className="empty">{day === today ? '오늘 기록이 아직 없어요.' : '이 날의 돌봄 기록이 없어요.'}</p>}
    </section>
    <section className="daily-last today-card"><h2>마지막 기록</h2><div className="daily-last-grid">{latest.map(({label, kind, item}) =>
      <div key={kind}><small><i className={`event-dot ${kind}`}/> {label}</small><strong>{item?.elapsed ?? '—'}</strong>
        {item && <small>{item.detail}</small>}</div>)}</div>
      {lastPump.latest && <p className="daily-help"><i className="event-dot pump"/> 유축 {lastPump.latest.elapsed}
        {lastPump.next && <> · 다음 유축 {lastPump.next.dateLabel ? lastPump.next.dateLabel + ' ' : ''}{lastPump.next.timeText}</>}</p>}
    </section>
    <TodayTodos state={state} change={change}/>
    <button className="daily-fab" aria-label={focus==='solids'?'이유식 추가':'빠른 기록'} onClick={() => {
      if (focus==='solids') props.openMeals(day,true)
      else if (focus==='growth') setQuick('몸무게·키')
      else if (focus==='vaccines') setQuick('수유')
      else openFocus()
    }}><Plus size={26}/></button>

    {quick && <Modal title="빠른 기록" close={() => setQuick(null)}>
      <div className="quick-actions">
        <button className="secondary" onClick={() => instant(newDiaper())}>소변 바로 기록</button>
        <button className="secondary" onClick={toggleSleep}>{running ? '수면 종료' : '수면 시작'}</button>
        <button className="secondary" onClick={() => instant({...newFeeding(), amountMl: 60})}>분유 60mL</button>
        <button className="secondary" onClick={() => setQuick('체온·약')}><Thermometer size={15}/> 체온 체크</button>
      </div>
      <div className="compact-segments quick-tabs" role="group" aria-label="기록 종류">{quickTabs.map(tab =>
        <button key={tab} aria-pressed={quick === tab} onClick={() => setQuick(tab)}>{tab}</button>)}</div>
      {(quick === '수유' || quick === '기저귀') && <CareForm key={quick} initial={quick === '수유' ? newFeeding() : newDiaper()}
        defaultTime={defaultTime} onSave={entry => {saveCare(crypto.randomUUID(), entry); select(todayISO(new Date(entry.time))); setQuick(null)}}/>}
      {quick === '수면' && <div className="stack">
        <div className="button-row">
          {(['nap', 'night'] as const).map(kind => <button key={kind} className="secondary" aria-pressed={sleepKind === kind}
            onClick={() => setSleepKind(kind)}>{sleepLabels[kind]}</button>)}
          <button className="primary" onClick={toggleSleep}>{running ? '수면 종료' : `${sleepLabels[sleepKind]} 타이머 시작`}</button>
        </div>
        <details className="extras"><summary>시작·종료 시각 직접 입력</summary>
          <SleepForm initial={defaultTime ? new Date(defaultTime) : current} onSave={saveTimedSleep}/>
        </details>
      </div>}
      {quick === '체온·약' && <TempForm key="temp" defaultTime={defaultTime} onSave={entry => saveTemp(entry)}/>}
      {quick === '유축' && <PumpSection variant="care" pumps={pumps} now={current} onSavePump={savePump} onDeletePump={removePump}/>}
      {quick === '몸무게·키' && <GrowthCharts {...props} compact/>}
    </Modal>}
    {voiceOpen && <Modal title="음성 메모" close={() => setVoiceOpen(false)}>{voice}</Modal>}
    {editing && <Modal title="기록 상세" close={() => edit(null)}>
      {editing.kind === 'care' && currentCare && <>
        {editing.entries.length > 1 && <div className="compact-segments" aria-label="혼합 수유 구성">
          {editing.entries.map(([id, entry], index) => <button key={id} aria-pressed={editing.which === index}
            onClick={() => edit({...editing, which: index})}>{describeCare(entry)}</button>)}
        </div>}
        <CareForm key={currentCare[0]} initial={currentCare[1]} editing onSave={entry => {saveCare(currentCare[0], entry); edit(null)}}/>
        <button className="secondary daily-delete" onClick={() => remove({label: describeCare(currentCare[1]), apply: () => saveCare(currentCare[0], null)})}>삭제</button>
      </>}
      {editing.kind === 'sleep' && <>
        <SleepForm initial={current} entry={editing.entry} onSave={entry => saveTimedSleep(entry, editing.id)}/>
        <button className="secondary daily-delete" onClick={() => remove({label: sleepLabels[editing.entry.kind],
          apply: () => change(value => deleteSleepEntry(value, editing.id))})}>삭제</button>
      </>}
      {editing.kind === 'temp' && <>
        <TempForm entry={editing.entry} onSave={entry => saveTemp(entry, editing.id)}/>
        <button className="secondary daily-delete" onClick={() => remove({label: '체온·약', apply: () => change(value => deleteTempEntry(value, editing.id))})}>삭제</button>
      </>}
      {editing.kind === 'pump' && <PumpSection variant="care" pumps={[editing.record]} now={current}
        onSavePump={savePump} onDeletePump={id => {removePump(id);edit(null)}}/>}
    </Modal>}
    {removing && <Modal title={`${removing.label} 기록을 삭제할까요?`} close={() => remove(null)}>
      <div className="button-row"><button className="secondary" onClick={() => remove(null)}>취소</button>
        <button className="primary" onClick={() => {removing.apply();remove(null);edit(null)}}>삭제</button></div>
    </Modal>}
  </div>
}
