import { useState } from 'react'
import { Avatar,Modal } from './views'
import { compressedPhoto,download,logout,oauthLogin } from './lib/client'
import { exportCareCsv } from './lib/exportCsv'
import { validDate } from './lib/leaps'
import { emptyProfile,isAppState,mergeAppState,type AppState,type Profile } from './lib/merge'
type Props={profile:Profile;saveProfile:(p:Profile)=>void;close:()=>void;ready:boolean;account:{email:string;identity:boolean;google:boolean}|null;sync:()=>void;syncStatus:string;last:string;dark:boolean;setDark:(v:boolean)=>void;state:AppState;importState:(state:AppState,overwrite:boolean)=>void;calendar:()=>void;openMcp:()=>void;inline?:boolean}
export function Preferences({profile,saveProfile,close,ready,account,sync,syncStatus,last,dark,setDark,state,importState,calendar,openMcp,inline}:Props) {
  const [draft,setDraft]=useState({...profile,birthTime:profile.birthTime??''})
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [photoBusy,setPhotoBusy]=useState(false)
  const [incoming,setIncoming]=useState<AppState|null>(null)
  const [csvFrom,setCsvFrom]=useState('')
  const [csvTo,setCsvTo]=useState('')
  const csvRangeError=(csvFrom&&!validDate(csvFrom))||(csvTo&&!validDate(csvTo))||(csvFrom&&csvTo&&csvFrom>csvTo)
  function downloadCareCsv() {
    if (csvRangeError) return
    const timeZone=profile.timeZone??Intl.DateTimeFormat().resolvedOptions().timeZone
    download('오구아이-돌봄기록.csv',exportCareCsv(state,{from:csvFrom,to:csvTo,timeZone}),'text/csv;charset=utf-8')
  }
  function applyBackup(backup:AppState,overwrite:boolean) {
    const profileRecord=(overwrite?backup:mergeAppState(state,backup)).profile
    importState(backup,overwrite)
    if(overwrite||profileRecord===backup.profile) {
      const imported=profileRecord.value
      setDraft({...imported??emptyProfile,birthTime:imported?.birthTime??''})
    }
    setIncoming(null)
    setNotice('백업을 불러왔어요.')
  }
  const body=<>
    <form className="form setting-block" onSubmit={e=>{e.preventDefault();if(!draft.name.trim()||!validDate(draft.due)){setError('이름과 출산예정일을 확인해 주세요.');return}const wasFirst=!ready;saveProfile({...draft,name:draft.name.trim()});setError('');setNotice('프로필을 저장했어요.');if(wasFirst)close()}}>
      {ready&&<div className="spread"><h3>아기 프로필</h3><Avatar profile={draft}/></div>}
      <label>이름<input required maxLength={60} placeholder="예: 우리 아기" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
      <div className="due-field">
        <label>출산예정일<input required type="date" aria-describedby="due-hint" value={draft.due} onChange={e=>setDraft({...draft,due:e.target.value})}/></label>
        <small id="due-hint">도약 일정은 출산예정일을 기준으로 계산해요.</small>
      </div>
      <label>출산일 (실제 출생일)<input type="date" value={draft.birth} onChange={e=>setDraft({...draft,birth:e.target.value})}/></label>
      <label>태어난 시각<input type="time" value={draft.birthTime} onChange={e=>setDraft({...draft,birthTime:e.target.value})}/></label>
      <details className="extras"><summary>프로필 사진 추가 · 선택</summary>
      <label>프로필 사진<input type="file" accept="image/*" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;setPhotoBusy(true);try{const photo=await compressedPhoto(file);setDraft(value=>({...value,photo}))}catch{setError('사진을 읽을 수 없어요.')}finally{setPhotoBusy(false)}}}/></label>
      {draft.photo&&<button type="button" className="secondary" onClick={()=>setDraft({...draft,photo:''})}>프로필 사진 제거</button>}
      </details>
      <button className="wide primary" disabled={photoBusy||!account}>{ready?'프로필 저장':'도약 일정 보기'}</button>
    </form>
    <details className="extras"><summary>계정 및 동기화</summary><section className="setting-block"><h3>Google 계정 동기화</h3><p>{account?.email||(!account?'로그인 상태 확인 중':!account.identity?'로컬 모드 · Netlify 대시보드에서 Identity와 Google 공급자를 켜 주세요.':!account.google?'Netlify Identity에서 Google 공급자를 켜 주세요.':'Google 계정으로 기록을 여러 기기에 저장할 수 있어요.')}</p>
      {account?.email?<><p>{syncStatus||'동기화 대기 중'}{last&&<><br/>마지막 동기화 {new Date(last).toLocaleString('ko-KR')}</>}</p><div className="button-row"><button className="secondary" onClick={sync}>지금 동기화</button><button className="secondary" onClick={()=>void logout().then(()=>location.reload()).catch(()=>setError('로그아웃에 실패했어요.'))}>로그아웃</button></div></>:<button className="secondary" disabled={!account?.google} onClick={()=>oauthLogin('google')}>Google로 로그인</button>}
      <p>가족 계정은 Netlify의 <code>ALLOWED_EMAILS</code>에 이메일을 쉼표로 구분해 추가할 수 있어요. 기록은 로그인 계정별로 저장돼요.</p>
    </section>
    </details>
    <section className="setting-block mcp-link"><h3>내 AI 연결</h3><p>ChatGPT·Claude에 연결해 말로 기록하고 물어보세요.</p><button type="button" className="secondary" onClick={openMcp}>내 AI 연결 열기</button></section>
    <details className="extras"><summary>화면 및 백업</summary><section className="setting-block form"><h3>화면과 데이터</h3><label className="spread toggle-label">다크 모드<input type="checkbox" checked={dark} onChange={e=>setDark(e.target.checked)}/></label>
      <div className="button-row"><button className="secondary" onClick={()=>download('오구아이-백업.json',JSON.stringify(state,null,2),'application/json')}>JSON 백업</button><button className="secondary" disabled={!validDate(profile.due)} onClick={calendar}>.ics 내보내기</button></div>
      <label>CSV 시작 날짜 (선택)<input type="date" value={csvFrom} onChange={e=>setCsvFrom(e.target.value)}/></label>
      <label>CSV 종료 날짜 (선택)<input type="date" value={csvTo} onChange={e=>setCsvTo(e.target.value)}/></label>
      {csvRangeError&&<p role="alert">CSV 시작·종료 날짜를 확인해 주세요.</p>}
      <div className="button-row"><button type="button" className="secondary" disabled={Boolean(csvRangeError)} onClick={downloadCareCsv}>돌봄 기록 CSV 내보내기</button></div>
      <label>JSON 불러오기<input type="file" accept=".json,application/json" onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;try {if(file.size>12_000_000)throw new Error();const x=JSON.parse(await file.text());if(!isAppState(x))throw new Error();setIncoming(x);setError('')}catch{setIncoming(null);setError('오구아이(또는 아기결) JSON 백업 파일을 선택해 주세요.')}}}/></label>
      {incoming&&<div className="import-choice"><p>병합하면 최신 기록을 유지해요. 덮어쓰면 현재 기록이 백업 내용으로 바뀌어요.</p><div className="button-row">{['병합','덮어쓰기'].map((label,i)=><button key={label} className="secondary" onClick={()=>applyBackup(incoming,i===1)}>{label}</button>)}</div></div>}
    </section>
    </details>
    {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status">{notice}</p>}
  </>
  return inline?<div className="prefs-view">{body}</div>:<Modal title={ready?'설정':'아기 프로필 만들기'} close={close}>{body}</Modal>
}

