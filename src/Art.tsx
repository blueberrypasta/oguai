import {useId} from 'react'

export function Art({variant=0,storm=false}:{variant?:number;storm?:boolean}) {
  const id=useId()
  const sky=storm?['#ffe5b4','#fff4dc']:['#c6e5df','#f3f8ef']
  return <svg viewBox="0 0 380 166" className="art" aria-hidden="true">
    <defs>
      <linearGradient id={id} x2="0" y2="1">
        <stop stopColor={sky[0]}/><stop offset="1" stopColor={sky[1]}/>
      </linearGradient>
    </defs>
    <rect width="380" height="166" fill={`url(#${id})`}/>
    <g transform={variant%2?'translate(380) scale(-1 1)':undefined}>
      <circle cx="278" cy="50" r="36" fill="#fff6cf" opacity=".5"/>
      <circle cx="278" cy="50" r="28" fill="#ffcf76"/>
      <path fill="#fff" opacity=".68" d="M234 75q-2-13 14-12a17 17 0 0 1 33 0q18-3 17 12ZM44 93q0-10 10-9a13 13 0 0 1 25 0q13 0 13 9Z"/>
      <path fill="#fff" opacity=".6" d="M0 118q35-33 70 6 42-30 83 3l91-1q32-35 73-6 28-40 63-33v79H0Z"/>
      <g fill="#fff" stroke="#fff" strokeLinecap="round">
        {[74,130,222,322,106].map((x,i)=><path key={x} transform={`translate(${x} ${[44,19,42,77,105][i]}) scale(${i%2?.55:1})`} d="M0-9Q1 0 7 0Q0 1 0 9Q-1 0-7 0Q0-1 0-9"/>)}
      </g>
    </g>
    <g stroke="#51483f" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M165 65C128 8 171-1 181 56M192 57C192 1 242 3 209 66" fill="#fffdf5"/>
      <path d="M169 54Q149 13 176 53M198 52Q214 12 204 55" fill="#f8c6af" stroke="none"/>
      <path d="M157 115C120 100 141 50 188 50S253 98 220 115L233 148H141Z" fill="#fffdf5"/>
      <path d="M151 90C151 57 225 57 225 90C225 126 151 126 151 90Z" fill="#ffdec4"/>
      <path d="M180 66q-6 11 4 9t-1-9" fill="none"/>
      <path d={storm||!variant?'M164 91q4 5 9 0m29 0q4 5 9 0':'M169 89v3m37-3v3'} strokeWidth="2.7" fill="none"/>
      <path d={storm?'M185 100q3-4 6 0':'M184 98q4 5 8 0'} fill="none"/>
      <path stroke="#f5a899" strokeWidth="6" d="M162 99h6m39 0h6"/>
      <path d="M139 126q47-14 98 0l-1 22h-98Z" fill={storm?'#f2ad92':'#87bcb1'}/>
      <path d="M150 126c-1-18 26-14 24-1-1 9-24 10-24 1Zm51-1c-1-14 24-17 25 0 0 10-24 9-25 0Z" fill="#ffdec4"/>
    </g>
    <path fill="#fff" d="M0 141q31-26 73-5 31-47 79 4 32-13 64 2 43-48 82-5 46-30 82 0v29H0Z"/>
  </svg>
}
