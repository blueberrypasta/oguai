export type LeapMotionKind = 'prep' | 'storm' | 'sunny'

/** Warm, gentle living SVG medallion representing the baby's developmental weather. */
export function LeapSceneMotion({kind}: {kind: LeapMotionKind}) {
  return <div className="motion-scene" data-kind={kind} aria-hidden="true">
    <svg viewBox="0 0 64 64" width="52" height="52">
      {kind === 'storm' && <>
        <circle className="m-aura" cx="32" cy="30" r="24"/>
        <g className="m-float">
          <path className="m-cloud" d="M21 37h23a8.5 8.5 0 0 0 1.4-16.9A11.5 11.5 0 0 0 23 18.6 9 9 0 0 0 21 37z"/>
          <path className="m-cloud-hi" d="M24 25a7 7 0 0 1 11-2" fill="none" strokeLinecap="round"/>
        </g>
        <g className="m-drops">
          <line className="m-drop m-d1" x1="24" y1="42" x2="22" y2="48" strokeLinecap="round"/>
          <line className="m-drop m-d2" x1="33" y1="43" x2="31" y2="50" strokeLinecap="round"/>
          <line className="m-drop m-d3" x1="42" y1="42" x2="40" y2="48" strokeLinecap="round"/>
        </g>
      </>}
      {kind === 'sunny' && <>
        <circle className="m-aura m-aura-sun" cx="32" cy="32" r="24"/>
        <g className="m-spin">
          {[0, 45, 90, 135, 180, 225, 270, 315].map(deg =>
            <line key={deg} className="m-ray" x1="32" y1="9" x2="32" y2="14" strokeLinecap="round" transform={`rotate(${deg} 32 32)`}/>)}
        </g>
        <circle className="m-sun-core" cx="32" cy="32" r="12"/>
        <path className="m-spark m-s1" d="M51 12c.8 3.2 2.4 4.8 5.6 5.6-3.2.8-4.8 2.4-5.6 5.6-.8-3.2-2.4-4.8-5.6-5.6 3.2-.8 4.8-2.4 5.6-5.6z"/>
      </>}
      {kind === 'prep' && <>
        <circle className="m-aura" cx="32" cy="32" r="24"/>
        <g className="m-sway">
          <path className="m-moon" d="M36 16a14 14 0 1 0 12 20.6A11.5 11.5 0 0 1 36 16z"/>
        </g>
        <path className="m-spark m-s1" d="M46 16c.8 3.2 2.4 4.8 5.6 5.6-3.2.8-4.8 2.4-5.6 5.6-.8-3.2-2.4-4.8-5.6-5.6 3.2-.8 4.8-2.4 5.6-5.6z"/>
        <circle className="m-mote m-s2" cx="18" cy="20" r="2.2"/>
        <circle className="m-mote m-s3" cx="48" cy="43" r="1.8"/>
      </>}
    </svg>
  </div>
}

/** Living protective shield emblem for the vaccination hero card. */
export function VaccineShieldMotion({active}: {active: boolean}) {
  return <div className="motion-shield" data-active={active} aria-hidden="true">
    <svg viewBox="0 0 48 48" width="40" height="40">
      <circle className="m-shield-aura" cx="24" cy="24" r="20"/>
      <path className="m-shield-body" d="M24 8l12 4.5v10.2c0 8-5.1 13.8-12 16.3-6.9-2.5-12-8.3-12-16.3V12.5L24 8z"/>
      <path className="m-shield-check" d="M18.5 24l3.7 3.8 7.5-7.8" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
      <path className="m-spark m-s1" d="M38 9c.5 2 1.5 3 3.5 3.5-2 .5-3 1.5-3.5 3.5-.5-2-1.5-3-3.5-3.5 2-.5 3-1.5 3.5-3.5z"/>
    </svg>
  </div>
}

/** Soft drifting moon + stars badge for an active sleep timer banner. */
export function SleepMotionBadge() {
  return <span className="motion-sleep" aria-hidden="true">
    <svg viewBox="0 0 32 32" width="24" height="24">
      <path className="m-sleep-moon" d="M18 6a10 10 0 1 0 8.5 15.2A8.2 8.2 0 0 1 18 6z"/>
      <path className="m-sleep-star m-s1" d="M24 6c.4 1.6 1.2 2.4 2.8 2.8-1.6.4-2.4 1.2-2.8 2.8-.4-1.6-1.2-2.4-2.8-2.8 1.6-.4 2.4-1.2 2.8-2.8z"/>
      <circle className="m-sleep-dot m-s2" cx="27" cy="15" r="1.4"/>
    </svg>
  </span>
}
