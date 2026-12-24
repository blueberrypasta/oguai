import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { parseLocalDateTimeInput } from './lib/pumps'
import {
  cToF, formatElapsedMin, formatTempC, tempMethodLabels, tempMethods, tempSchema, tempStatus, tempStatusLabels,
  type FeverAlert, type TempEntry,
} from './lib/temps'
import { toLocalDateTimeInputValue } from './lib/weights'

export function StatusBadge({c}: {c: number}) {
  const status = tempStatus(c)
  return <span className={`temp-badge ${status}`}>{tempStatusLabels[status]}</span>
}

type FeverProps = {alert: FeverAlert; feedingText: string; onAdd: () => void}
/** Clinical block pinned to the top of 오늘 while any temperature or medicine was logged in the last 24 hours. */
export function FeverBlock({alert, feedingText, onAdd}: FeverProps) {
  const {latest, lastMedicine, deltaC} = alert
  return <section className="fever" aria-label="발열 · 컨디션 케어">
    <header>
      <h2>발열 · 컨디션 케어</h2>
      <button className="fever-add" onClick={onAdd}><Plus size={15} strokeWidth={2.6}/> 체온·약</button>
    </header>
    {latest ? <div className="fever-reading">
      <div className="fever-temp"><strong>{formatTempC(latest.entry.tempC)}</strong><span>°C</span><StatusBadge c={latest.entry.tempC}/></div>
      <p>{latest.fahrenheit.toFixed(1)}°F · {formatElapsedMin(latest.elapsedMin)} 측정
        {latest.entry.method && ` · ${tempMethodLabels[latest.entry.method]}`}</p>
      {deltaC !== null && <p className={`fever-delta ${deltaC > 0 ? 'up' : deltaC < 0 ? 'down' : ''}`}>
        직전보다 {deltaC === 0 ? '변화 없음' : `${deltaC > 0 ? '▲' : '▼'} ${Math.abs(deltaC).toFixed(1)}°C`}</p>}
    </div> : <p className="fever-none">최근 24시간 체온 기록이 없어요. 약만 기록돼 있어요.</p>}
    <dl className="fever-facts">
      <div><dt>마지막 약</dt><dd>{lastMedicine
        ? <>{lastMedicine.medicine}{lastMedicine.dose && ` ${lastMedicine.dose}`} <small>{formatElapsedMin(lastMedicine.elapsedMin)}</small></>
        : <span className="dim">기록 없음</span>}</dd></div>
      <div><dt>오늘 먹은 양</dt><dd>{feedingText}</dd></div>
    </dl>
  </section>
}

const medicineChips = ['타이레놀', '이부프로펜'] as const
export function TempForm({entry, defaultTime, onSave}: {entry?: TempEntry; defaultTime?: string; onSave: (value: TempEntry) => void}) {
  const initialTime = toLocalDateTimeInputValue(entry ? new Date(entry.time) : defaultTime ? new Date(defaultTime) : new Date())
  const [temp, setTemp] = useState(entry?.tempC !== undefined ? formatTempC(entry.tempC) : '')
  const [medicine, setMedicine] = useState(entry?.medicine ?? '')
  const [error, setError] = useState(false)
  const value = Number(temp)
  const valid = temp !== '' && Number.isFinite(value)
  const nudge = (delta: number) => setTemp(formatTempC(Math.min(45, Math.max(30, (valid ? value : 36.5) + delta))))
  return <form className="form temp-form" onSubmit={event => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const timeText = String(data.get('time'))
    const time = entry && timeText === initialTime ? entry.time : parseLocalDateTimeInput(timeText)?.toISOString()
    const text = (name: string) => String(data.get(name) ?? '').trim() || undefined
    const result = tempSchema.safeParse({
      time, tempC: valid ? Math.round(value * 10) / 10 : undefined, method: text('method'), medicine: medicine.trim() || undefined,
      dose: text('dose'), note: text('note'), source: entry?.source ?? 'app',
    })
    if (result.success && Date.parse(result.data.time) <= Date.now() + 60000) onSave(result.data)
    else setError(true)
  }}>
    <div className="temp-input" role="group" aria-label="체온">
      <button type="button" className="icon" aria-label="0.1도 내리기" onClick={() => nudge(-0.1)}><Minus size={18}/></button>
      <label><span className="sr-only">체온 (°C)</span>
        <input inputMode="decimal" type="number" step="0.1" min="30" max="45" placeholder="36.5" value={temp} onChange={event => setTemp(event.target.value)}/>
        <b>°C</b></label>
      <button type="button" className="icon" aria-label="0.1도 올리기" onClick={() => nudge(0.1)}><Plus size={18}/></button>
    </div>
    <p className="temp-preview" role="status">{valid && value >= 30 && value <= 45
      ? <><StatusBadge c={value}/> {cToF(value).toFixed(1)}°F</> : '체온을 재지 않았다면 비워 두세요.'}</p>
    <label>잰 위치<select name="method" defaultValue={entry?.method ?? ''}>
      <option value="">선택 안 함</option>{tempMethods.map(m => <option key={m} value={m}>{tempMethodLabels[m]}</option>)}</select></label>
    <div className="med-row">
      <span>해열제</span>
      {medicineChips.map(name => <button type="button" key={name} className="chip" aria-pressed={medicine === name}
        onClick={() => setMedicine(medicine === name ? '' : name)}>{name}</button>)}
    </div>
    <div className="care-fields">
      <label>약 이름<input maxLength={80} placeholder="직접 입력" value={medicine} onChange={event => setMedicine(event.target.value)}/></label>
      <label>용량<input name="dose" maxLength={40} placeholder="2.5ml" defaultValue={entry?.dose}/></label>
    </div>
    <label>시각<input name="time" type="datetime-local" required defaultValue={initialTime}/></label>
    <label>메모<input name="note" maxLength={2000} defaultValue={entry?.note}/></label>
    {error && <p role="alert" className="error">체온(30–45°C)이나 약 이름을 입력하고 시각을 확인해 주세요.</p>}
    <button className="primary">체온·약 저장</button>
  </form>
}
