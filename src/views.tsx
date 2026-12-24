import { useEffect,useId,useRef,useState,type ReactNode } from 'react'
import { ArrowRight,BookHeart,CalendarDays,Check,ChevronLeft,ChevronRight,CloudLightning,CloudSun,Compass,Info,Settings,Timer, X } from 'lucide-react'
import { Listen } from './Assistant'
import type { Speech } from './lib/tts'
import { Art } from './Art'
import { categories,leaps } from './data/leaps'
import { daysBetween,leapDates,phase,todayISO,validDate,windows } from './lib/leaps'
import type { Profile } from './lib/merge'
export type Section='징후'|'능력'|'놀이 시간'
export const sections:Section[]=['징후','능력','놀이 시간']
export const shortDate=(value:string)=>value.slice(5).replace('-','.')
export function Avatar({profile}:{profile:Profile}) {
  return <span className="avatar">{profile.photo?<img src={profile.photo} alt="아기 사진"/>:profile.name.trim().slice(0,1)||'✿'}</span>
}
export function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null)
  const titleId=useId()
  useEffect(()=>{ref.current?.showModal()},[])
  return <dialog ref={ref} className="modal" aria-labelledby={titleId} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div className="modal-inner"><header className="spread"><h2 id={titleId}>{title}</h2><button className="icon" aria-label="닫기" onClick={close}><X size={21}/></button></header>{children}</div>
  </dialog>
}
export function CheckButton({checked,toggle,label}:{checked:boolean;toggle:()=>void;label:string}) {
  return <button className="check" aria-label={label} aria-pressed={checked} onClick={toggle}>{checked?<Check size={17}/>:null}</button>
}
type HomeProps={profile:Profile;actual:ReturnType<typeof phase>;selected:number|null;select:(i:number|null)=>void;storm:boolean;setStorm:(v:boolean)=>void;settings:()=>void;counts:number[];openSection:(s:Section)=>void;diary:()=>void;chart:()=>void;care:ReactNode;speech:Speech;signedIn:boolean;voiceCard:ReactNode}
export function Home({profile,actual,selected,select,storm,setStorm,settings,counts,openSection,diary,chart,care,speech,signedIn,voiceCard}:HomeProps) {
  const index=selected??actual.index
  const leap=leaps[index]
  const timeline=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const item=timeline.current?.querySelector<HTMLElement>(`[data-leap="${Math.max(0,index)}"]`)
    if(item&&timeline.current)timeline.current.scrollLeft=item.offsetLeft
  },[index])
  const preview=selected!==null
  const actualStorm=preview?true:actual.storm
  const [start,end]=validDate(profile.due)&&index>=0?leapDates(profile.due,index):['','']
  const stage=index<0&&!storm?'서로 알아가는 시간':storm?'까다로운 단계':'맑은 단계'
  const storyTitle=storm?'토닥임이 필요한 날':index<0?'우리의 첫걸음을 기다려요':'새로운 모습을 발견하는 날'
  const story=storm?'작은 자극에도 예민해지거나 익숙한 품을 더 자주 찾을 수 있어요. 편안한 공간에서 한 번에 하나씩 경험하고, 쉬고 싶다는 신호를 기다려 주세요.':leap?.description||'아기가 편해하는 표정과 몸짓을 천천히 알아가며 익숙한 목소리로 말을 건네 보세요.'
  if(!profile.due&&!preview) return <>
    <section className="welcome">
      <Art/>
      <div className="intro">
        <h1>첫 도약은 언제일까요?</h1>
        <p>출산예정일을 기준으로 우리 아기의<br/>도약 일정과 시기별 놀이를 확인해 보세요.</p>
        <button className="primary wide" onClick={settings}>아기 프로필 만들기 <ArrowRight size={17}/></button>
        <button className="explore" onClick={()=>select(0)}>첫 도약 미리 보기 <ChevronRight size={15}/></button>
      </div>
    </section>
    {care}
    {voiceCard}
  </>
  return <>
    {preview&&<button className="back-today" onClick={()=>select(null)}><ChevronLeft size={16}/>{profile.due?'오늘로 돌아가기':'시작 화면으로'}</button>}
    {care}
    <section className="hero">
      <div className="spread hero-top">
        <div className="hero-badge">{storm?<CloudLightning size={30}/>:<CloudSun size={31}/>}</div>
        <div className="hero-title"><div className="kicker">{leap?`도약 ${leap.number}`:actual.remaining!==null?`첫 도약 D-${actual.remaining}`:'첫 도약을 기다려요'}</div><h1>{leap?.title||'도약 준비 중'}</h1>
        <label className="pick-leap">다른 도약 보기 <ChevronRight size={14}/><select aria-label="도약 미리보기" value={selected??'today'} onChange={e=>select(e.target.value==='today'?null:Number(e.target.value))}>
          <option value="today">{profile.due?'오늘의 도약':'시작 화면'}</option>{leaps.map((item,i)=><option key={item.number} value={i}>도약 {item.number} · {item.title}</option>)}
        </select></label></div>
        <button className="avatar-button" onClick={settings} aria-label="아기 프로필 및 설정"><Avatar profile={profile}/><span><Settings size={13}/></span></button>
      </div>
      <div className="stats">{[...sections,'일기'].map((label,i)=>{const Icon=[CloudLightning,CloudSun,Timer,BookHeart][i];return <button key={label} onClick={()=>i===3?diary():openSection(sections[i])}><strong><Icon size={15}/>{counts[i]}</strong>{label}</button>})}</div>
      <div className="timeline-head"><span><CalendarDays size={14}/> 도약 일정</span><button onClick={chart} aria-label="도약 차트 열기"><ChevronRight size={17}/></button></div>
      <div ref={timeline} className="timeline" aria-label="가로로 스크롤하는 도약 타임라인">
        {windows.map(([a,b],i)=>{
          const active=i===actual.index
          const sunnyEnd=windows[i+1]?.[0]??b+5
          const pos=Math.max(0,Math.min(99,((actual.age??0)/7-a)/(sunnyEnd-a)*100))
          return <button key={i} data-leap={i} className="timeline-item" onClick={()=>select(i)} aria-pressed={i===index}>
            <span>도약 {i+1}</span><span className="track"><i style={{flex:b-a}}><CloudLightning size={15}/></i><b style={{flex:sunnyEnd-b}}><CloudSun size={15}/></b>{active&&actual.age!==null&&<em style={{left:pos+'%'}}><span>오늘</span></em>}</span>
            <small>{validDate(profile.due)?leapDates(profile.due,i).map(shortDate).join('  –  '):`${a} – ${b}주`}</small>
          </button>
        })}
      </div>
    </section>
    {voiceCard}
    <section className="phase">
      <div className="spread"><div><div className="kicker">{preview||storm!==actualStorm?'단계 미리보기':'현재 단계'}</div><h2>{stage}</h2></div>
      <div className="switch" aria-label="단계 보기"><button aria-pressed={storm} aria-label="까다로운 단계" onClick={()=>setStorm(true)}><CloudLightning size={19}/></button><button aria-pressed={!storm} aria-label="맑은 단계" onClick={()=>setStorm(false)}><CloudSun size={19}/></button></div></div>
      <p className="phase-date">{preview||storm!==actualStorm?(start?`${shortDate(start)}부터 · ${shortDate(end)} 맑은 구간 시작`:'예정일을 입력하면 날짜가 표시돼요.'):
      actual.remaining!==null?`${actual.remaining}일 후 ${actualStorm?'맑은 단계가 시작돼요.':index<0?'첫 도약이 시작돼요.':'다음 도약이 시작돼요.'}`:profile.due?'10개 도약 흐름을 모두 지났어요.':'예정일을 입력하면 도약을 계산해요.'}</p>
      <div className="story-card"><Art variant={index+1} storm={storm}/><div><h3>{storyTitle}</h3><p>{story}</p>
        <Listen speech={speech} id="home-story" text={`${storyTitle}. ${story}`} signedIn={signedIn}/>
      </div></div>
      <p className="note"><Info size={16}/> 예정일 기반 참고 가이드예요. 아기마다 1~2주 이상 차이가 날 수 있고 발달의 속도와 순서는 다양해요.</p>
    </section>
  </>
}
export function Chart({profile,actual,select,calendar}:{profile:Profile;actual:ReturnType<typeof phase>;select:(index:number)=>void;calendar:()=>void}) {
  const [dates,setDates]=useState(false)
  const [legend,setLegend]=useState(false)
  const hasDate=validDate(profile.due)
  return <><section className="page-head"><div className="kicker"><Compass size={15}/> 성장 지도</div><h1>도약 차트</h1><p>{actual.age===null?'예정일을 설정하면 달력 날짜가 계산돼요.':`예정일 기준 ${actual.age<0?`D-${-actual.age}`:`교정 ${Math.floor(actual.age/7)}주 ${actual.age%7}일`}`}</p>
    {profile.birth&&<p>출산일 {profile.birth}{profile.birthTime&&` · 태어난 시각 ${profile.birthTime}`}</p>}
    {!profile.birth&&profile.birthTime&&<p>태어난 시각 {profile.birthTime}</p>}
    <div className="button-row"><button className="secondary" onClick={()=>setLegend(true)}>범례 보기</button><button className="secondary" disabled={!hasDate} onClick={calendar}><CalendarDays size={16}/> .ics 캘린더 저장</button></div></section>
    <div className="segments"><button aria-pressed={!dates} onClick={()=>setDates(false)}>주간 표시</button><button aria-pressed={dates} disabled={!hasDate} onClick={()=>setDates(true)}>날짜 표시</button></div>
    <div className="chart-list">{windows.map(([a,b],i)=>{
      const [start,end]=hasDate?leapDates(profile.due,i):['','']
      const sunnyEnd=windows[i+1]?.[0]??b+5
      const today=actual.index===i
      return <button className="chart-row" key={a} onClick={()=>select(i)}><span className="spread"><strong>도약 {i+1} <span>{leaps[i].title}</span></strong>{today?<span className="today-tag">오늘</span>:<ChevronRight size={16}/>}</span>
        <span className="track"><i style={{flex:b-a}}><CloudLightning size={16}/></i><b style={{flex:sunnyEnd-b}}><CloudSun size={16}/></b>
        {today&&actual.age!==null&&<em style={{left:Math.min(99,(daysBetween(profile.due,todayISO())/7-a)/(sunnyEnd-a)*100)+'%'}}/>}</span>
        <small>{dates&&hasDate?`${shortDate(start)} – ${shortDate(end)}`:`${a} – ${b}주`} · 폭풍</small><small className="sunny-date">{dates&&hasDate
          ? `${shortDate(end)}${i<9?' – '+shortDate(leapDates(profile.due,i+1)[0]):'부터'}`
          : `${b}주${i<9?' – '+sunnyEnd+'주':'부터'}`} · 맑음</small></button>
    })}</div>
    {legend&&<Modal title="차트 범례" close={()=>setLegend(false)}><p><CloudLightning size={18}/> 앰버 · 까다로운 시기로 예상되는 구간</p><p><CloudSun size={18}/> 세이지 · 맑은 시기로 예상되는 구간</p><p>점선과 오늘 배지로 현재 위치를 확인해요.</p></Modal>}
  </>
}
export function Activities({index,setIndex,section,setSection,checks,toggle,playTarget,setPlayTarget,profile}:{index:number;setIndex:(i:number)=>void;section:Section;setSection:(s:Section)=>void;checks:Record<string,boolean>;toggle:(id:string)=>void;playTarget:string;setPlayTarget:(s:string)=>void;profile:Profile}) {
  const [category,setCategory]=useState('전체')
  const leap=leaps[index]
  const completed=leap.plays.filter(item=>checks[item.id]).length
  useEffect(()=>{if(section==='놀이 시간'&&playTarget){document.getElementById(playTarget)?.scrollIntoView({block:'start',behavior:'smooth'});setPlayTarget('')}},[section,playTarget,setPlayTarget])
  return <><section className="page-head"><div className="kicker">성장 관찰</div><h1>능력과 놀이</h1><div className="stepper"><button aria-label="이전 도약" disabled={index===0} onClick={()=>setIndex(index-1)}><ChevronLeft size={19}/></button><strong>도약 {index+1} · {leap.title}</strong><button aria-label="다음 도약" disabled={index===9} onClick={()=>setIndex(index+1)}><ChevronRight size={19}/></button></div></section>
    <div className="segments">{sections.map(s=><button key={s} aria-pressed={section===s} onClick={()=>setSection(s)}>{s}</button>)}</div>
    {section==='징후'&&<div className="stack">{leap.signs.map(item=><article className="list-card sign" key={item.id}><div className="spread"><h3>{item.title}</h3><CheckButton checked={!!checks[item.id]} toggle={()=>toggle(item.id)} label={item.title}/></div><p>{item.tip}</p></article>)}</div>}
    {section==='능력'&&<><div className="filters">{['전체',...categories].map(c=><button key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c}</button>)}</div>
      <div className="stack">{leap.skills.filter(item=>category==='전체'||item.category===category).map(item=><article className="list-card skill" key={item.id}><div className="spread"><div><small>{item.category}</small><h3>{item.title}</h3></div><CheckButton checked={!!checks[item.id]} toggle={()=>toggle(item.id)} label={item.title}/></div><button className="card-foot" onClick={()=>{setPlayTarget(leap.plays[item.play].id);setSection('놀이 시간')}}>보기 놀이 <ChevronRight size={16}/></button></article>)}</div></>}
    {section==='놀이 시간'&&<><div className="progress"><label htmlFor="play-progress">완료 {completed}/{leap.plays.length}</label><progress id="play-progress" value={completed} max={leap.plays.length}/></div><div className="stack">{leap.plays.map((item,i)=>{const n=profile.name.trim();const last=n?n.charCodeAt(n.length-1):0;const withBaby=n?(last>=0xac00&&last<=0xd7a3&&(last-0xac00)%28>0?`${n}과 함께해요. `:`${n}와 함께해요. `):'';return <article className="story-card play" id={item.id} key={item.id}><Art variant={i} storm={i%2===1}/><div><div className="spread"><div><small>놀이 시간 {i+1}</small><h3>{item.title}</h3></div><CheckButton checked={!!checks[item.id]} toggle={()=>toggle(item.id)} label={item.title}/></div><p>{withBaby}{item.tip}</p></div></article>})}</div></>}
  </>
}
