import { Login } from "./Login"
import { useCallback,useEffect,useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from './Analytics'
import { DevelopmentTimeline } from './DevelopmentTimeline'
import { Vaccines } from './Vaccines'
import { Assistant, type AssistantPrefill } from './Assistant'
import { HomeVoice } from './VoiceInput'
import { useSpeech } from './lib/tts'
import { buildBabyContext } from './lib/context'
import { applyAssistantRecords } from './lib/assistant-records'
import type { GeminiAction } from './lib/gemini'
import { GrowthJournal,PrintBook } from './Journal'
import { TodayView } from './TodayView'
import { AppHeader,MenuDrawer,type View } from './Shell'
import { McpHub } from './McpHub'
import { babyDay } from './lib/daily'
import { readHome, type Home } from './lib/home'
import { Solids } from './Solids'
import { PatternClock } from './PatternClock'
import { GrowthCharts } from './GrowthCharts'
import { Preferences } from './Preferences'
import { phase,todayISO } from './lib/leaps'
import { summarizeCare,type CareEntry } from './lib/care'
import { makeICS } from './lib/ics'
import { download,localGet,localSet,useData } from './lib/client'
import {
  applyFormulaEligibility,
  deletePumpEntry,
  deleteWeightEntry,
  emptyProfile,
  liveEntries,
  mergeAppState,
  migrateLegacyWeights,
  nextStamp,
  replaceState,
  savePumpEntry,
  saveWeightEntry,
} from './lib/merge'
import type { PumpEntry, PumpRecord } from './lib/pumps'
import type { WeightEntry, WeightRecord } from './lib/weights'
import './style.css'
import './minimal.css'
import './oguai.css'
import './home.css'

const timelineViews = [{id: 'leaps', label: '발달 타임라인'}, {id: 'vaccines', label: '예방·검진'}] as const
const growthTabs=['성장','일기'] as const
function App() {
  const {state,account,last,sync,syncStatus,storageError,change}=useData()
  const speech=useSpeech()
  const [prefill,setPrefill]=useState<AssistantPrefill | null>(null)
  const [home,setHome]=useState(()=>readHome(localGet('oguai:start'),localGet('oguai:priority'),localGet('oguai:palette'),localGet('oguai:stage')))
  const [view,setView]=useState<View>(home.start)
  const [displayError,setDisplayError]=useState(false)
  function updateHome(next:Home) {
    setHome(next)
    try {
      for(const [key,value] of Object.entries(next)) localSet('oguai:'+key,value)
      setDisplayError(false)
    } catch { setDisplayError(true) }
  }
  const [mealStart,setMealStart]=useState<{date:string;add:boolean}|null>(null)
  const [menu,setMenu]=useState(false)
  const [growthTab,setGrowthTab]=useState<(typeof growthTabs)[number]>('성장')
  const [now,setNow]=useState(()=>new Date())
  const day=todayISO(now)
  const [diaryLeap,setDiaryLeap]=useState<number|null>(null)
  const [dark,setDark]=useState(()=>localGet('agigyeol:dark')==='yes')
  const profile=state.profile.value??emptyProfile
  const actual=phase(profile.due,day)
  const diary=liveEntries(state.diary).sort(([,a],[,b])=>b.created-a.created)
  const diaryCounts:Record<number,number>={}
  for(const [,item] of diary) diaryCounts[item.leap]=(diaryCounts[item.leap]??0)+1
  const care=liveEntries(state.care??{})
  const migratedWeightsState=migrateLegacyWeights(state)
  const weights:WeightRecord[]=liveEntries(migratedWeightsState.weights??{}).map(([id,entry])=>({
    id,
    entry,
    at:migratedWeightsState.weights?.[id]?.at,
  }))
  const pumps:PumpRecord[]=liveEntries(state.pumps??{}).map(([id,entry])=>({
    id,
    entry,
    at:state.pumps?.[id]?.at,
  }))
  const careSummary=summarizeCare(care.map(([,item])=>item),now)
  const age=actual.age===null?'교정 주수 미설정':actual.age<0?`예정일까지 ${-actual.age}일`:`교정 ${Math.floor(actual.age/7)}주`
  useEffect(()=>{
    const tick=()=>setNow(new Date())
    const id=setInterval(tick,30000)
    window.addEventListener('focus',tick)
    return ()=>{clearInterval(id);window.removeEventListener('focus',tick)}
  },[])
  useEffect(()=>{
    document.documentElement.dataset.dark=dark?'yes':'no'
    document.documentElement.dataset.palette=home.palette
    document.querySelector('meta[name=theme-color]')?.setAttribute('content',getComputedStyle(document.documentElement).backgroundColor)
  },[dark,home.palette])
  const closeMenu=useCallback(()=>setMenu(false),[])
  function go(next:View){setMealStart(null);if(next!==view)speech.stop();if(next==='growth'){setDiaryLeap(null);setGrowthTab('성장')};setView(next);setMenu(false);window.scrollTo(0,0)}
  function calendar(){download('오구아이-도약.ics',makeICS(profile.due),'text/calendar;charset=utf-8')}
  function updateCare(id:string,value:CareEntry|null) {
    change(x=>({...x,care:{...x.care,[id]:{at:nextStamp(x),value}}}))
    setNow(new Date())
  }
  function saveWeight(id:string,entry:WeightEntry) {
    change(x=>saveWeightEntry(x,id,entry))
    setNow(new Date())
  }
  function removeWeight(id:string) {
    change(x=>deleteWeightEntry(x,id))
    setNow(new Date())
  }
  function savePump(id:string,entry:PumpEntry) {
    change(x=>savePumpEntry(x,id,entry))
    setNow(new Date())
  }
  function removePump(id:string) {
    change(x=>deletePumpEntry(x,id))
    setNow(new Date())
  }
  function saveActions(actions: GeminiAction[], attachedPhoto?: string, fallbackText?: string) {
    if (!actions.length&&!attachedPhoto) return {count:0,undo:()=>{}}
    let commit:ReturnType<typeof applyAssistantRecords>|undefined
    change(current=>{
      commit=applyAssistantRecords(current,actions,actual.index+1,attachedPhoto,fallbackText)
      return commit.state
    })
    if (commit?.count) setNow(new Date())
    return {count:commit?.count??0,undo:()=>{if (commit?.count) change(commit.undo)}}
  }
  function openAI(text: string, photo?: string) {
    setPrefill({id: crypto.randomUUID(), text, photo, autoSend: true})
    go('assistant')
  }
  function saveHomeDiary(text: string, photo?: string) {
    const id = crypto.randomUUID()
    const created = Date.now()
    change(state => ({...state, diary: {...state.diary, [id]: {
      at: nextStamp(state),
      value: {type: photo?'사진':'스토리', leap: actual.index + 1, title: '', text, photo:photo??'', created, source: 'app'},
    }}}))
  }
  if(!account?.email)return <Login account={account}/>
  const openSettings=()=>go('settings')
  const voice = <HomeVoice signedIn={!!account.ai} speech={speech} openSettings={openSettings} send={openAI} save={saveHomeDiary}/>
  const growth = <GrowthCharts state={state} now={now} weights={weights} change={change} saveWeight={saveWeight} removeWeight={removeWeight}/>
  const dayCount=babyDay(profile,day)
  const babyLine=[profile.name,dayCount??(profile.due?age:'')].filter(Boolean).join(' · ')
  return <><div className="app">
    <AppHeader view={view} babyLine={babyLine} openMenu={()=>setMenu(true)} goToday={()=>go('today')} openMcp={()=>go('mcp')}/>
    <MenuDrawer open={menu} close={closeMenu} view={view} go={go} home={home} updateHome={updateHome} displayError={displayError}
      dark={dark} setDark={value=>{setDark(value);try{localSet('agigyeol:dark',value?'yes':'')}catch{/* display still updates */}}}/>
    {storageError&&<p role="alert" className="error">{storageError}</p>}
    <main data-view={view}>
      {view==='today'&&<TodayView state={state} profile={profile} now={now} care={care} pumps={pumps} weights={weights} change={change}
        saveCare={updateCare} savePump={savePump} removePump={removePump} saveWeight={saveWeight} removeWeight={removeWeight}
        priority={home.priority} actual={actual} openView={go} openMeals={(date,add)=>{go('solids');setMealStart({date,add})}}
        voice={voice} onboarding={!state.profile.value&&<section className="onboard"><h2>우리 아기 프로필을 만들어 주세요</h2>
          <p>이름과 출산예정일을 넣으면 생후 일수와 도약 일정이 홈에 나타나요.</p>
          <button className="primary" onClick={openSettings}>아기 프로필 만들기</button></section>}/>}
      {view==='analytics'&&<Analytics entries={care.map(([,item])=>item)} now={now} profile={profile} weights={weights} pumps={pumps}
        onSaveWeight={saveWeight} onDeleteWeight={removeWeight} onToggleEligibility={eligible=>change(x=>applyFormulaEligibility(x,eligible))}
        pattern={<PatternClock state={state} profile={profile} now={now}/>} growth={growth}/>}
      {view==='solids'&&<Solids initial={mealStart} state={state} now={now} change={change}/>}
      {(view==='leaps'||view==='vaccines')&&<div className="timeline-view">
        <div className="tl-segments tl-navigation" role="group" aria-label="성장 · 발달 메뉴">
          {timelineViews.map(({id,label})=><button key={id} aria-pressed={view===id} onClick={()=>go(id)}>{label}</button>)}
        </div>
        {view==='leaps' ? <DevelopmentTimeline key={profile.due} profile={profile} actual={actual} today={day}
          diaryCounts={diaryCounts} openDiary={leap=>{go('growth');setGrowthTab('일기');setDiaryLeap(leap)}}
          settings={openSettings} calendar={calendar}/>
          : <Vaccines profile={profile} state={state} now={now} change={change}/>}
      </div>}
      {view==='growth'&&<div className="stack">
        <div className="compact-segments" role="group" aria-label="성장 · 일기">{growthTabs.map(label=>
          <button key={label} aria-pressed={growthTab===label} onClick={()=>setGrowthTab(label)}>{label}</button>)}</div>
        {growthTab==='성장'?growth:<GrowthJournal profile={profile} items={diary} leap={diaryLeap??actual.index+1} initialLeapFilter={diaryLeap} save={(id,item)=>change(x=>({...x,diary:{...x.diary,[id]:{at:nextStamp(x),value:item}}}))}
          remove={id=>change(x=>({...x,diary:{...x.diary,[id]:{at:nextStamp(x),value:null}}}))}/>}
      </div>}
      {view==='mcp'&&<McpHub email={account.email}/>}
      {view==='settings'&&<Preferences inline profile={profile} saveProfile={p=>{change(x=>({...x,profile:{at:nextStamp(x),value:{...p,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}}}))}} close={()=>go('today')} ready={!!profile.due} account={account} sync={sync} syncStatus={syncStatus} last={last}
        dark={dark} setDark={value=>{setDark(value);try{localSet('agigyeol:dark',value?'yes':'')}catch{/* display still updates */}}} state={state}
        importState={(data,overwrite)=>change(x=>overwrite?replaceState(x,data):mergeAppState(x,data))} calendar={calendar} openMcp={()=>go('mcp')}/>}
      <Assistant active={view==='assistant'} signedIn={!!account.ai} context={buildBabyContext(state,now,age,actual,careSummary)} speech={speech} prefill={prefill} openSettings={openSettings} saveActions={saveActions}/>
    </main>
  </div><PrintBook items={diary} profile={profile} summary={careSummary}/></>
}
createRoot(document.getElementById('root')!).render(<App/>)
if(import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load',()=>{void navigator.serviceWorker.register('/sw.js').catch(()=>{})})
