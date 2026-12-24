import { useEffect, useState } from 'react'
import { Check, Copy, Sparkles } from 'lucide-react'

export const resolveMcpUrl = () =>
  typeof window !== 'undefined' && /^https?:/.test(window.location.origin)
    ? new URL('/mcp', window.location.origin).href
    : 'https://your-site.netlify.app/mcp'
export const MCP_URL = resolveMcpUrl()
type Connection = {id: string; label: string; prefix: string; kind: 'oauth' | 'key'; createdAt: string; lastUsedAt: string | null}
async function request(method = 'GET', id?: string) {
  const url = '/api/mcp-keys' + (id ? '?id=' + encodeURIComponent(id) : '')
  const response = await fetch(url, {method, cache: 'no-store', credentials: 'same-origin',
    ...(method === 'POST' ? {headers: {'Content-Type': 'application/json'}, body: '{}'} : {})})
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.error)
  return payload
}

const tabs = ['ChatGPT', 'Claude', 'Siri 단축어'] as const
type Tab = (typeof tabs)[number]
const guides: Record<Exclude<Tab, 'Siri 단축어'>, string[]> = {
  ChatGPT: [
    '설정 → 앱 및 커넥터 → 고급 설정에서 개발자 모드를 켜요.',
    '새 앱(커넥터)을 만들고 이름은 “오구아이”, MCP 서버 URL에 위 주소를 붙여넣어요.',
    '인증 방식은 OAuth를 고르고 만들기를 눌러요.',
    'Google 로그인 화면에서 내 계정으로 승인하면 연결돼요.',
    '새 대화의 + 메뉴에서 오구아이를 켜고 말을 걸어 보세요.',
  ],
  Claude: [
    '설정 → 커넥터에서 커스텀 커넥터 추가를 눌러요.',
    '이름은 “오구아이”, 서버 URL에 위 주소를 붙여넣고 추가해요.',
    '연결을 눌러 Google 로그인으로 승인해요.',
    '새 대화에서 오구아이 커넥터를 켜면 바로 쓸 수 있어요.',
  ],
}
const examples = [
  ['분유 60ml 먹였어', '수유 기록'],
  ['열 38.1도 타이레놀 2.5ml', '체온과 약 기록'],
  ['낮잠 30분 잤어', '수면 기록'],
  ['오늘 얼마나 먹었어?', '오늘 요약 질문'],
] as const
const shortcutExamples = [
  ['분유 60mL', {kind: 'feeding', method: 'formula', amountMl: 60}],
  ['소변 기록', {kind: 'diaper', diaperType: 'pee'}],
  ['체온 + 약', {kind: 'temp', tempC: 38.1, medicine: '타이레놀', dose: '2.5ml'}],
  ['수면 시작', {kind: 'sleep', action: 'start', sleepKind: 'nap'}],
  ['수면 종료', {kind: 'sleep', action: 'stop'}],
  ['오늘 요약', {kind: 'summary'}],
] as const

export function McpHub({email}: {email: string}) {
  const [tab, setTab] = useState<Tab>('ChatGPT')
  const [connections, setConnections] = useState<Connection[]>([])
  const [issued, setIssued] = useState<{id: string; key: string} | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [copied, setCopied] = useState('')
  useEffect(() => {
    if (!email) return
    let active = true
    setBusy(true)
    void request().then(body => {if (active) setConnections(body.connections)})
      .catch(() => {if (active) setMessage('연결 목록을 불러올 수 없어요.')})
      .finally(() => {if (active) setBusy(false)})
    return () => {active = false}
  }, [email])
  async function copy(value: string, label: string) {
    try {await navigator.clipboard.writeText(value); setCopied(label); setMessage('')}
    catch {setCopied(''); setMessage('복사하지 못했어요. 표시된 값을 길게 눌러 복사해 주세요.')}
  }
  async function modify(id?: string) {
    setBusy(true); setMessage('')
    try {
      if (id) {
        await request('DELETE', id)
        setConnections(list => list.filter(connection => connection.id !== id))
        setIssued(current => current?.id === id ? null : current)
      } else {
        setIssued(null)
        const body = await request('POST')
        setIssued({id: body.connection.id, key: body.key})
        setConnections(list => [body.connection, ...list])
      }
    } catch (error) {setMessage(error instanceof Error ? error.message : '연결을 변경하지 못했어요.')}
    finally {setBusy(false)}
  }
  const mcpUrl = resolveMcpUrl()
  const quickUrl = new URL('/api/quick', mcpUrl).href
  const CopyLabel = ({id}: {id: string}) => copied === id ? <><Check size={15}/> 복사됨</> : <><Copy size={15}/> 복사</>
  return <div className="mcp-hub">
    <section className="mcp-lead">
      <Sparkles size={22} strokeWidth={2.2}/>
      <p>내 ChatGPT·Claude에 연결해 <b>말로 기록하고 물어보세요</b></p>
    </section>
    <section className="mcp-url" aria-label="MCP 서버 주소">
      <span className="field-label" id="mcp-url-label">MCP 서버 주소</span>
      <div><code id="mcp-url" className="url-box" tabIndex={0} aria-labelledby="mcp-url-label">{mcpUrl}</code>
        <button className="copy-btn" onClick={() => void copy(mcpUrl, 'url')}><CopyLabel id="url"/></button></div>
    </section>
    <div className="seg" role="tablist" aria-label="연결 방법">{tabs.map(name =>
      <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>{name}</button>)}</div>
    <section role="tabpanel" className="mcp-guide">
      {tab !== 'Siri 단축어' ? <ol>{guides[tab].map(step => <li key={step}>{step}</li>)}</ol> : <>
        <ol>
          <li>아래 연결 키를 발급해 두세요. 키는 발급할 때 한 번만 보여요.</li>
          <li>단축어 앱에서 ‘URL 콘텐츠 가져오기’를 추가하고 메서드를 POST로 골라요.</li>
          <li>헤더에 <code>Authorization</code>, 값에 <code>Bearer agk_…</code>를 넣어요.</li>
          <li>요청 본문을 JSON으로 두고 아래 예시 중 하나를 붙여넣어요. 오늘 요약은 응답의 <code>speech</code> 값을 ‘텍스트 말하기’에 연결해요.</li>
        </ol>
        <div className="mcp-url inline"><span className="field-label">요청 주소</span>
          <div><code id="quick-url" className="url-box" tabIndex={0}>{quickUrl}</code>
            <button className="copy-btn" onClick={() => void copy(quickUrl, 'quick')}><CopyLabel id="quick"/></button></div></div>
        <ul className="shortcut-list">{shortcutExamples.map(([label, body]) => <li key={label}>
          <div><strong>{label}</strong><code>{JSON.stringify(body)}</code></div>
          <button className="copy-btn" aria-label={`${label} JSON 복사`} onClick={() => void copy(JSON.stringify(body), label)}><CopyLabel id={label}/></button>
        </li>)}</ul>
      </>}
    </section>
    <section className="mcp-examples" aria-label="이렇게 말해 보세요">
      <h2>이렇게 말해 보세요</h2>
      <ul>{examples.map(([text, what]) => <li key={text}><q>{text}</q><small>{what}</small></li>)}</ul>
    </section>
    <section className="mcp-keys" aria-label="연결 관리">
      <div className="spread"><h2>연결 관리</h2>
        {email && <button className="secondary" disabled={busy} onClick={() => void modify()}>연결 키 발급</button>}</div>
      {!email && <p className="dim">Google 계정으로 로그인하면 연결 키를 발급할 수 있어요.</p>}
      {issued && <div className="issued"><span className="field-label">새 연결 키 · 지금만 보여요</span>
        <div><code id="issued-key" className="url-box" tabIndex={0}>{issued.key}</code>
          <button className="copy-btn" onClick={() => void copy(issued.key, 'key')}><CopyLabel id="key"/></button></div></div>}
      {email && !connections.length && !busy && <p className="dim">아직 연결된 곳이 없어요. ChatGPT나 Claude에서 위 단계를 따라 연결해 보세요.</p>}
      <ul className="conn-list">{connections.map(item => <li key={item.id}>
        <div><strong>{item.label}</strong>
          <small>{item.kind === 'oauth' ? 'OAuth 연결' : `연결 키 ${item.prefix}…`} · 발급 {new Date(item.createdAt).toLocaleDateString('ko-KR')}
            {item.lastUsedAt && ` · 최근 사용 ${new Date(item.lastUsedAt).toLocaleDateString('ko-KR')}`}</small></div>
        <button className="secondary danger" aria-label={item.label + ' 해제'} disabled={busy} onClick={() => void modify(item.id)}>해제</button>
      </li>)}</ul>
    </section>
    {message && <p role="status" className="error">{message}</p>}
  </div>
}
