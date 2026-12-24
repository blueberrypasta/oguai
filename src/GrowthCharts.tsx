import { useState } from 'react'
import { WeightSection } from './WeightSection'
import { heightInUnit, heightSchema, heightToCm, type HeightEntry, type HeightUnit } from './lib/heights'
import { deleteHeightEntry, liveEntries, saveHeightEntry, type AppState } from './lib/merge'
import { parseLocalDateTimeInput } from './lib/pumps'
import { formatWeightDateTime, LB_TO_KG, toLocalDateTimeInputValue, type WeightEntry, type WeightRecord } from './lib/weights'
import { Modal } from './views'

type Props = {
  state: AppState; now: Date; weights: readonly WeightRecord[]
  change: (update: (state: AppState) => AppState) => void
  saveWeight: (id: string, entry: WeightEntry) => void
  removeWeight: (id: string) => void
}

function Trend({label, unit, values}: {label: string; unit: string; values: {time: string; value: number}[]}) {
  const sorted = [...values].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
  if (!sorted.length) return <p className="empty">{label} 기록이 없어요.</p>
  const min = Math.min(...sorted.map(item => item.value)), max = Math.max(...sorted.map(item => item.value))
  const start = Date.parse(sorted[0].time), end = Date.parse(sorted.at(-1)!.time)
  const coords = sorted.map(item => ({
    x: end === start ? 140 : 13 + 254 * (Date.parse(item.time) - start) / (end - start),
    y: min === max ? 46 : 81 - 70 * (item.value - min) / (max - min),
  }))
  return <figure className="growth-trend">
    <figcaption>{label} <strong>{Number(sorted.at(-1)!.value.toFixed(2))} {unit}</strong></figcaption>
    <svg viewBox="0 0 280 96" role="img" aria-label={`${label} 변화 그래프, ${unit}`}>
      {[12, 46, 81].map(y => <line key={y} x1="12" y1={y} x2="268" y2={y} stroke="var(--line)"/>)}
      <polyline fill="none" stroke="var(--pump)" strokeWidth="2" points={coords.map(({x, y}) => `${x},${y}`).join(' ')}/>
      {coords.map(({x, y}, index) => <circle key={index} cx={x} cy={y} r="3" fill="var(--pump)"><title>
        {formatWeightDateTime(sorted[index].time)} · {Number(sorted[index].value.toFixed(2))} {unit}
      </title></circle>)}
    </svg>
    <small>{formatWeightDateTime(sorted[0].time)}{end !== start ? ' ~ ' + formatWeightDateTime(sorted.at(-1)!.time) : ''}</small>
  </figure>
}

function HeightForm({entry, now, unit, onSave}: {entry?: HeightEntry; now: Date; unit: HeightUnit; onSave: (entry: HeightEntry) => void}) {
  const initialTime = toLocalDateTimeInputValue(entry ? new Date(entry.time) : now)
  const initialValue = entry ? String(Number(heightInUnit(entry.heightCm, unit).toFixed(6))) : ''
  const [value, setValue] = useState(initialValue)
  const [time, setTime] = useState(initialTime)
  const [note, setNote] = useState(entry?.note ?? '')
  const [error, setError] = useState(false)
  return <form className="form" onSubmit={event => {
    event.preventDefault()
    const parsed = heightSchema.safeParse({
      heightCm: entry && value === initialValue ? entry.heightCm : Number(heightToCm(Number(value), unit).toFixed(6)),
      time: entry && time === initialTime ? entry.time : parseLocalDateTimeInput(time)?.toISOString(),
      note: note.trim() || undefined,
    })
    if (parsed.success) onSave(parsed.data)
    else setError(true)
  }}>
    <label>키 ({unit})<input type="number" step="any" required value={value} onChange={event => setValue(event.target.value)}/></label>
    <label>측정 시각<input type="datetime-local" required value={time} onChange={event => setTime(event.target.value)}/></label>
    <label>메모<input maxLength={2000} value={note} onChange={event => setNote(event.target.value)}/></label>
    {error && <p role="alert" className="error">25~150cm에 해당하는 키와 측정 시각을 확인해 주세요.</p>}
    <button className="primary">키 저장</button>
  </form>
}

export function GrowthCharts({state, now, weights, change, saveWeight, removeWeight, compact = false}: Props & {compact?: boolean}) {
  const [heightUnit, setHeightUnit] = useState<HeightUnit>('cm')
  const [weightUnit, setWeightUnit] = useState<'kg' | 'lb'>('kg')
  const [edit, setEdit] = useState<{id: string; entry?: HeightEntry} | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const heights = liveEntries(state.heights ?? {}).sort(([, a], [, b]) => Date.parse(b.time) - Date.parse(a.time))
  return <section className="stack growth-charts">
    {!compact && <section className="list-card stack"><h2>성장</h2>
      <div className="spread"><span>몸무게 단위</span><div className="button-row">{(['kg', 'lb'] as const).map(unit =>
        <button key={unit} className="secondary" aria-pressed={weightUnit === unit} onClick={() => setWeightUnit(unit)}>{unit}</button>)}</div></div>
      <Trend label="몸무게" unit={weightUnit} values={weights.map(({entry}) => ({time: entry.time, value: entry.weightKg / (weightUnit === 'lb' ? LB_TO_KG : 1)}))}/>
      <Trend label="키" unit={heightUnit} values={heights.map(([, entry]) => ({time: entry.time, value: heightInUnit(entry.heightCm, heightUnit)}))}/>
    </section>}
    <WeightSection variant="care" weights={weights} now={now} onSaveWeight={saveWeight} onDeleteWeight={removeWeight}/>
    <section className="list-card stack">
      <div className="spread"><h2>키 기록</h2><button className="secondary" onClick={() => setEdit({id: crypto.randomUUID()})}>키 추가</button></div>
      <div className="button-row" aria-label="키 단위">{(['cm', 'in'] as const).map(unit =>
        <button key={unit} className="secondary" aria-pressed={heightUnit === unit} onClick={() => setHeightUnit(unit)}>{unit}</button>)}</div>
      {!heights.length && <p className="empty">키 측정 기록을 추가해 보세요.</p>}
      {heights.map(([id, entry]) => <div className="growth-row" key={id}>
        <div><strong>{Number(heightInUnit(entry.heightCm, heightUnit).toFixed(2))} {heightUnit}</strong><br/>
          <small>{formatWeightDateTime(entry.time)}{entry.note && ` · ${entry.note}`}</small></div>
        <div className="button-row"><button className="secondary" onClick={() => setEdit({id, entry})}>수정</button>
          <button className="secondary" onClick={() => setDeleting(id)}>삭제</button></div>
      </div>)}
    </section>
    {edit && <Modal title={edit.entry ? '키 수정' : '키 추가'} close={() => setEdit(null)}>
      <HeightForm entry={edit.entry} now={now} unit={heightUnit} onSave={entry => {
        change(current => saveHeightEntry(current, edit.id, entry))
        setEdit(null)
      }}/>
    </Modal>}
    {deleting && <Modal title="키 기록을 삭제할까요?" close={() => setDeleting(null)}><div className="button-row">
      <button className="secondary" onClick={() => setDeleting(null)}>취소</button>
      <button className="primary" onClick={() => {change(current => deleteHeightEntry(current, deleting)); setDeleting(null)}}>삭제</button>
    </div></Modal>}
  </section>
}
