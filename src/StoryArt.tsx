const washes = [
  'M7 22Q5 12 15 8Q24 2 35 7Q45 8 46 20Q51 30 42 39Q38 47 25 45Q13 48 8 38Q3 30 7 22Z',
  'M6 20Q9 10 19 8Q31 3 39 10Q48 14 45 26Q49 38 37 43Q29 48 17 44Q6 42 6 32Q2 27 6 20Z',
  'M7 18Q8 8 22 8Q31 3 40 9Q47 16 45 25Q48 35 40 41Q33 48 22 44Q11 47 7 37Q2 29 7 18Z',
]

const icons: Record<string, string> = {
  signs: 'M12 26Q26 10 40 26Q26 42 12 26ZM30 26a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  skills: 'M26 39V26M26 30Q13 30 15 19Q25 19 26 30ZM26 25Q26 14 37 14Q37 25 26 25Z',
  plays: 'M13 31a13 13 0 1 0 26 0 13 13 0 1 0-26 0ZM19 20Q32 24 34 41M14 34Q23 36 35 22',
  '인지적': 'M26 13Q23 22 15 26Q23 29 26 38Q29 29 37 26Q29 22 26 13Z',
  '사회 정서적': 'M26 37L15 26C8 17 21 12 26 22C31 12 44 17 37 26Z',
  '운동': 'M26 39V26M26 30Q13 30 15 19Q25 19 26 30ZM26 25Q26 14 37 14Q37 25 26 25Z',
  '언어·소통': 'M17 15H35Q40 15 40 21V27Q40 33 34 33H24L17 38V33Q12 33 12 27V21Q12 15 17 15ZM20 24H32',
}

export function GuideMedallion({kind, category, index}: {
  kind: 'signs' | 'skills' | 'plays'
  category?: string
  index: number
}) {
  return <svg className="tl-medallion" viewBox="0 0 52 52" aria-hidden="true" focusable="false">
    <path d={washes[index % washes.length]} fill="var(--tl-wash)" opacity=".68"/>
    <path d="M11 29Q9 20 18 15Q28 10 38 17Q46 24 41 34Q38 43 25 41Q14 44 11 29Z"
      fill="var(--tl-wash)" opacity=".33"/>
    <path d={(category && icons[category]) || icons[kind]} fill="none" stroke="var(--tl-sepia)"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
}
