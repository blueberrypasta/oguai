import { useId,useRef,useState,type FormEvent } from 'react'
import { Camera,Image as ImageIcon,Trash2 } from 'lucide-react'
import { compressedPhoto } from './lib/client'
import { addDays,todayISO } from './lib/leaps'
import { careSchema,colorLabels,colorSwatches,describeCare,diaperLabels,feedingDurationMin,feedingEndMs,feedingLabels,lastFeedingText,sourceLabels,urineColorLabels,urineColorSwatches,type CareEntry,type CareSummary } from './lib/care'
import { Glance } from './Glance'
import { PumpSection } from './PumpSection'
import type { PumpEntry, PumpRecord } from './lib/pumps'
import { WeightSection } from './WeightSection'
import type { WeightEntry, WeightRecord } from './lib/weights'
import { Modal } from './views'

type Feeding=Extract<CareEntry,{kind:'feeding'}>
type Diaper=Extract<CareEntry,{kind:'diaper'}>
export type QuickCare=Feeding['method']|Diaper['diaperType']
export function TodayCare({summary,entries,now,quick}:{summary:CareSummary;entries?:CareEntry[];now?:Date;quick?:(kind:QuickCare)=>void}) {
  return <section className="list-card care-card">
    <h2>오늘의 돌봄</h2>
    {entries&&now?<Glance entries={entries} now={now}/>:    <p>{summary.lastFeeding ? '마지막 수유 · '+lastFeedingText(summary) : '오늘 첫 수유를 기록해 보세요.'}</p>}
    <div className="care-totals">
      <span>수유<strong>{summary.feedings}회</strong></span>
      <span>젖병 수유<strong>{summary.totalMl}mL</strong></span>
      <span>직수<strong>{summary.breastMinutes ? `${summary.breastMinutes}분` : `${summary.breastCount}회`}</strong></span>
      <span>소변<strong>{summary.pee}회</strong></span>
      <span>대변<strong>{summary.poop}회</strong></span>
    </div>
    {quick&&<div className="button-row care-chips">
      <button className="secondary" onClick={()=>quick('formula')}>분유</button>
      <button className="secondary" onClick={()=>quick('breast_both')}>모유</button>
      <button className="secondary" onClick={()=>quick('pee')}>소변</button>
      <button className="secondary" onClick={()=>quick('poop')}>대변</button>
    </div>}
  </section>
}
type CareFormProps={initial:CareEntry;editing?:boolean;defaultTime?:string;onSave:(entry:CareEntry)=>void}
const volumes=[10,15,20,30,40,60]
function localInput(value:string) {
  const date=new Date(value)
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
export const newFeeding=(method:Feeding['method']='formula'):Feeding=>({kind:'feeding',method,time:new Date().toISOString(),source:'app'})
export const newDiaper=(diaperType:Diaper['diaperType']='pee'):Diaper=>({kind:'diaper',diaperType,time:new Date().toISOString(),source:'app'})

export function CareForm({initial,editing,defaultTime,onSave}:CareFormProps) {
  const [entry,setEntry]=useState(()=>{
    const endMs=editing?feedingEndMs(initial):null
    if (initial.kind!=='feeding' || endMs===null) return initial
    return {...initial,endTime:new Date(endMs).toISOString(),durationMin:feedingDurationMin(initial)}
  })
  const [time,setTime]=useState(()=>editing||defaultTime?localInput(defaultTime??initial.time):'')
  const [error,setError]=useState('')
  const [photoBusy,setPhotoBusy]=useState(false)
  const [photoError,setPhotoError]=useState('')
  const photoInputRef=useRef<HTMLInputElement>(null)
  const photoReqRef=useRef(0)
  const endInputId=useId()

  async function handlePhotoSelect(file:File) {
    const reqId=++photoReqRef.current
    setPhotoBusy(true)
    setPhotoError('')
    try {
      const photo=await compressedPhoto(file)
      if (photoReqRef.current!==reqId) return
      setEntry(current=>current.kind==='diaper'?{...current,photo}:current)
    } catch (err) {
      if (photoReqRef.current!==reqId) return
      setPhotoError(err instanceof Error&&err.message?err.message:'사진을 읽을 수 없어요.')
    } finally {
      if (photoReqRef.current===reqId) setPhotoBusy(false)
    }
  }

  function removePhoto() {
    ++photoReqRef.current
    setPhotoBusy(false)
    setPhotoError('')
    setEntry(current=>current.kind==='diaper'?{...current,photo:undefined}:current)
  }

  function resolveStart(value: string) {
    if (editing && value===localInput(initial.time)) return initial.time
    const date=value?new Date(value):new Date()
    return Number.isFinite(+date)?date.toISOString():''
  }

  function updateStart(value: string) {
    setTime(value)
    if (entry.kind==='feeding' && entry.endTime) {
      const durationMin=feedingDurationMin({...entry,time:resolveStart(value),durationMin:undefined})
      if (durationMin!==undefined) setEntry({...entry,durationMin})
    }
  }

  function updateEnd(value: string) {
    if (entry.kind!=='feeding') return
    const end=new Date(value)
    const endTime=Number.isFinite(+end)?end.toISOString():undefined
    const startInput=time||localInput(new Date().toISOString())
    const durationMin=feedingDurationMin({...entry,time:resolveStart(startInput),endTime,durationMin:undefined})
    if (endTime && !time) setTime(startInput)
    setEntry({...entry,endTime,durationMin})
  }

  function updateDuration(durationMin: number | undefined) {
    if (entry.kind!=='feeding') return
    const startInput=time||localInput(new Date().toISOString())
    const startMs=Date.parse(resolveStart(startInput))
    const endTime=durationMin!==undefined && durationMin>0 && durationMin<=1440 && Number.isFinite(startMs)
      ? new Date(startMs+Math.round(durationMin*60_000)).toISOString()
      : undefined
    if (endTime && !time) setTime(startInput)
    setEntry({...entry,durationMin,endTime})
  }

  function submit(event:FormEvent) {
    event.preventDefault()
    if (photoBusy) return
    const resolvedTime=resolveStart(time)
    const sanitized=entry.kind==='diaper'
      ? {
          ...entry,
          time:resolvedTime,
          urineColor:entry.diaperType==='poop'?undefined:entry.urineColor,
          color:entry.diaperType==='pee'?undefined:entry.color,
          photo:entry.photo||undefined,
        }
      : {...entry,time:resolvedTime}
    const candidate=careSchema.safeParse(sanitized)
    if (!candidate.success) {
      setError(candidate.error.issues.find(issue=>issue.path[0]==='endTime')?.message??'시각, 용량 또는 소요시간을 확인해 주세요.')
      return
    }
    onSave(candidate.data)
    setError('')
    setPhotoError('')
    if (!editing) {
      ++photoReqRef.current
      setPhotoBusy(false)
      setEntry(entry.kind==='feeding'?newFeeding(entry.method):newDiaper(entry.diaperType))
      setTime('')
    }
  }
  return <form className="form" onSubmit={submit}>
    {entry.kind==='feeding'?<>
      <label>수유 방식<select value={entry.method} onChange={e=>setEntry({...entry,method:e.target.value as Feeding['method']})}>
        {Object.entries(feedingLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select></label>
      <div className="filters care-chips" aria-label="빠른 용량">{volumes.map(amountMl=>
        <button type="button" key={amountMl} aria-pressed={entry.amountMl===amountMl} onClick={()=>setEntry({...entry,amountMl})}>{amountMl} mL</button>)}</div>
      <div className="care-fields">
        <label>용량 (mL)<input type="number" min="0.1" max="2000" step="any" inputMode="decimal" value={entry.amountMl??''}
          onChange={e=>setEntry({...entry,amountMl:e.target.value?e.target.valueAsNumber:undefined})}/></label>
        <label>소요시간 (분)<input type="number" min="0.1" max="1440" step="any" inputMode="decimal" value={entry.durationMin??''}
          onChange={e=>updateDuration(e.target.value?e.target.valueAsNumber:undefined)}/></label>
      </div>
    </>:<>
      <div className="filters care-chips" aria-label="기저귀 종류">
        {Object.entries(diaperLabels).map(([type,label])=><button type="button" key={type} aria-pressed={entry.diaperType===type}
          onClick={()=>{
            const nextType=type as Diaper['diaperType']
            setEntry({
              ...entry,
              diaperType:nextType,
              urineColor:nextType==='poop'?undefined:entry.urineColor,
              color:nextType==='pee'?undefined:entry.color,
            })
          }}>{label}</button>)}
      </div>
      {entry.diaperType!=='poop'&&<div className="care-color-section">
        <span className="care-field-label">소변 색 (선택)</span>
        <div className="care-swatches" role="group" aria-label="소변 색">
          {(Object.entries(urineColorLabels) as [keyof typeof urineColorLabels, string][]).map(([colorKey,label])=>
            <button type="button" key={colorKey} className="care-swatch-btn" aria-pressed={entry.urineColor===colorKey}
              onClick={()=>setEntry({...entry,urineColor:entry.urineColor===colorKey?undefined:colorKey})}>
              <span className="color-swatch" style={{backgroundColor:urineColorSwatches[colorKey]}} aria-hidden="true"/>
              <span>{label}</span>
            </button>)}
        </div>
      </div>}
      {entry.diaperType!=='pee'&&<div className="care-color-section">
        <span className="care-field-label">대변 색 (선택)</span>
        <div className="care-swatches" role="group" aria-label="대변 색">
          {(Object.entries(colorLabels) as [keyof typeof colorLabels, string][]).map(([colorKey,label])=>
            <button type="button" key={colorKey} className="care-swatch-btn" aria-pressed={entry.color===colorKey}
              onClick={()=>setEntry({...entry,color:entry.color===colorKey?undefined:colorKey})}>
              <span className="color-swatch" style={{backgroundColor:colorSwatches[colorKey]}} aria-hidden="true"/>
              <span>{label}</span>
            </button>)}
        </div>
      </div>}
      <div className="care-photo-section">
        <span className="care-field-label">기저귀 사진 (선택 · 1장)</span>
        <div className="care-photo-picker">
          <input ref={photoInputRef} type="file" accept="image/*" hidden disabled={photoBusy}
            onChange={e=>{
              const file=e.currentTarget.files?.[0]
              e.currentTarget.value=''
              if (file) void handlePhotoSelect(file)
            }}/>
          <button type="button" className="secondary photo-add" disabled={photoBusy}
            onClick={()=>photoInputRef.current?.click()}>
            <Camera size={16} aria-hidden="true"/>
            {photoBusy?'사진 압축 중…':entry.photo?'사진 변경':'사진 추가'}
          </button>
          {entry.photo&&<button type="button" className="secondary" disabled={photoBusy} onClick={removePhoto}>
            <Trash2 size={15} aria-hidden="true"/>
            사진 삭제
          </button>}
        </div>
        {entry.photo&&<div className="care-photo-preview">
          <img src={entry.photo} alt="기저귀 사진 미리보기"/>
        </div>}
        {photoError&&<p className="error" role="alert">{photoError}</p>}
      </div>
    </>}
    <label>{entry.kind==='feeding'?'시작 시각':'시각'} {!time&&!editing&&<small>· 저장할 때 현재 시각</small>}<input type="datetime-local" value={time||(!editing?localInput(new Date().toISOString()):'')}
      onChange={e=>updateStart(e.target.value)}/></label>
    {entry.kind==='feeding'&&<div className="care-end-field">
      <div className="care-end-head">
        <label htmlFor={endInputId}>종료 시각 (선택)</label>
        {entry.endTime&&<button type="button" className="secondary care-end-clear" aria-label="종료 시각 지우기" onClick={()=>updateEnd('')}>지우기</button>}
      </div>
      <input id={endInputId} type="datetime-local" value={entry.endTime?localInput(entry.endTime):''}
        onChange={e=>updateEnd(e.target.value)}/>
    </div>}
    <label>메모<input value={entry.note??''} maxLength={2000} onChange={e=>setEntry({...entry,note:e.target.value})}/></label>
    {error&&<p className="error" role="alert">{error}</p>}
    <button className="wide primary" disabled={photoBusy}>{photoBusy?'사진 처리 중…':editing?'수정 저장':entry.kind==='feeding'?'수유 기록':'기저귀 기록'}</button>
  </form>
}

export function CareJournal({items,summary,quick,save,remove,weights=[],pumps=[],now,saveWeight,removeWeight,savePump,removePump}:{
  items:[string,CareEntry][];summary:CareSummary;quick:QuickCare;save:(id:string,entry:CareEntry)=>void;remove:(id:string)=>void;
  weights?:readonly WeightRecord[];pumps?:readonly PumpRecord[];now?:Date;saveWeight?:(id:string,entry:WeightEntry)=>void;removeWeight?:(id:string)=>void;
  savePump?:(id:string,entry:PumpEntry)=>void;removePump?:(id:string)=>void
}) {
  const [edit,setEdit]=useState<{id:string;entry:CareEntry}|null>(null)
  const [deleting,setDeleting]=useState<string|null>(null)
  const [diaper,setDiaper]=useState<Diaper['diaperType']>(quick==='poop'||quick==='both'?quick:'pee')
  const [notice,setNotice]=useState('')
  const [revealedPhotos,setRevealedPhotos]=useState<Record<string,boolean>>({})
  const feedMethod=Object.hasOwn(feedingLabels,quick)?quick as Feeding['method']:'formula'
  const sorted=[...items].sort((a,b)=>Date.parse(b[1].time)-Date.parse(a[1].time))
  const groups=new Map<string,[string,CareEntry][]>()
  for (const pair of sorted) {
    const date=todayISO(new Date(pair[1].time))
    const group=groups.get(date)
    if (group) group.push(pair)
    else groups.set(date,[pair])
  }
  const saveNew=(entry:CareEntry)=>{save(crypto.randomUUID(),entry);setNotice(describeCare(entry)+' 기록을 저장했어요.')}
  return <div className="stack">
    <TodayCare summary={summary} entries={items.map(([,entry])=>entry)} now={now ?? new Date()}/>
    <WeightSection
      variant="care"
      weights={weights}
      now={now ?? new Date()}
      onSaveWeight={saveWeight}
      onDeleteWeight={removeWeight}
    />
    <PumpSection
      variant="care"
      pumps={pumps}
      now={now ?? new Date()}
      onSavePump={savePump}
      onDeletePump={removePump}
    />
    <section className="list-card care-card">
      <h2>빠른 기록</h2>
      <h3>수유</h3>
      <CareForm initial={newFeeding(feedMethod)} onSave={saveNew}/>
      <h3>기저귀</h3>
      <div className="button-row care-chips">
        <button className="secondary" onClick={()=>saveNew(newDiaper())}>💧 소변 바로 기록</button>
        <button className="secondary" aria-pressed={diaper==='poop'} onClick={()=>setDiaper('poop')}>💩 대변</button>
        <button className="secondary" aria-pressed={diaper==='both'} onClick={()=>setDiaper('both')}>💧💩 둘 다</button>
      </div>
      <CareForm key={diaper} initial={newDiaper(diaper)} onSave={saveNew}/>
      {notice&&<p role="status">{notice}</p>}
    </section>
    <section className="stack">
      <h2>돌봄 타임라인</h2>
      {!items.length&&<p className="empty">수유나 기저귀 기록을 남겨 보세요.</p>}
      {[...groups].map(([date,group])=><section className="stack" key={date}>
        <h3>{date===summary.date?'오늘':date===addDays(summary.date,-1)?'어제':date<summary.date?'이전 · '+date:date}</h3>
        {group.map(([id,entry])=>{
          const endMs=feedingEndMs(entry)
          const formatKo=(time: string|number)=>new Date(time).toLocaleTimeString('ko-KR',{hour:'numeric',minute:'2-digit'})
          return <article className="list-card care-card" key={id}>
            <div className="spread"><small>{formatKo(entry.time)}{endMs!==null&&` ~ ${formatKo(endMs)}`}
              {entry.source&&<> · <span className="care-source">{sourceLabels[entry.source]}</span></>}</small>
              <div className="button-row"><button className="secondary" onClick={()=>setEdit({id,entry})}>수정</button>
                <button className="secondary" onClick={()=>setDeleting(id)}>삭제</button></div></div>
            <h3>{describeCare(entry)}</h3>
            {entry.kind==='diaper'&&(entry.urineColor||entry.color)&&<div className="care-color-tags">
              {entry.urineColor&&<span className="care-color-tag">
                <span className="color-swatch" style={{backgroundColor:urineColorSwatches[entry.urineColor]}} aria-hidden="true"/>
                소변: {urineColorLabels[entry.urineColor]}
              </span>}
              {entry.color&&<span className="care-color-tag">
                <span className="color-swatch" style={{backgroundColor:colorSwatches[entry.color]}} aria-hidden="true"/>
                대변: {colorLabels[entry.color]}
              </span>}
            </div>}
            {entry.note&&<p>{entry.note}</p>}
            {entry.kind==='diaper'&&entry.photo&&<div className="care-photo-reveal">
              <button type="button" className="secondary care-photo-toggle" aria-expanded={Boolean(revealedPhotos[id])}
                onClick={()=>setRevealedPhotos(prev=>({...prev,[id]:!prev[id]}))}>
                <ImageIcon size={15} aria-hidden="true"/>
                {revealedPhotos[id]?'사진 숨기기':'사진 보기'}
              </button>
              {revealedPhotos[id]&&<img className="care-entry-photo" src={entry.photo} alt="기저귀 기록 사진"/>}
            </div>}
          </article>
        })}
      </section>)}
    </section>
    {edit&&<Modal title="돌봄 기록 수정" close={()=>setEdit(null)}>
      <CareForm initial={edit.entry} editing onSave={entry=>{save(edit.id,entry);setEdit(null)}}/>
    </Modal>}
    {deleting&&<Modal title="돌봄 기록을 삭제할까요?" close={()=>setDeleting(null)}>
      <div className="button-row"><button className="secondary" onClick={()=>setDeleting(null)}>취소</button>
        <button className="primary" onClick={()=>{remove(deleting);setDeleting(null)}}>삭제</button></div>
    </Modal>}
  </div>
}
