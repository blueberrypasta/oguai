# 오구아이 (OguAi)

아기 돌봄 기록(수유·기저귀·수면·유축·체온/투약·이유식·성장·예방접종·발달 타임라인)과 원격 MCP·Siri 단축어·Gemini AI를 결합한 오픈소스 셀프호스팅 육아 PWA입니다.

개인 API 키나 개인 데이터는 저장소에 포함되지 않으며, 누구나 포크하거나 클론해 자신의 Netlify 계정에 무료로 배포해 사용할 수 있습니다.

## 주요 기능

- **오늘 돌봄 타임라인**: 분유·유축·직수(혼합 젖병 자동 합산, 선택 수유 종료 시각 `endTime`), 기저귀(소변/대변 색·사진), 수면 타이머, 유축, 체온·해열제 기록 및 다음 수유 참고선
- **분석 & AAP 참고 비교**: 하루·1주·8주·1년 돌봄 추세, 24시간 패턴 시계, 체중 기반 AAP 분유·젖병 참고 비교
- **성장·발달 & 예방·검진**: 출산예정일 기준 10단계 발달 동화 타임라인, 미국 CDC / 한국 NIP 예방접종·선별검사·정기검진 체크리스트, 키·몸무게 기록, 이유식 관리
- **멀티 기기 동기화**: Netlify Identity(Google 로그인) + Netlify Blobs 기반 계정별 동기화, JSON 백업/복원, 돌봄 기록 CSV 내보내기, `.ics` 캘린더 내보내기
- **외부 AI & 자동화 연동**:
  - **원격 MCP 서버 (`/mcp`)**: OAuth 2.1 (PKCE + DCR) 및 `agk_` 연결 키 지원 — ChatGPT, Claude 등에서 말로 기록·조회
  - **Siri 단축어 (`/api/quick`)**: `Authorization: Bearer agk_...` 헤더로 빠른 기록 및 오늘 요약 음성 읽기
  - **앱 내 AI / 음성 (`/api/gemini`, `/api/stt`, `/api/tts`)**: 선택적으로 본인의 `GEMINI_API_KEY`를 설정해 사용

### MCP 도구

- 조회: `get_today_summary`, `get_leap_status`, `list_care_logs` (최대 50건, 날짜와 수유·기저귀·유축·수면·체온·일기 종류 필터). 기본 `all`은 기존과 같이 수유·기저귀·일기를 반환합니다.
- 기록: `log_feeding`, `log_diaper`, `log_pumping`, `log_sleep`, `log_temperature`, `log_diary`.
- 수정: `update_feeding`, `update_diaper`, `update_pumping`, `update_sleep`, `update_temperature`, `update_diary`.
- 삭제: `delete_care_log` (돌봄 5종), `delete_diary` (일기).
- 수유 기록·수정에서 선택 입력 `end_time_iso`를 사용합니다. 종료 시각은 시작 이후 24시간 이내입니다.

### 돌봄 기록 CSV

설정의 **화면 및 백업**에서 수유·기저귀·유축·수면·체온 기록을 CSV로 저장할 수 있습니다. 날짜를 비우면 전체 기록을 내보내고, 날짜를 지정하면 기록 시작일 기준으로 해당 날짜를 포함합니다. CSV는 UTF-8 BOM을 포함합니다.

## 로컬 개발

Node.js 20+ 환경이 필요합니다.

```bash
npm install
npm run dev
```

테스트 및 프로덕션 빌드:

```bash
npm test
npm run build
```

## Netlify 셀프호스팅 가이드

1. 이 저장소를 포크한 뒤 Netlify에서 새 사이트로 연결합니다(`netlify.toml`에 빌드·함수·SPA 리다이렉트가 설정되어 있습니다).
2. **Netlify Identity**를 활성화하고 **External providers → Google**을 켭니다.
3. **Site configuration → Environment variables**에 [`.env.example`](./.env.example)을 참고해 환경 변수를 추가합니다.
   - `ALLOWED_EMAILS`: 로그인과 동기화를 허용할 Google 이메일(쉼표로 여러 개 지정 가능). 비어 있으면 보안상 모든 서버 인증 API가 접근을 차단합니다.
   - `GEMINI_API_KEY` *(선택)*: 앱 내 Gemini 채팅·음성 입력(STT) 활성화 시 본인 키 입력
   - `GEMINI_MODEL` / `GEMINI_TTS_MODEL` *(선택)*: 사용할 Gemini 텍스트·음성 모델 지정
4. 배포 후 사이트에 Google 계정으로 로그인하고, 메뉴의 **내 AI 연결**에서 본인 사이트의 `/mcp` 주소와 연결 키를 확인해 ChatGPT·Claude·Siri 단축어에 연동합니다.

## 안내

이 앱에 포함된 수유량(AAP)·발달·예방접종 정보는 보호자의 기록과 참고를 돕기 위한 것이며, 의학적 진단이나 처방을 대신하지 않습니다. 아기의 건강 상태나 수유·접종 일정은 반드시 소아청소년과 전문의와 상담하세요.

## 라이선스

[MIT](./LICENSE)
