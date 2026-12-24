export type VaccineRegion = 'us' | 'kr'
export type VaccineItem = { id: string; name: string; detail?: string; optional?: boolean }
export type VaccineStage = { id: string; months: number; label: string; items: VaccineItem[] }

export function defaultVaccineRegion(timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): VaccineRegion {
  return timeZone?.startsWith('America/') ? 'us' : 'kr'
}

function stage(region: VaccineRegion, months: number, label: string, rows: [string, string, string?, boolean?][]): VaccineStage {
  const id = `${region}-${months}m`
  return { id, months, label, items: rows.map(([key, name, detail, optional]) => ({id: `${id}-${key}`, name, detail, optional})) }
}

export const vaccineSchedules: Record<VaccineRegion, VaccineStage[]> = {
  us: [
    stage('us', 0, '출생 직후', [
      ['hepb-1', 'HepB 1차', 'B형간염 1차'],
      ['rsv', 'RSV 항체', '니르세비맙 등 · 유행 계절과 산모 접종력에 따라', true],
    ]),
    stage('us', 1, '생후 1~2개월', [['hepb-2', 'HepB 2차', 'B형간염 2차']]),
    stage('us', 2, '생후 2개월', [
      ['dtap-1', 'DTaP 1차', '디프테리아·파상풍·백일해'], ['rv-1', '로타바이러스 1차', 'RV'],
      ['hib-1', 'Hib 1차', 'b형 헤모필루스'], ['pcv-1', '폐렴구균 1차', 'PCV'], ['ipv-1', '소아마비 1차', 'IPV'],
    ]),
    stage('us', 4, '생후 4개월', [
      ['dtap-2', 'DTaP 2차'], ['rv-2', '로타바이러스 2차'], ['hib-2', 'Hib 2차'],
      ['pcv-2', '폐렴구균 2차'], ['ipv-2', '소아마비 2차'],
    ]),
    stage('us', 6, '생후 6개월', [
      ['dtap-3', 'DTaP 3차'], ['pcv-3', '폐렴구균 3차'], ['hepb-3', 'HepB 3차', '6~18개월'],
      ['ipv-3', '소아마비 3차', '6~18개월'], ['rv-3', '로타바이러스 3차', '3회 접종 제품', true],
      ['hib-3', 'Hib 3차', '제품에 따라', true], ['flu', '독감 (Influenza)', '생후 6개월부터 매년 권고', true],
      ['covid', '코로나19', '생후 6개월부터 · AAP는 6~23개월에 권고', true],
    ]),
    stage('us', 12, '생후 12~15개월', [
      ['mmr-1', 'MMR 1차', '홍역·볼거리·풍진'], ['var-1', '수두 1차', 'Varicella'],
      ['hepa-1', 'A형간염 1차', '12~23개월'], ['hib-booster', 'Hib 추가'], ['pcv-4', '폐렴구균 4차'],
    ]),
    stage('us', 15, '생후 15~18개월', [['dtap-4', 'DTaP 4차']]),
    stage('us', 18, '생후 18~24개월', [['hepa-2', 'A형간염 2차', '1차 접종 후 최소 6개월']]),
  ],
  kr: [
    stage('kr', 0, '출생 ~ 4주', [['hepb-1', 'B형간염 1차', 'HepB · 출생 시'], ['bcg', '결핵 (BCG)', '생후 4주 이내']]),
    stage('kr', 1, '생후 1개월', [['hepb-2', 'B형간염 2차', 'HepB']]),
    stage('kr', 2, '생후 2개월', [
      ['dtap-1', 'DTaP 1차'], ['ipv-1', '폴리오 1차', 'IPV'], ['hib-1', '뇌수막염 1차', 'Hib'],
      ['pcv-1', '폐렴구균 1차', 'PCV'], ['rv-1', '로타바이러스 1차', 'RV'],
    ]),
    stage('kr', 4, '생후 4개월', [
      ['dtap-2', 'DTaP 2차'], ['ipv-2', '폴리오 2차'], ['hib-2', '뇌수막염 2차'],
      ['pcv-2', '폐렴구균 2차'], ['rv-2', '로타바이러스 2차'],
    ]),
    stage('kr', 6, '생후 6개월', [
      ['dtap-3', 'DTaP 3차'], ['ipv-3', '폴리오 3차', '6~18개월'], ['hib-3', '뇌수막염 3차'],
      ['pcv-3', '폐렴구균 3차'], ['hepb-3', 'B형간염 3차'],
      ['rv-3', '로타바이러스 3차', '5가 로타텍', true], ['flu', '인플루엔자 (독감)', '생후 6개월부터 매년 권고', true],
    ]),
    stage('kr', 12, '생후 12~15개월', [
      ['mmr-1', 'MMR 1차'], ['var-1', '수두 1차', 'VAR'], ['hib-4', '뇌수막염 4차'], ['pcv-4', '폐렴구균 4차'],
      ['hepa-1', 'A형간염 1차', '12~23개월'], ['je-1', '일본뇌염 1차', '12~23개월'],
    ]),
    stage('kr', 15, '생후 15~18개월', [['dtap-4', 'DTaP 4차']]),
    stage('kr', 18, '생후 18~24개월', [
      ['hepa-2', 'A형간염 2차', '1차 접종 후 최소 6개월'],
      ['je-2', '일본뇌염 2차', '1차 접종 후 불활성화는 1개월, 약독화 생백신은 12개월'],
    ]),
  ],
}
