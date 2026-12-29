import { useEffect, useRef } from 'react'
import {
  BookHeart, ChartNoAxesColumn, ChevronLeft, CloudSun, Menu, MessageCircle, Moon, Settings, Sparkles, Sun, Syringe, Utensils, X, CalendarCheck,
} from 'lucide-react'
import { starts, palettes, priorities, type Palette, type Home } from './lib/home'

export type View = 'today' | 'analytics' | 'leaps' | 'vaccines' | 'solids' | 'growth' | 'assistant' | 'mcp' | 'settings'
export const viewTitles: Record<View, string> = {
  today: '오늘', analytics: '분석', leaps: '성장 · 발달', vaccines: '예방·검진', solids: '이유식', growth: '키 · 체중 · 일기', assistant: 'AI 대화', mcp: '내 AI 연결', settings: '설정',
}

/** OguAi mark: a smiling face with a four-point sparkle, drawn to match public/icon.svg. */
export function BrandMark({size = 28}: {size?: number}) {
  return <svg className="brand-mark" width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
    <rect width="512" height="512" rx="120" fill="#E38562"/>
    <circle cx="228" cy="300" r="164" fill="#FFF5EC"/>
    <path d="M156 288q24-30 48 0M252 288q24-30 48 0M202 340q26 30 52 0" fill="none" stroke="#2B1A12" strokeWidth="22" strokeLinecap="round"/>
    <path className="brand-sparkle" d="M396 50c5 50 30 74 78 78-48 4-73 28-78 78-5-50-30-74-78-78 48-4 73-28 78-78z" fill="#141B29"/>
  </svg>
}

type HeaderProps = {view: View; babyLine: string; openMenu: () => void; goToday: () => void; openMcp: () => void}
export function AppHeader({view, babyLine, openMenu, goToday, openMcp}: HeaderProps) {
  const home = view === 'today'
  return <header className="shell-bar">
    {home ? <div className="brand">
      <BrandMark/>
      <div><strong>오구아이</strong>{babyLine && <small>{babyLine}</small>}</div>
    </div> : <div className="back">
      <button className="back-btn" onClick={goToday} aria-label="오늘로 돌아가기"><ChevronLeft size={20}/> 오늘</button>
      <h1>{viewTitles[view]}</h1>
    </div>}
    <div className="bar-actions">
      {home && <button className="ai-pill" onClick={openMcp}><Sparkles size={14} strokeWidth={2.4}/> AI 연결</button>}
      <button className="menu-btn" aria-label="메뉴 열기" aria-haspopup="dialog" onClick={openMenu}><Menu size={21}/></button>
    </div>
  </header>
}

const navItems: {view: View; label: string; hint?: string; Icon: typeof Sun}[] = [
  {view: 'today', label: '오늘', Icon: CalendarCheck},
  {view: 'analytics', label: '분석', hint: '24시간 패턴 · AAP', Icon: ChartNoAxesColumn},
  {view: 'leaps', label: '성장 · 발달', hint: '타임라인 · 도약', Icon: CloudSun},
  {view: 'vaccines', label: '예방·검진', hint: '접종 · 예방 주사 · 검사 · 검진', Icon: Syringe},
  {view: 'solids', label: '이유식', Icon: Utensils},
  {view: 'growth', label: '키 · 체중 · 일기', Icon: BookHeart},
  {view: 'assistant', label: 'AI 대화', Icon: MessageCircle},
  {view: 'settings', label: '설정', Icon: Settings},
]
type DrawerProps = {
  open: boolean; close: () => void; view: View; go: (view: View) => void
  home: Home; updateHome: (next: Home) => void; displayError: boolean; dark: boolean; setDark: (value: boolean) => void
}
/** Slide-over menu: backdrop, Escape to close, focus trapped while open and restored on close. */
export function MenuDrawer({open, close, view, go, home, updateHome, displayError, dark, setDark}: DrawerProps) {
  const panel = useRef<HTMLElement>(null)
  const opener = useRef<Element | null>(null)
  useEffect(() => {
    if (!open) return
    opener.current = document.activeElement
    panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {event.preventDefault(); close(); return}
      if (event.key !== 'Tab' || !panel.current) return
      const focusable = [...panel.current.querySelectorAll<HTMLElement>('button:not(:disabled),[href],input,select')]
      const first = focusable[0], last = focusable.at(-1)!
      if (event.shiftKey && document.activeElement === first) {event.preventDefault(); last.focus()}
      else if (!event.shiftKey && document.activeElement === last) {event.preventDefault(); first.focus()}
    }
    document.addEventListener('keydown', onKey)
    return () => {document.removeEventListener('keydown', onKey); (opener.current as HTMLElement | null)?.focus?.()}
  }, [open, close])
  return <div className="drawer-root" data-open={open} aria-hidden={!open}>
    <div className="drawer-backdrop" onClick={close}/>
    <aside ref={panel} className="drawer" role="dialog" aria-modal="true" aria-label="메뉴" inert={!open}>
      <div className="drawer-head"><span><BrandMark size={24}/> 오구아이 <small>AI 육아 기록</small></span>
        <button className="menu-btn" aria-label="메뉴 닫기" onClick={close}><X size={20}/></button></div>
      <button className="drawer-mcp" data-autofocus aria-current={view === 'mcp' ? 'page' : undefined} onClick={() => go('mcp')}>
        <Sparkles size={20} strokeWidth={2.2}/>
        <span><strong>내 AI 연결</strong><small>ChatGPT · Claude MCP</small></span>
      </button>
      <section className="customize" aria-label="화면 설정">
        <label>앱 시작 화면
          <select value={home.start} onChange={e=>updateHome({...home,start:e.target.value as Home['start']})}>
            {starts.map(id=><option key={id} value={id}>{viewTitles[id]}</option>)}
          </select>
        </label>
        <label>오늘 맨 위에
          <select value={home.priority} onChange={e=>updateHome({...home,priority:e.target.value as Home['priority']})}>
            {Object.entries(priorities).map(([id,title])=><option key={id} value={id}>{title}</option>)}
          </select>
        </label>
        <div className="swatches" role="group" aria-label="색상 테마">
          {(Object.keys(palettes) as Palette[]).map(id=><button key={id} data-tone={id}
            aria-pressed={id===home.palette} onClick={()=>updateHome({...home,palette:id})}>
            <i aria-hidden="true">{id===home.palette?'✓':''}</i>{palettes[id]}</button>)}
        </div>
        {displayError ? <small role="alert">설정을 저장할 수 없어 이번에만 적용해요.</small> :
          <small>이 기기에 저장돼요. 시작 화면은 앱을 새로 열 때 적용돼요.</small>}
        <button className="preview-home" onClick={()=>go(home.start)}>{viewTitles[home.start]} 열기</button>
      </section>
      <ul className="drawer-nav">{navItems.map(({view: target, label, hint, Icon}) => <li key={target}>
        <button aria-current={view === target ? 'page' : undefined} onClick={() => go(target)}>
          <i className="drawer-nav-icon" aria-hidden="true"><Icon size={18} strokeWidth={1.9}/></i><span>{label}{hint && <small>{hint}</small>}</span></button>
      </li>)}</ul>
      <button className="drawer-dark" role="switch" aria-checked={dark} onClick={() => setDark(!dark)}>
        {dark ? <Moon size={19}/> : <Sun size={19}/>}<span>다크 모드</span><i aria-hidden="true"/>
      </button>
    </aside>
  </div>
}
