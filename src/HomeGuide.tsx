const cdc = 'https://www.cdc.gov/infant-toddler-nutrition/foods-and-drinks/when-what-and-how-to-introduce-solid-foods.html'
const aap = 'https://www.healthychildren.org/English/ages-stages/baby/'

export function HomeGuide({age, solids=false}:{age:number|null; solids?:boolean}) {
  const early = age !== null && age < 6
  if (!solids && age !== null && age >= 12) return null
  const meals = solids || (age !== null && age >= 6)
  return <details className="age-guide">
    <summary>{age === null ? '생년월일을 설정하면 월령별 안내가 보여요' :
      meals ? early ? '이유식은 보통 생후 6개월 무렵부터' : '이유식 준비 신호 확인하기' :
      '손을 입으로 가져가나요? 배고픔 신호 살펴보기'}</summary>
    {meals ? <p>보통 생후 6개월 무렵, 머리와 목을 가누고 도움을 받아 앉을 수 있으며 음식을 밀어내지 않고 삼키는지 살펴보세요. 생후 4개월 전에는 시작하지 않도록 권해요. 미숙아는 소아과와 시기를 상의하세요. <a href={cdc} target="_blank" rel="noreferrer">CDC 이유식 안내 ↗</a></p> :
      age !== null && <>
        <p>울기 전에도 손을 자꾸 입에 대거나 입을 벌려 젖을 찾을 수 있어요. 수유 간격은 참고용이에요. 미숙아 등 별도 수유 지시가 있다면 담당 소아과 일정을 따르세요. <a href={aap+'feeding-nutrition/Pages/how-often-and-how-much-should-your-baby-eat.aspx'} target="_blank" rel="noreferrer">AAP 수유 안내 ↗</a></p>
        <p>낮잠도 밤잠도 등을 대고 눕혀 주세요. 단단하고 평평한 아기 침대에 꼭 맞는 시트만 사용하세요. <a href={aap+'sleep/Pages/a-parents-guide-to-safe-sleep.aspx'} target="_blank" rel="noreferrer">AAP 안전 수면 ↗</a></p>
      </>}
  </details>
}

export function Horizon() {
  return <svg className="horizon" aria-hidden="true" viewBox="0 0 144 58">
    <g className="rising">
      <circle cx="83" cy="33" r="30" fill="currentColor" opacity=".12"/>
      <circle cx="83" cy="33" r="22" fill="#ffca74"/>
      <path d="M71 31q3-5 6 0m12 0q3-5 6 0m-15 3q3 4 6 0" fill="none" stroke="#653c27" strokeWidth="2" strokeLinecap="round"/>
    </g>
    <path className="drift" fill="white" d="M9 29a7 7 0 0 1 7-7 11 11 0 0 1 21 0 8 8 0 0 1 10 7Z"/>
    <path fill="currentColor" opacity=".32" d="M0 58Q41 20 78 44T144 27V58Z"/>
    <path fill="currentColor" opacity=".66" d="M20 58Q60 56 92 43T144 43V58Z"/>
    <path fill="currentColor" d="M121 6q1 8 8 8-7 1-8 8-1-7-8-8 7-1 8-8"/>
  </svg>
}
