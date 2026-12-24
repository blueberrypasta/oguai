import { useState,type ReactNode } from 'react'
import { ArrowRight,BookOpen,Camera,Check,CloudLightning,Filter,Heart,PenLine,Printer,Sparkles,Timer,Trash2 } from 'lucide-react'
import { Avatar,Modal } from './views'
import { compressedPhoto } from './lib/client'
import { diaryTypes,type Diary,type DiaryType,type Profile } from './lib/merge'
import { TodayCare } from './Care'
import { sourceLabels,type CareSummary } from './lib/care'
export function PrintBook({profile,items,summary}:{profile:Profile;items:[string,Diary][];summary:CareSummary}) {
  return <section className="print-book"><h1>{profile.name||'아기'}의 성장 일기</h1><TodayCare summary={summary}/>{items.map(([id,item])=><article key={id}><p>{new Date(item.created).toLocaleDateString('ko-KR')} · {item.type} · {item.leap?`도약 ${item.leap}`:'도약 준비'}</p><h2>{item.title}</h2>{item.photo&&<img src={item.photo} alt="기록 사진"/>}<p>{item.text}</p></article>)}<p className="print-brand">오구아이 OguAi · AI 육아 기록</p></section>
}
export function Journal({care,showCare,select,children}:{care:ReactNode;showCare:boolean;select:(value:boolean)=>void;children:ReactNode}) {
  return <><div className="segments" aria-label="일기 기록 종류">
    <button aria-pressed={showCare} onClick={()=>select(true)}>수유·기저귀</button>
    <button aria-pressed={!showCare} onClick={()=>select(false)}>성장 일기</button>
  </div>{showCare?care:children}</>
}
export function GrowthJournal({profile,items,leap,initialLeapFilter,save,remove}:{profile:Profile;items:[string,Diary][];leap:number;initialLeapFilter?:number|null;save:(id:string,item:Diary)=>void;remove:(id:string)=>void}) {
  const [type,setType]=useState<DiaryType>('스토리')
  const [typeFilter,setTypeFilter]=useState('')
  const [leapFilter,setLeapFilter]=useState(initialLeapFilter == null ? '' : String(initialLeapFilter))
  const [edit,setEdit]=useState<{id:string;item:Diary}|null>(null)
  const [deleting,setDeleting]=useState<string|null>(null)
  const [error,setError]=useState('')
  const [photoBusy,setPhotoBusy]=useState(false)
  const icons=[BookOpen,Camera,CloudLightning,Sparkles,Heart,Timer]
  const update=(fields:Partial<Diary>)=>setEdit(current=>current&&({...current,item:{...current.item,...fields}}))
  return <><section className="page-head"><div className="journal-head"><Avatar profile={profile}/><div><div className="kicker">우리 아기의 기록</div><h1>일기 주제 · {profile.name||'아기'}</h1></div></div><button className="wide primary" onClick={()=>window.print()}><Printer size={17}/> PDF 다이어리 생성</button></section>
    <div className="journal-grid">{diaryTypes.map((label,i)=>{const Icon=icons[i];return <button key={label} aria-pressed={type===label} onClick={()=>setType(label)}><span className="indicator">{type===label&&<Check size={12}/>}</span><Icon size={24}/>{label}</button>})}</div>
    <button className="wide primary start" onClick={()=>{setError('');setEdit({id:crypto.randomUUID(),item:{type,leap,title:'',text:'',photo:'',created:Date.now()}})}}>시작 <ArrowRight size={17}/></button>
    <div className="journal-filter"><Filter size={17}/><span>필터</span><select aria-label="일기 유형 필터" value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}><option value="">모든 유형</option>{diaryTypes.map(x=><option key={x}>{x}</option>)}</select><select aria-label="일기 도약 필터" value={leapFilter} onChange={e=>setLeapFilter(e.target.value)}><option value="">모든 도약</option><option value="0">도약 준비</option>{Array.from({length:10},(_,i)=><option key={i} value={i+1}>도약 {i+1}</option>)}</select></div>
    <div className="stack">{items.filter(([,item])=>(!typeFilter||item.type===typeFilter)&&(!leapFilter||item.leap===Number(leapFilter))).map(([id,item])=><article className="list-card entry" key={id}><div className="spread"><small>{item.type} · {item.leap?`도약 ${item.leap}`:'도약 준비'} · {new Date(item.created).toLocaleDateString('ko-KR')}{item.source&&<> · <span className="care-source">{sourceLabels[item.source]}</span></>}</small><div className="button-row"><button className="icon" aria-label="일기 수정" onClick={()=>{setError('');setEdit({id,item})}}><PenLine size={16}/></button><button className="icon" aria-label="일기 삭제" onClick={()=>setDeleting(id)}><Trash2 size={16}/></button></div></div><h3>{item.title}</h3>{item.photo&&<img src={item.photo} alt="기록 사진"/>}<p>{item.text}</p></article>)}</div>
    {!items.length&&<p className="empty">오늘 기억하고 싶은 순간을 한 줄 남겨 보세요.</p>}
    {edit&&<Modal title={edit.item.type+' 기록'} close={()=>setEdit(null)}><form className="form" onSubmit={e=>{e.preventDefault();if(!edit.item.title.trim())return;save(edit.id,{...edit.item,title:edit.item.title.trim()});setEdit(null)}}>
      <label>제목<input required maxLength={100} placeholder="오늘의 작은 발견" value={edit.item.title} onChange={e=>update({title:e.target.value})}/></label>
      <label>도약<select value={edit.item.leap} onChange={e=>update({leap:Number(e.target.value)})}><option value="0">도약 준비</option>{Array.from({length:10},(_,i)=><option key={i} value={i+1}>도약 {i+1}</option>)}</select></label>
      <label>내용<textarea rows={4} maxLength={8000} placeholder="기억하고 싶은 순간을 적어 보세요." value={edit.item.text} onChange={e=>update({text:e.target.value})}/></label>
      <label>사진 첨부<input type="file" accept="image/*" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;setPhotoBusy(true);setError('');try{update({photo:await compressedPhoto(file)})}catch{setError('사진을 읽을 수 없어요.')}finally{setPhotoBusy(false)}}}/></label>
      {edit.item.photo&&<div className="photo-preview"><img alt="첨부 사진 미리보기" src={edit.item.photo}/><button type="button" className="secondary" onClick={()=>update({photo:''})}>사진 제거</button></div>}
      {error&&<p role="alert">{error}</p>}<button className="wide primary" disabled={photoBusy}>저장</button>
    </form></Modal>}
    {deleting&&<Modal title="일기를 삭제할까요?" close={()=>setDeleting(null)}><p>동기화한 기기에서도 이 기록이 삭제돼요.</p><div className="button-row"><button className="secondary" onClick={()=>setDeleting(null)}>취소</button><button className="primary" onClick={()=>{remove(deleting);setDeleting(null)}}>삭제</button></div></Modal>}
  </>
}
