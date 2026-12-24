import { useState, type FormEvent } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { vaccineSchedules, defaultVaccineRegion, type VaccineItem, type VaccineRegion } from './data/vaccines'
import { preventionAt, vaccineGuide, type Guide } from './data/prevention'
import { VaccineShieldMotion } from './MotionArt'
import { TimelineDock, TimelineGroups, TimelineItem, TimelineProgress, useTimelineFocus } from './Timeline'
import { CheckButton, Modal } from './views'
import { validDate } from './lib/leaps'
import { dateInZone } from './lib/care'
import { localGet, localSet } from './lib/client'
import { deleteVaccineEntry, liveEntries, saveVaccineEntry, type AppState, type Profile } from './lib/merge'
import { babyAgeLabel, babyVaccineAnchorIndex, daysUntilISO, expectedVaccineDate, overdueBeforeStageCount, stageCompletion, summarizeVaccines, vaccineSchema, type VaccineEntry } from './lib/vaccines'

const regionKey = 'oguai:vaccine-region'
const regions = [{id: 'us', label: '미국 CDC'}, {id: 'kr', label: '한국 NIP'}] as const
const dateLabel = (date: string) => date.replaceAll('-', '.')
type Edit = { id: string; entry: VaccineEntry; custom: boolean }

export function Vaccines({profile, state, now, change}: {
  profile: Profile; state: AppState; now: Date; change: (update: (state: AppState) => AppState) => void
}) {
  const [region, setRegion] = useState<VaccineRegion>(() => {
    const saved = localGet(regionKey)
    return saved === 'us' || saved === 'kr' ? saved : defaultVaccineRegion(profile.timeZone)
  })
  const today = dateInZone(now, profile.timeZone)
  const records = Object.fromEntries(liveEntries(state.vaccines ?? {}))
  const stages = vaccineSchedules[region]
  const anchor = babyVaccineAnchorIndex(region, profile, records, today)
  const focus = useTimelineFocus(anchor, JSON.stringify([profile.birth, profile.due, region]))
  const anchorStage = stages[anchor]
  const overdue = overdueBeforeStageCount(region, anchor, records)
  const age = babyAgeLabel(profile, today)
  const baseDate = expectedVaccineDate(profile, 0)
  const [detail, setDetail] = useState<{guide: Guide; edit: Edit} | null>(null)
  const [edit, setEdit] = useState<Edit | null>(null)
  const { requiredDone, requiredTotal } = summarizeVaccines(region, records)
  const custom = Object.entries(records).filter(([id]) => id.startsWith('custom-')).sort(([, a], [, b]) => b.date.localeCompare(a.date))

  function selectRegion(next: VaccineRegion) {
    if (next === region) return
    setRegion(next)
    try { localSet(regionKey, next) } catch { /* Keep the current selection in memory. */ }
  }

  function stageTiming(expected: string | null, past = false) {
    if (!expected) return null
    const days = daysUntilISO(expected, today)
    return <>
      <span className="tl-badge">{dateLabel(expected)} 예정</span>
      <span className="tl-badge" data-phase="storm">{days > 0 ? `D-${days}` : days === 0 ? '오늘 예정' : past ? '지남' : '지금 접종 시기'}</span>
    </>
  }

  function renderRow(id: string, item?: VaccineItem, guide?: Guide) {
    const record = records[id]
    const name = item?.name ?? record.name
    const initial = { scheduleId: item?.id, name, date: id.startsWith('prevent-') ? '' : today }
    const target = {id, entry: record ?? initial, custom: !item}
    return <li className="vax-card" key={id} data-checked={!!record}>
      {item && guide?.category === '예방접종' && <CheckButton checked={!!record} label={`${name} 접종 완료`} toggle={() => change(current =>
        current.vaccines?.[id]?.value ? deleteVaccineEntry(current, id) : saveVaccineEntry(current, id, initial))}/>}
      <button className="vax-row-label" aria-label={`${name} ${guide ? '상세 안내' : '접종 기록 편집'}`} aria-haspopup="dialog" onClick={() => guide ? setDetail({guide, edit:target}) : setEdit(target)}>
        <span className="vax-row-copy">
          <strong>{name} {record?.dose}</strong> {guide && <small className="tl-badge">{record ? '완료' : '미기록'}</small>}
          {item?.detail && <small className="tl-tip">{item.detail}</small>}
          {record && <span className="vax-record">{[record.date ? dateLabel(record.date) : '정확한 날짜 미기록', record.clinic, record.note].filter(Boolean).map((detail, index) =>
            <small className="tl-badge" key={index}>{detail}</small>)}</span>}
        </span>
        <ChevronRight size={16} aria-hidden="true"/>
      </button>
    </li>
  }

  function stageGroups(stage: typeof stages[number]) {
    const known = stage.items.map(item => ({item, guide: vaccineGuide(item.id, item.name, stage.label, region, item.detail)}))
    const extra = preventionAt(region, stage.months).map(({id,name,guide}) => ({item:{id,name},guide}))
    const all = [...known, ...extra]
    return (['예방접종', '예방 주사', '선별검사', '정기검진'] as const).map(category => {
      const rows = all.filter(row => row.guide.category === category)
      return rows.length > 0 && <section className="prevention-group" key={category}><h3>{category}</h3>
        <ul className="tl-check-list">{rows.map(({item,guide}) => renderRow(item.id,item,guide))}</ul>
      </section>
    })
  }

  return <>
    <section className="tl-hero-card">
      <div className="tl-hero-main">
        <div className="tl-hero-lead">
          <VaccineShieldMotion active={requiredDone > 0}/>
          <div>
            {age && <div className="tl-profile">{[profile.name.trim(), age].filter(Boolean).join(' · ')}
              {baseDate && <small>({dateLabel(baseDate)} {validDate(profile.birth) ? '출생 기준' : '예정일 기준'})</small>}</div>}
            <h2>지금 시기 · {anchorStage.label}</h2>
            <div className="tl-meta">{stageTiming(expectedVaccineDate(profile, anchorStage.months))}
              {overdue > 0 && <span className="tl-badge" data-phase="storm">이전 시기 미완료 {overdue}건</span>}</div>
          </div>
        </div>
        <TimelineProgress value={requiredDone} total={requiredTotal} label="필수 접종 완료율" sage/>
      </div>
      <div className="tl-controls">
        <div className="tl-segments" role="group" aria-label="예방접종 일정 지역">
          {regions.map(({id, label}) => <button key={id} aria-pressed={region === id} onClick={() => selectRegion(id)}>{label}</button>)}
        </div>
        <button aria-haspopup="dialog" onClick={() => setEdit({id: `custom-${crypto.randomUUID()}`, entry: {name: '', date: today}, custom: true})}>
          <Plus size={16} aria-hidden="true"/> 직접 추가
        </button>
      </div>
      <small className="tl-hero-detail">‘선택’ 항목은 필수 접종 집계에서 제외돼요. 표시 날짜는 연령 구간의 시작일이에요.</small>
    </section>
    <TimelineGroups anchor={anchor} length={stages.length} renderItem={index => {
        const stage = stages[index]
        const { done, total } = stageCompletion(stage, records)
        const complete = done === total
        const expected = expectedVaccineDate(profile, stage.months)
        return <TimelineItem key={stage.id} index={index} anchor={anchor} focus={focus}
          title={stage.label} badge={<span className="tl-badge vax-badge" data-complete={complete}>백신 {done}/{total}</span>}
          meta={expected && (index < anchor && index !== focus.index ? <span>{dateLabel(expected)}</span> : stageTiming(expected, index < anchor))}>
          {stageGroups(stage)}
        </TimelineItem>
    }}/>
    {custom.length > 0 && <section className="vax-custom"><h2>직접 추가한 접종</h2>
      <ul className="tl-check-list">{custom.map(([id]) => renderRow(id))}</ul>
    </section>}
    <TimelineDock focus={focus} anchor={anchor} length={stages.length} label={anchorStage.label}/>
    <p className="tl-note">참고용 표준 일정이에요. ‘완료’는 기록을 뜻하고 검사 결과나 정상 여부를 뜻하지 않아요. 실제 일정은 담당 소아과와 확인하세요.</p>
    {detail && <Modal title={detail.edit.entry.name} close={() => setDetail(null)}>
      <div className="vax-form prevention-detail">
        <small className="tl-badge">{detail.guide.category} · {records[detail.edit.id] ? '완료' : '미기록'}</small>
        {records[detail.edit.id] && <p>{detail.edit.entry.date ? dateLabel(detail.edit.entry.date) : '정확한 날짜 미기록'}{detail.edit.entry.lot ? ' · ' + detail.edit.entry.lot : ''}</p>}
        <dl><dt>무엇인가요?</dt><dd>{detail.guide.what}</dd>
        <dt>왜 필요한가요?</dt><dd>{detail.guide.why}</dd>
        <dt>언제 하나요?</dt><dd>{detail.guide.when}</dd></dl>
        <a href={detail.guide.source} target="_blank" rel="noreferrer">{detail.guide.sourceLabel} ↗</a>
        <button className="primary" type="button" onClick={() => {setEdit(detail.edit); setDetail(null)}}>{records[detail.edit.id] ? '기록 편집' : '완료 기록 추가'}</button>
      </div>
    </Modal>}
    {edit && <VaccineEditor edit={edit} existing={!!records[edit.id]} close={() => setEdit(null)}
      save={entry => {change(current => saveVaccineEntry(current, edit.id, entry)); setEdit(null)}}
      remove={() => {change(current => deleteVaccineEntry(current, edit.id)); setEdit(null)}}/>}
  </>
}

function VaccineEditor({edit, existing, close, save, remove}: {
  edit: Edit; existing: boolean; close: () => void; save: (entry: VaccineEntry) => void; remove: () => void
}) {
  const [error, setError] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const read = (key: string) => String(fields.get(key) ?? '').trim()
    const result = vaccineSchema.safeParse({
      scheduleId: edit.entry.scheduleId, name: edit.custom ? read('name') : edit.entry.name,
      dose: edit.custom ? read('dose') || undefined : edit.entry.dose, date: read('date'),
      clinic: read('clinic') || undefined, lot: read('lot') || undefined, note: read('note') || undefined,
    })
    if (result.success) save(result.data)
    else setError(true)
  }
  const {entry} = edit
  const preventive = edit.id.startsWith('prevent-')
  return <Modal title={edit.custom && !existing ? '접종 직접 추가' : preventive ? '예방·검진 기록 편집' : '접종 기록 편집'} close={close}>
    <form className="vax-form" onSubmit={submit}>
      {edit.custom ? <>
        <label>백신 이름<input name="name" defaultValue={entry.name} maxLength={80} required/></label>
        <label>접종 차수<input name="dose" defaultValue={entry.dose} maxLength={40}/></label>
      </> : <strong>{entry.name}</strong>}
      <label>{preventive ? '실시일 (모르면 비워두기)' : '접종일'}<input name="date" type="date" defaultValue={entry.date} required={!preventive}/></label>
      <label>실시 병원<input name="clinic" defaultValue={entry.clinic} maxLength={80}/></label>
      <label>로트/제품명<input name="lot" defaultValue={entry.lot} maxLength={60}/></label>
      <label>메모<textarea name="note" defaultValue={entry.note} maxLength={2000} rows={2}/></label>
      {error && <p role="alert" className="error">이름과 날짜를 확인해 주세요.</p>}
      <div className="tl-controls">
        <button className="primary" type="submit">저장</button>
        {existing && <button className="vax-delete" type="button" onClick={remove}>기록 삭제</button>}
      </div>
    </form>
  </Modal>
}
