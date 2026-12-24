import { Check, ChevronDown } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

export function useTimelineFocus(anchor: number, resetKey: string, onNavigate?: () => void) {
  const [selection, setSelection] = useState(() => ({index: anchor, resetKey, collapsed: false, interactive: false}))
  const nodes = useRef(new Map<number, HTMLLIElement>())
  if (selection.resetKey !== resetKey) {
    setSelection({index: anchor, resetKey, collapsed: false, interactive: false})
  }
  const {index, collapsed, interactive} = selection

  useLayoutEffect(() => {
    if (!interactive && index === anchor) return
    const node = nodes.current.get(index)
    if (!node) return
    const rect = node.getBoundingClientRect()
    if (!interactive && rect.top >= 64 && rect.bottom <= window.innerHeight - 88) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const block = rect.height > window.innerHeight * 0.56 ? 'start' : 'center'
    node.scrollIntoView({behavior: interactive && !reduceMotion ? 'smooth' : 'auto', block})
  }, [selection, index, interactive, anchor])

  function move(next: number) {
    if (next !== index) onNavigate?.()
    setSelection({index: next, resetKey, collapsed: false, interactive: true})
  }

  function toggle(next: number) {
    if (next !== index || collapsed) move(next)
    else {
      onNavigate?.()
      setSelection({...selection, collapsed: true, interactive: true})
    }
  }

  function attach(index: number, node: HTMLLIElement | null) {
    if (node) nodes.current.set(index, node)
    else nodes.current.delete(index)
  }

  return {index, collapsed, move, toggle, attach}
}

export function TimelineItem({index, anchor, focus, title, badge, meta, children}: {
  index: number; anchor: number; focus: ReturnType<typeof useTimelineFocus>
  title: string; badge?: ReactNode; meta?: ReactNode; children: ReactNode
}) {
  const id = useId()
  const focused = index === focus.index
  const open = focused && !focus.collapsed
  const status = index === anchor ? 'current' : index < anchor ? 'past' : 'upcoming'
  return <li ref={node => {focus.attach(index, node)}} className="tl-item" data-status={status} data-focused={focused}>
    <span className="tl-node" aria-hidden="true">{!focused && status === 'past' && <Check size={9} strokeWidth={3}/>}</span>
    <button type="button" className="tl-trigger" id={id + '-trigger'} aria-expanded={open} aria-controls={id} onClick={() => focus.toggle(index)}>
      {focused && <span className="tl-ribbon">{status === 'current' ? '내 아기 지금 시기' : status === 'past' ? '이전 시기' : '다가올 시기'}</span>}
      <span className="tl-heading"><strong>{title}</strong>{badge}<ChevronDown size={16} aria-hidden="true"/></span>
      {meta && <span className="tl-meta">{meta}</span>}
    </button>
    <div className="tl-panel" id={id} hidden={!open} aria-labelledby={id + '-trigger'}>{open && children}</div>
  </li>
}

export function TimelineGroups({anchor, length, renderItem}: {
  anchor: number; length: number; renderItem: (index: number) => ReactNode
}) {
  return <>
    <ol className="dev-timeline" aria-label="현재 및 지난 시기">
      {Array.from({length: anchor + 1}, (_, offset) => renderItem(anchor - offset))}
    </ol>
    {anchor < length - 1 && <section className="tl-upcoming" aria-labelledby="tl-upcoming-heading">
      <h3 id="tl-upcoming-heading">다가올 시기</h3>
      <ol className="dev-timeline" aria-label="다가올 시기">
        {Array.from({length: length - anchor - 1}, (_, offset) => renderItem(anchor + 1 + offset))}
      </ol>
    </section>}
  </>
}

export function TimelineDock({focus, anchor, length, label}: {
  focus: ReturnType<typeof useTimelineFocus>; anchor: number; length: number; label: string
}) {
  const away = focus.index !== anchor
  return <nav className="tl-dock" aria-label="타임라인 시기 이동">
    <button disabled={focus.index === 0} onClick={() => focus.move(focus.index - 1)}>이전 시기</button>
    <button data-away={away} onClick={() => focus.move(anchor)} aria-label={away ? '지금 시기로' : `지금 시기 · ${label}로 스크롤`}>
      {away ? <><i aria-hidden="true"/>지금 시기로</> : `지금 시기 · ${label}`}
    </button>
    <button disabled={focus.index === length - 1} onClick={() => focus.move(focus.index + 1)}>다음 시기</button>
  </nav>
}

export function TimelineProgress({value, total, label, sage = false}: {value: number; total: number; label: string; sage?: boolean}) {
  const pct = total ? 100 * value / total : 0
  return <div className="tl-ring" data-sage={sage} style={{'--ring-pct': pct} as CSSProperties} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={value}>
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="27"/>
      <circle cx="32" cy="32" r="27" pathLength="100" strokeDasharray={`${pct} 100`} transform="rotate(-90 32 32)"/>
    </svg>
    <span>{value}/{total}</span>
  </div>
}
