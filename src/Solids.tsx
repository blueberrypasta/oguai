import { HomeGuide } from './HomeGuide'
import { monthsOld } from './lib/home'
import { useState } from 'react'
import { addDays, todayISO } from './lib/leaps'
import { deleteFoodStockItem, deleteSolidEntry, liveEntries, saveFoodStockItem, saveSolidEntry, type AppState } from './lib/merge'
import { parseLocalDateTimeInput } from './lib/pumps'
import { foodStockSchema, reactionLabels, reactions, solidSchema, summarizeSolids, type FoodStockItem, type SolidEntry } from './lib/solids'
import { toLocalDateTimeInputValue } from './lib/weights'
import { Modal } from './views'
import './solids.css'

type Ingredient = SolidEntry['items'][number]
const freshItem = (): Ingredient => ({name: ''})
const clock = (time: string) => new Date(time).toLocaleTimeString('ko-KR', {hour: 'numeric', minute: '2-digit'})

function StockForm({entry, save}: {entry?: FoodStockItem; save: (value: FoodStockItem) => void}) {
  const [error, setError] = useState(false)
  return <form className="form" onSubmit={event => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const parsed = foodStockSchema.safeParse({
      name: data.get('name'), unitGrams: Number(data.get('grams')), count: Number(data.get('count')), note: data.get('note'),
    })
    if (parsed.success) save(parsed.data)
    else setError(true)
  }}>
    <label>재료 이름<input name="name" maxLength={80} required defaultValue={entry?.name}/></label>
    <label>한 개 무게 (g)<input name="grams" type="number" min="0.1" max="2000" step="any" required defaultValue={entry?.unitGrams}/></label>
    <label>보관 수량<input name="count" type="number" min="0" max="9999" required defaultValue={entry?.count ?? 1}/></label>
    <label>메모<input name="note" maxLength={2000} defaultValue={entry?.note}/></label>
    {error && <p className="error" role="alert">이름, 무게와 수량을 확인해 주세요.</p>}
    <button className="primary">보관함에 저장</button>
  </form>
}

function SolidForm({entry, day, now, save}: {entry?: SolidEntry; day: string; now: Date; save: (value: SolidEntry) => void}) {
  const [items, setItems] = useState(entry?.items ?? [freshItem()])
  const [error, setError] = useState(false)
  const initialTime = entry ? toLocalDateTimeInputValue(new Date(entry.time)) :
    day === todayISO(now) ? toLocalDateTimeInputValue(now) : day + 'T12:00'
  const patch = (index: number, changes: Partial<Ingredient>) =>
    setItems(current => current.map((item, i) => i === index ? {...item, ...changes} : item))
  return <form className="form" onSubmit={event => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const time = String(data.get('time'))
    const parsed = solidSchema.safeParse({
      time: entry && time === initialTime ? entry.time : parseLocalDateTimeInput(time)?.toISOString(),
      items, note: data.get('note'),
    })
    if (parsed.success) save(parsed.data)
    else setError(true)
  }}>
    <label>먹은 시각<input type="datetime-local" name="time" required defaultValue={initialTime}/></label>
    {items.map((item, i) => <fieldset className="solid-ingredient form" key={i}><legend>재료 {i + 1}</legend>
      <label>이름<input value={item.name} required maxLength={80} onChange={event => patch(i, {name: event.target.value})}/></label>
      <label>무게 (g)<input type="number" min=".1" max="2000" step="any" value={item.grams ?? ''}
        onChange={event => patch(i, {grams: event.target.value === '' ? undefined : event.target.valueAsNumber})}/></label>
      <label className="spread toggle-label">처음 먹어요<input type="checkbox" checked={item.firstTry ?? false}
        onChange={event => patch(i, {firstTry: event.target.checked})}/></label>
      <label>반응<select value={item.reaction ?? 'none'} onChange={event => patch(i, {reaction: event.target.value as Ingredient['reaction']})}>
        {reactions.map(reaction => <option key={reaction} value={reaction}>{reactionLabels[reaction]}</option>)}
      </select></label>
      {items.length > 1 && <button type="button" className="secondary" onClick={() => setItems(current => current.filter((_, index) => i !== index))}>재료 빼기</button>}
    </fieldset>)}
    <button className="secondary" type="button" disabled={items.length >= 30} onClick={() => setItems([...items, freshItem()])}>재료 추가</button>
    <label>메모<input name="note" defaultValue={entry?.note} maxLength={2000}/></label>
    {error && <p role="alert" className="error">시각과 재료를 확인해 주세요.</p>}
    <button className="primary">이유식 저장</button>
  </form>
}

export function Solids({state, now, change, initial}: {initial?: {date:string;add:boolean}|null; state: AppState; now: Date; change: (update: (current: AppState) => AppState) => void}) {
  const today = todayISO(now)
  const [picked, pick] = useState<string | null>(initial && initial.date!==today ? initial.date : null)
  const day = picked ?? today
  const [calendarAnchor, setCalendarAnchor] = useState<string | null>(initial && initial.date!==today ? initial.date : null)
  const anchor = calendarAnchor ?? today
  const [stock, setStock] = useState<{id: string; entry?: FoodStockItem} | null>(null)
  const [meal, setMeal] = useState<{id: string; entry?: SolidEntry} | null>(()=>initial?.add ? {id:crypto.randomUUID()} : null)
  const [consume, setConsume] = useState<string | null>(null)
  const [deletion, setDeletion] = useState<{id: string; kind: 'stock' | 'meal'} | null>(null)
  const [notice, setNotice] = useState('')
  const entries = liveEntries(state.solids ?? {})
  const recordsOn = (date: string) => entries.filter(([, item]) => todayISO(new Date(item.time)) === date)
    .sort(([, a], [, b]) => Date.parse(a.time) - Date.parse(b.time))
  const weekday = new Date(anchor + 'T12:00:00').getDay()
  const first = addDays(anchor, -weekday - 7)
  function adjust(id: string, delta: number, log = false) {
    const now = new Date(), mealId = crypto.randomUUID()
    let changed = false
    change(current => {
      const item = current.foodStock?.[id]?.value
      if (!item || item.count + delta < 0 || item.count + delta > 9999) return current
      const next = saveFoodStockItem(current, id, {...item, count: item.count + delta})
      if (next === current) return current
      const withMeal = log ? saveSolidEntry(next, mealId, {
        time: now.toISOString(), items: [{name: item.name, grams: item.unitGrams}],
      }) : next
      if (log && withMeal === next) return current
      changed = true
      return withMeal
    })
    setNotice(changed ? (log ? '보관함 수량과 이유식 기록을 저장했어요.' : '보관함 수량을 변경했어요.') : '보관함 수량을 확인해 주세요.')
    if (changed && log) {pick(todayISO(now)); setCalendarAnchor(null)}
    setConsume(null)
  }
  return <div className="stack solids">
    <div className="spread"><h1>이유식</h1><button className="primary" onClick={()=>setMeal({id:crypto.randomUUID()})}>{day===today?'오늘':day.slice(5)} 기록 추가</button></div>
    <HomeGuide solids age={monthsOld(state.profile.value?.birth ?? '',now)}/>
    <section className="stack"><h2>보관함</h2>
      <div className="stock-strip" aria-label="이유식 보관함">
        <button className="stock-card secondary" onClick={() => setStock({id: crypto.randomUUID()})}>＋ 추가</button>
        {liveEntries(state.foodStock ?? {}).map(([id, item]) => <article className="stock-card" key={id}>
          <strong>{item.name}</strong><small>{item.unitGrams}g × {item.count}</small>
          {item.note && <small>{item.note}</small>}
          <div className="stock-actions"><button className="secondary" aria-label={`${item.name} 하나 차감`} disabled={!item.count} onClick={() => setConsume(id)}>−1</button>
            <button className="secondary" aria-label={`${item.name} 하나 추가`} disabled={item.count >= 9999} onClick={() => adjust(id, 1)}>＋1</button></div>
          <div className="stock-actions"><button className="secondary" onClick={() => setStock({id, entry: item})}>수정</button>
            <button className="secondary" onClick={() => setDeletion({id, kind: 'stock'})}>삭제</button></div>
        </article>)}
      </div>
      {notice && <p role="status">{notice}</p>}
    </section>
    <section aria-label="이유식 2주 달력" className="stack">
      <div className="spread"><button className="secondary" aria-label="이전 2주" onClick={() => {const next = addDays(anchor, -14); setCalendarAnchor(next); pick(next)}}>‹</button>
        <strong>{first.slice(5).replace('-', '.')} ~ {addDays(first, 13).slice(5).replace('-', '.')}</strong>
        <button className="secondary" aria-label="다음 2주" onClick={() => {const next = addDays(anchor, 14); setCalendarAnchor(next); pick(next)}}>›</button>
        {day !== today && <button className="secondary" onClick={() => {pick(null); setCalendarAnchor(null)}}>오늘</button>}</div>
      <div className="solid-calendar">
        {['일', '월', '화', '수', '목', '금', '토'].map(label => <small key={label}>{label}</small>)}
        {Array.from({length: 14}, (_, offset) => {
          const date = addDays(first, offset)
          const summary = summarizeSolids(recordsOn(date).map(([, entry]) => entry))
          return <button className="solid-day" key={date} aria-pressed={day === date}
            aria-label={`${date}, ${summary.count}회${summary.measured ? ', ' + summary.totalGrams + '그램' : ''}`} onClick={() => pick(date)}>
            <strong>{Number(date.slice(8))}</strong>
            {summary.count > 0 && <small>{summary.count}회{summary.measured > 0 && <> <span>{summary.totalGrams}g</span></>}</small>}
            {summary.items.slice(0, 3).map((item, index) => <small className={`ingredient-badge ${item.reaction && item.reaction !== 'none' ? 'reacted' : ''}`}
              key={index} title={`${item.name}${item.reaction ? ' · ' + reactionLabels[item.reaction] : ''}`}>{Array.from(item.name)[0]}{item.firstTry ? '·' : ''}{item.grams ?? ''}</small>)}
            {summary.items.length > 3 && <small>＋{summary.items.length - 3}</small>}
          </button>
        })}
      </div>
    </section>
    <section className="stack"><div className="spread"><h2>{day.slice(5).replace('-', '.')} 기록</h2>
      <button className="secondary" onClick={() => setMeal({id: crypto.randomUUID()})}>이유식 추가</button></div>
      {!recordsOn(day).length && <p className="empty">이 날의 이유식 기록이 없어요.</p>}
      {recordsOn(day).map(([id, entry]) => <article className="list-card" key={id}>
        <div className="spread"><strong>{clock(entry.time)}</strong><div className="button-row">
          <button className="secondary" onClick={() => setMeal({id, entry})}>수정</button>
          <button className="secondary" onClick={() => setDeletion({id, kind: 'meal'})}>삭제</button>
        </div></div>
        {entry.items.map((item, index) => <p key={index}>{item.name}{item.grams !== undefined && ` ${item.grams}g`}
          {item.firstTry && ' · 처음'}{item.reaction && item.reaction !== 'none' && <strong className="ingredient-badge reacted"> {reactionLabels[item.reaction]}</strong>}</p>)}
        {entry.note && <small>{entry.note}</small>}
      </article>)}
    </section>
    {stock && <Modal title={stock.entry ? '보관 재료 수정' : '보관 재료 추가'} close={() => setStock(null)}>
      <StockForm entry={stock.entry} save={entry => {change(current => saveFoodStockItem(current, stock.id, entry)); setStock(null)}}/>
    </Modal>}
    {meal && <Modal title={meal.entry ? '이유식 수정' : '이유식 기록'} close={() => setMeal(null)}>
      <SolidForm entry={meal.entry} day={day} now={now} save={entry => {
        change(current => saveSolidEntry(current, meal.id, entry))
        const date = todayISO(new Date(entry.time))
        pick(date)
        if (date < first || date > addDays(first, 13)) setCalendarAnchor(date)
        setMeal(null)
      }}/>
    </Modal>}
    {consume && <Modal title="보관함에서 1개 사용" close={() => setConsume(null)}><div className="button-row">
      <button className="secondary" onClick={() => adjust(consume, -1)}>수량만 줄이기</button>
      <button className="primary" onClick={() => adjust(consume, -1, true)}>차감하고 기록</button>
    </div></Modal>}
    {deletion && <Modal title="이 기록을 삭제할까요?" close={() => setDeletion(null)}><div className="button-row">
      <button className="secondary" onClick={() => setDeletion(null)}>취소</button>
      <button className="primary" onClick={() => {
        change(current => deletion.kind === 'stock' ? deleteFoodStockItem(current, deletion.id) : deleteSolidEntry(current, deletion.id))
        setDeletion(null)
      }}>삭제</button>
    </div></Modal>}
  </div>
}
