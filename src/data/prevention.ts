import type { VaccineRegion } from './vaccines'

export type Category = '예방접종' | '예방 주사' | '선별검사' | '정기검진'
const AAP = 'https://publications.aap.org/redbook/pages/Immunization-Schedules'
const BRIGHT = 'https://www.aap.org/en/practice-management/care-delivery-approaches/periodicity-schedule/'
const SCREEN = 'https://www.healthychildren.org/English/ages-stages/baby/Pages/Newborn-Screening-Tests.aspx'
const RSV = 'https://www.aap.org/en/patient-care/respiratory-syncytial-virus-rsv-prevention/rsv-frequently-asked-questions/'
export type Guide = { category: Category; what: string; why: string; when: string; source: string; sourceLabel: string }
type PreventiveItem = { id: string; name: string; guide: Guide }
const item = (id: string, name: string, category: Category, what: string, why: string, when: string, source: string, sourceLabel = 'AAP 안내'): PreventiveItem =>
  ({id: 'prevent-' + id, name, guide: {category, what, why, when, source, sourceLabel}})
export const newborn = [
  item('vitamin-k','비타민 K 주사','예방 주사','혈액 응고에 필요한 비타민 K를 보충하는 주사예요. 백신은 아니에요.','신생아는 비타민 K가 적어 드물게 심각한 출혈이 생길 수 있는데, 이 주사가 그 위험을 줄여요.','출생 직후 병원에서 권장해요.','https://www.healthychildren.org/English/ages-stages/prenatal/delivery-beyond/Pages/Where-We-Stand-Administration-of-Vitamin-K.aspx'),
  item('heel','발뒤꿈치 선별검사','선별검사','발뒤꿈치에서 채취한 소량의 혈액을 검사해요.','겉으로 드러나지 않은 일부 선천성 질환을 일찍 찾아 치료할 수 있어요.','캘리포니아에서는 보통 출생 12~48시간에 채혈해요.','https://www.cdph.ca.gov/cfh/dgds/nbs/what-to-expect/','캘리포니아 보건부 안내'),
  item('hearing','신생아 청력검사','선별검사','아기가 소리에 보이는 귀나 신경의 반응을 기기로 확인해요.','청력에 어려움이 있는 아기를 일찍 찾아 필요한 검사와 지원을 받을 수 있어요.','대개 퇴원 전, 늦어도 생후 1개월 이내 선별검사를 권장해요.',SCREEN),
  item('cchd','심장 산소포화도 검사 (CCHD)','선별검사','손과 발의 산소포화도를 재는 검사예요.','겉으로 증상이 없는 일부 심각한 선천성 심장질환을 일찍 발견하는 데 도움이 돼요.','보통 출생 24시간 이후, 조기 퇴원이면 퇴원 전에 시행해요.',SCREEN),
]
const well = (months: number) => item('well-' + months, '생후 ' + months + '개월 정기검진','정기검진','소아과에서 키·체중과 성장·발달, 수유 등을 함께 살피는 방문이에요.','걱정되는 부분을 일찍 발견하고, 다음 시기에 필요한 돌봄을 미리 이야기할 수 있어요.','AAP Bright Futures는 생후 ' + months + '개월에 정기검진을 권장해요.',BRIGHT)
export function preventionAt(region: VaccineRegion, months: number): PreventiveItem[] {
  if (months === 0) return newborn
  return region === 'us' && [2,4,6,12,15,18].includes(months) ? [well(months)] : []
}
const purpose: Record<string, string> = {
  hepb:'간을 손상시키는 B형간염을 예방해요. 아기 때 감염되면 만성으로 이어질 위험이 높아요.',
  dtap:'디프테리아·파상풍·백일해를 예방해요. 특히 백일해는 어린 아기에게 심한 호흡 문제를 일으킬 수 있어요.',
  rv:'구토·설사와 탈수를 일으키는 로타바이러스 감염으로 인한 중증 질환을 줄여요.',
  hib:'Hib균이 일으킬 수 있는 뇌수막염 등 심각한 감염을 예방해요.',
  pcv:'폐렴구균이 일으킬 수 있는 폐렴·뇌수막염 등 감염을 줄여요.',
  ipv:'신경을 손상시키고 마비를 일으킬 수 있는 소아마비를 예방해요.',
  mmr:'홍역·볼거리·풍진을 예방해요.',
  var:'수두와 합병증을 예방해요.',
  hepa:'간에 염증을 일으키는 A형간염을 예방해요.',
  flu:'인플루엔자로 인한 중증 질환을 줄여요.',
  covid:'코로나19로 인한 중증 질환을 줄여요.',
  bcg:'어린아이의 중증 결핵을 예방하는 데 도움이 돼요.',
  je:'모기를 통해 전파되는 일본뇌염을 예방해요.',
}
export function vaccineGuide(id: string, name: string, stage: string, region: VaccineRegion, detail?: string): Guide {
  if (id === 'us-0m-rsv') return {category:'예방 주사',what:'Beyfortus(니르세비맙) 같은 RSV 항체 주사는 아기에게 항체를 바로 제공해요. 백신과는 달라요.',why:'RSV로 인한 심한 폐·기도 질환과 입원 위험을 줄여요.',when:'첫 RSV 유행철에 해당하는 영아가 대상이에요. 산모의 임신 중 접종 여부와 시기 등에 따라 달라져요.',source:RSV,sourceLabel:'AAP RSV 권고'}
  const kind = id.split('-')[2]
  return {category:'예방접종',what:`${name} 예방접종 항목이에요.`,why:purpose[kind] ?? '접종 목적은 의료진에게 확인해 주세요.',when:`${stage}${detail && /개월|매년|제품|주 이내/.test(detail) ? ' · ' + detail : ''}. 실제 일정은 이전 접종과 제품에 따라 달라질 수 있어요.`,source:region==='us'?AAP:'https://nip.kdca.go.kr/',sourceLabel:region==='us'?'AAP 예방접종 권고':'질병관리청 예방접종 안내'}
}
