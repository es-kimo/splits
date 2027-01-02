# ledger

대관하는 날 **참석자가 직접 체크인하고, 임원이 인원과 입금을 한곳에서 맞추는** 도구예요.
설계와 배경은 [docs/ledger/design.md](../docs/ledger/design.md)에 있어요. 지금은 그 문서의 2단계(요금·통장·장부)까지예요.

- 카톡방 링크나 빙상장 QR로 들어와요. 설치와 가입이 없어요.
- 처음 한 번 이름을 찾거나 등록하면 다음부터는 한 번만 눌러요. 체크인하면 오늘 보낼 금액이 나와요.
- 임원은 PIN으로 들어가 현황을 보고, 빠진 사람을 넣고, 마감해요. 누가 아직 안 냈는지도 봐요.
- 총무는 토스 모임통장 거래내역 파일을 올려요. 이름으로 스스로 맞춘 뒤 못 맞춘 몇 건만 사람이 봐요.
- 출석은 지금 쓰는 시트에 붙여넣을 수 있는 표로 복사해요.

## 하지 않는 것

- 통장을 직접 읽거나 돈을 대신 받지 않아요. 계좌 주인이 뽑은 파일을 올려요.
- 본인 확인을 하지 않아요. 링크를 아는 사람은 누구 이름으로든 체크인할 수 있고, 대신 모든 변경을 기록해요.
- 그래서 참석자 화면에는 미납이나 잔액이 없어요. 돈에 관해서는 그날 요금만 보여줘요.
- 알림을 보내지 않아요. 미납 안내는 복사해서 보낼 글을 만들어 줄 뿐이에요.

## 구조

```
ledger/
  backend/    Kotlin + Spring Boot, Flyway, MySQL 8 (로컬은 H2)
  frontend/   Vite + React SPA, @es-kimo/design-system, Cloudflare Worker(API 프록시)
```

화면은 폭 1024px을 기준으로 좁은 화면과 넓은 화면 두 벌이에요. 어느 쪽을 그릴지는 `frontend/src/lib/viewport.ts`의 `useWide()`가 정하고, 넓은 화면의 틀(왼쪽 내비와 본문)은 `components/Shell.tsx`에 있어요. 기준 폭을 바꿀 때는 `viewport.ts`와 `styles/app.css`의 미디어 쿼리를 같이 바꿔요.

| 저장 단위 | 담는 것 |
|---|---|
| 사람 (`person`) | 이름, 메모(소속 등), 같이 내는 사람, 합쳐진 대상 |
| 회차 (`rink_session`) | 날짜, 시작 시각, 장소, 연 시각, 마감 시각 |
| 출석 (`attendance`) | 회차, 사람, 동반 인원, 누가 넣었는지, 이번만 금액과 사유 |
| 요금 (`price_rule`) | 언제부터, 정회원가, 비회원가. 없으면 10,000원 / 15,000원 |
| 정회원 기간 (`membership`) | 사람, 시작일, 끝나는 날, 연회비, 끝냈는지 |
| 예외 요금 (`fee_exception`) | 사람, 금액, 사유, 시작일, 끝나는 날 |
| 통장 거래 (`bank_tx`) | 일시, 적요, 금액, 거래 후 잔액, 분류, 붙은 사람, 파일/손 확인 |
| 기억한 적요 (`bank_rule`) | 적요 → 사람 또는 분류 |
| 조정 (`adjustment`) | 사람, 금액, 사유, 날짜 |
| 변경 기록 (`event_log`) | 누가 언제 무엇을 바꿨는지 |

출석 금액과 사람별 잔액은 저장하지 않아요. `money/FeeBook.kt`(요금)와 `money/LedgerService.kt`(장부)가 위 자료에서 매번 계산해요. 정회원을 나중에 등록하거나 예외 날짜를 고쳐도 지난 금액이 어긋나지 않게 하려는 거예요.

### 회차 상태

| 상태 | 뜻 | 체크인 |
|---|---|---|
| `SCHEDULED` | 아직 시작 전 | 안 돼요 |
| `OPEN` | 시작 1시간 전부터 3시간 뒤까지, 또는 임원이 열었을 때 | 돼요 |
| `ENDED` | 시간이 지났고 임원이 아직 마감하지 않았어요 | 안 돼요 |
| `CLOSED` | 임원이 인원을 확인하고 마감했어요 | 안 돼요 |

임원은 어느 상태에서든 출석을 고칠 수 있어요.

### 누구인지 확인하는 방식

| 무엇 | 어떻게 | 헤더 |
|---|---|---|
| 클럽 | 링크에 든 256비트 토큰 | `X-Club-Token` |
| 사람 | 화면에서 고른 이름 (본인 확인 아님) | `X-Person-Id` |
| 임원·총무 | PIN을 넣고 받은 30일짜리 토큰. 어느 PIN이었는지(역할)가 들어 있어요 | `X-Admin-Token` |

임원 PIN은 여럿이 같이 써요. 그래서 임원 화면에 들어올 때 자기 이름을 한 번 고르게 하고, 그 번호를 임원 요청에도 `X-Person-Id`로 보내서 변경 기록에 "임원 홍길동"으로 남겨요.

## API

모든 경로는 `/api/v1` 아래예요. 실패는 `{ status, code, message }`이고 `message`는 화면에 그대로 보여줄 문장이에요.

공통 모양:

```ts
type SessionState = 'SCHEDULED' | 'OPEN' | 'ENDED' | 'CLOSED'
interface Person { id: number; name: string; note: string | null }
interface Session {
  id: number
  date: string        // 2027-01-03
  startTime: string   // 10:30
  place: string | null
  state: SessionState
  openedByOfficer: boolean   // 임원이 직접 열어 둠. 마감할 때까지 시간과 상관없이 열려 있어요
  headcount: number   // 동반 인원을 더한 수
}
interface Attendance {
  id: number
  personId: number
  name: string
  note: string | null
  companions: number          // 0~9
  source: 'SELF' | 'OFFICER'
  checkedInAt: string         // ISO, 한국 시간
}
interface Today {
  session: Session | null     // 열린 회차, 없으면 가장 가까운 예정 회차
  me: Person | null           // X-Person-Id가 없거나 쓸 수 없으면 null. 합쳐진 사람이면 합쳐진 쪽
  attendance: { id: number; companions: number; checkedInAt: string } | null
  serverTime: string
}
interface Board {
  session: Session
  version: number
  attendances: Attendance[]   // 체크인한 순서
}
```

### 참석자 (`X-Club-Token`)

| 메서드 | 경로 | 본문 | 응답 |
|---|---|---|---|
| GET | `/club` | | `{ name, notice: string \| null, account: string \| null, serverTime }` |
| GET | `/today` | | `Today` |
| GET | `/people/search?q=` | | `Person[]` (최대 20명). 공백을 뺀 2글자 미만이면 400 `QUERY_TOO_SHORT` |
| POST | `/people` | `{ name, note? }` | 201 `Person`. 같은 이름·메모가 있으면 409 `PERSON_EXISTS` |
| POST | `/sessions/{id}/checkin` | `{ companions? }` | `Today`. `X-Person-Id` 필요. 이미 했으면 동반 인원만 고쳐요. 열려 있지 않으면 409 `SESSION_NOT_OPEN` |
| DELETE | `/sessions/{id}/checkin` | | `Today`. 열려 있을 때만 |
| GET | `/me/attendances` | | `{ me: Person, items: { sessionId, date, startTime, place, companions }[] }` 최신순. `X-Person-Id`를 쓸 수 없으면 400 `PERSON_INVALID` |

### 임원 (`X-Club-Token` + `X-Admin-Token`)

| 메서드 | 경로 | 본문 | 응답 |
|---|---|---|---|
| POST | `/admin/login` | `{ pin }` | `{ token, expiresAt }`. 토큰 없이 불러요 |
| GET | `/admin/sessions` | | `Session[]` 최신순 |
| POST | `/admin/sessions` | `{ date, startTime, place? }` | 201 `Session` |
| PATCH | `/admin/sessions/{id}` | `{ date?, startTime?, place? }` | `Session` |
| POST | `/admin/sessions/{id}/open` | | `Session`. 시간과 상관없이 열어요 |
| POST | `/admin/sessions/{id}/close` | | `Session`. 마감 |
| POST | `/admin/sessions/{id}/auto` | | `Session`. 직접 연 것이나 마감을 풀어요. 그 뒤로는 다시 시간에 따라 열리고 닫혀요. 화면에서는 "마감 풀기" · "직접 연 것 취소"로, 풀 것이 있을 때만 보여요 |
| DELETE | `/admin/sessions/{id}` | | 204. 출석이 있으면 409 `SESSION_HAS_ATTENDANCE` |
| GET | `/admin/sessions/{id}/board?since=` | | `Board`. `since`가 지금 버전과 같으면 204 |
| POST | `/admin/sessions/{id}/attendances` | `{ personId }` 또는 `{ name, note? }`, `companions?` | `Board`. 이름을 주면 사람을 만들고 넣어요 |
| PATCH | `/admin/sessions/{id}/attendances/{attendanceId}` | `{ companions }` | `Board` |
| DELETE | `/admin/sessions/{id}/attendances/{attendanceId}` | | `Board` |
| GET | `/admin/sessions/{id}/events` | | `{ at, actor, type, detail }[]` 최신순 100건 |
| GET | `/admin/people?q=` | | `{ id, name, note, active, attendCount, lastAttendedOn: string \| null }[]` 이름순. `q`는 없어도 돼요 |
| POST | `/admin/people` | `{ name, note? }` | 201 `Person` |
| POST | `/admin/people/bulk` | `{ names: string[] }` | `{ created: number, skipped: string[] }`. 이미 있는 이름은 건너뛰어요 |
| PATCH | `/admin/people/{id}` | `{ name?, note?, active? }` | `Person` |
| POST | `/admin/people/{id}/merge` | `{ intoId }` | `Person` (남는 쪽). 출석이 따라가요 |
| GET | `/admin/export?from=&to=` | | `{ sessions: Session[], rows: { personId, name, note, marks: Record<sessionId, number> }[] }`. `marks` 값은 동반 포함 인원 |
| GET | `/admin/settings` | | `{ name, notice, account }` |
| PATCH | `/admin/settings` | `{ name?, notice?, account?, newPin? }` | `{ name, notice, account }` |

## API: 2단계 (요금, 통장, 장부)

금액은 모두 원 단위 정수예요. 날짜는 `2027-01-03`, 달은 `2027-01`이에요.

### 권한

- `POST /admin/login`의 응답에 `role: 'OFFICER' | 'TREASURER'`가 붙어요. 총무 PIN으로 들어오면 `TREASURER`예요. 총무 PIN을 아직 정하지 않았으면 임원 PIN도 `TREASURER`를 받아요.
- 아래 표의 권한 칸이 "총무"인 경로를 `OFFICER`가 부르면 403 `TREASURER_REQUIRED`예요.
- 임원 요청에도 `X-Person-Id`를 보내면 변경 기록의 행위자가 "임원 홍길동"으로 남아요. 없으면 "임원"이에요.
- `GET /admin/me` → `{ role, treasurerPinSet: boolean, actor: Person | null }`

### 요금이 정해지는 순서

1. 이번 출석만(`OVERRIDE`): 임원이 그 출석의 금액을 직접 정했으면 그 금액이 동반 인원까지 포함한 전부예요.
2. 이 사람은 계속(`EXCEPTION`): 회차 날짜에 걸린 예외 금액이 있으면 그 사람 몫은 그 금액이에요.
3. 기본: 회차 날짜에 정회원이면 정회원가(`MEMBER`), 아니면 비회원가(`GUEST`)예요.

2와 3에는 이름 없는 동반 인원 한 명당 비회원가를 더해요.
정회원 기간이 끝났어도 클럽 설정이 `KEEP`이면, 임원이 그 기간을 "끝내기" 전까지 정회원가예요.

### 바뀌는 모양

```ts
type RateKind = 'MEMBER' | 'GUEST' | 'EXCEPTION' | 'OVERRIDE'
type MemberState = 'NONE' | 'ACTIVE' | 'EXPIRED'   // EXPIRED: 기간이 지났고 아직 끝내지 않음

// Today 에 붙어요. me 나 session 이 없으면 rate, rateKind 는 null.
interface TodayFee {
  memberPrice: number
  guestPrice: number
  rate: number | null          // 내 한 사람 몫. 체크인 전 합계 = rate + 동반 인원 × guestPrice
  rateKind: RateKind | null    // OVERRIDE 는 오지 않아요
  amount: number | null        // 체크인했으면 그 출석에 매겨진 금액
}
interface Today { /* 기존 */ fee: TodayFee }

// Attendance (현황) 에 붙어요.
interface Attendance { /* 기존 */ amount: number; rateKind: RateKind; overrideReason: string | null }
interface Board { /* 기존 */ expectedTotal: number }   // 이 회차에 받아야 할 합계

// GET /admin/people 의 한 줄에 붙어요.
interface AdminPerson {
  /* 기존 */
  memberState: MemberState
  memberUntil: string | null
  exceptionAmount: number | null   // 오늘 걸려 있는 예외 금액
  payerId: number | null           // 대신 내는 사람
  payerName: string | null
}

// GET /me/attendances 의 items 한 줄에 amount: number 가 붙어요.

// GET /admin/settings 에 붙어요.
interface Settings {
  /* 기존 */
  memberPrice: number
  guestPrice: number
  annualFee: number
  lapsePolicy: 'KEEP' | 'GUEST'    // 정회원 기간이 지난 뒤: 정회원가 유지 / 비회원가
  treasurerPinSet: boolean
}
```

### 새 모양

```ts
interface Membership { id: number; startsOn: string; endsOn: string; fee: number; closed: boolean }
interface FeeException { id: number; amount: number; reason: string; startsOn: string; endsOn: string | null }

// 한 사람의 돈 설정. 사람 시트에서 써요.
interface PersonMoney {
  person: Person
  memberState: MemberState
  memberships: Membership[]        // 최신순
  exceptions: FeeException[]       // 최신순
  payer: Person | null
  dependents: Person[]             // 이 사람이 대신 내 주는 사람들
  aliases: string[]                // 이 사람으로 기억한 통장 적요
}

// 장부의 한 계정. 대신 내는 사람이 있으면 그 사람 계정에 합쳐져서 목록에 따로 나오지 않아요.
interface LedgerAccount {
  personId: number
  name: string
  note: string | null
  memberState: MemberState
  memberUntil: string | null
  dependents: Person[]
  charged: number                  // 매겨진 금액 합 (대관료 + 연회비)
  paid: number                     // 입금 합 (환불은 음수로 들어가요)
  adjusted: number                 // 조정 합
  balance: number                  // paid + adjusted - charged. 음수면 덜 낸 것, 양수면 미리 낸 것
  due: number                      // 오늘 전 날짜의 요금 중 아직 안 낸 금액. 0 이상
  oldestUnpaidOn: string | null
  lastPaidOn: string | null
}
interface LedgerEntry {
  kind: 'SESSION' | 'ANNUAL_FEE' | 'PAYMENT' | 'ADJUSTMENT'
  refId: number                    // 출석, 정회원 기간, 거래, 조정의 번호
  date: string
  label: string                    // "1월 3일 (일) 대관", "연회비", "입금", "조정"
  detail: string | null            // 동반, 예외 사유, 적요, 조정 사유
  personName: string               // 누구 것인지. 대신 내 주는 사람의 요금이면 그 사람 이름
  amount: number                   // 요금은 음수, 입금은 양수
  balanceAfter: number
  removable: boolean               // 손으로 찍은 입금 확인과 조정만 지울 수 있어요
}
interface LedgerStatement {
  account: LedgerAccount
  entries: LedgerEntry[]           // 오래된 것부터
  unpaid: { date: string; label: string; personName: string; amount: number }[]  // 먼저 생긴 요금부터 채운 뒤 남은 것
}

type TxCategory = 'RINK_FEE' | 'ANNUAL_FEE' | 'RINK_COST' | 'LOCKER' | 'REFUND' | 'OTHER'
interface BankTx {
  id: number
  at: string                       // ISO, 한국 시간
  summary: string                  // 적요
  amount: number                   // 입금 양수, 출금 음수
  balanceAfter: number | null
  bank: string | null
  memo: string | null
  source: 'FILE' | 'MANUAL'
  status: 'PENDING' | 'DONE'       // PENDING: 사람이 봐야 해요
  auto: boolean                    // 서비스가 스스로 맞춘 것
  category: TxCategory | null
  personId: number | null
  personName: string | null
  candidates: Person[]             // PENDING 일 때 이름이 비슷한 사람
}
interface BankImportResult {
  rows: number                     // 파일의 거래 수
  added: number
  duplicates: number               // 이미 들어 있던 것
  matched: number                  // 새로 들어온 것 중 스스로 맞춘 것
  pending: number                  // 새로 들어온 것 중 사람이 봐야 하는 것
  replacedManual: number           // 손으로 찍어 둔 입금 확인과 짝지어 대신한 것
  from: string | null              // 파일의 첫 거래 날짜
  to: string | null
  chainBreaks: number              // 잔액이 이어지지 않는 곳 (빠진 거래가 있다는 뜻)
}
interface BankSummary {
  month: string
  months: string[]                 // 거래나 회차가 있는 달, 최신순
  opening: number | null           // 그 달 첫 거래 직전 잔액
  closing: number | null           // 그 달 마지막 거래 뒤 잔액
  income: { rinkFee: number; annualFee: number; other: number }
  expense: { rinkCost: number; locker: number; refund: number; other: number }   // 0 이상
  net: number
  charged: number                  // 그 달 회차에 매겨진 대관료 합
  sessionCount: number
  attendanceCount: number          // 동반 포함 인원
  pendingCount: number             // 그 달의 PENDING 거래 수
  chainBreaks: { after: string; before: string; diff: number }[]   // 전체 기간, 최대 20개
}
```

### 경로

| 메서드 | 경로 | 권한 | 본문 | 응답 |
|---|---|---|---|---|
| PUT | `/admin/sessions/{id}/attendances/{attendanceId}/override` | 총무 | `{ amount, reason }` | `Board` |
| DELETE | `/admin/sessions/{id}/attendances/{attendanceId}/override` | 총무 | | `Board` |
| GET | `/admin/people/{id}/money` | 임원 | | `PersonMoney` |
| POST | `/admin/people/{id}/memberships` | 총무 | `{ startsOn, endsOn?, fee? }` | `PersonMoney`. `endsOn`이 없으면 시작일에서 1년 뒤 하루 전, `fee`가 없으면 클럽 연회비. 있는 기간과 겹치면 409 `MEMBERSHIP_OVERLAP` |
| PATCH | `/admin/memberships/{id}` | 총무 | `{ startsOn?, endsOn?, fee? }` | `PersonMoney` |
| POST | `/admin/memberships/{id}/close` | 총무 | | `PersonMoney`. 정회원을 끝내요. 끝나는 날이 오늘보다 뒤면 오늘로 당겨요 |
| DELETE | `/admin/memberships/{id}` | 총무 | | `PersonMoney`. 잘못 넣은 것을 지워요(연회비도 사라져요) |
| POST | `/admin/people/{id}/exceptions` | 총무 | `{ amount, reason, startsOn?, endsOn? }` | `PersonMoney`. `startsOn`이 없으면 오늘 |
| PATCH | `/admin/exceptions/{id}` | 총무 | `{ amount?, reason?, startsOn?, endsOn? }` | `PersonMoney`. `endsOn: null`을 보내면 끝을 없애요 |
| DELETE | `/admin/exceptions/{id}` | 총무 | | `PersonMoney` |
| PUT | `/admin/people/{id}/payer` | 총무 | `{ payerId: number \| null }` | `PersonMoney`. 대신 내는 사람에게 또 대신 내는 사람이 있으면 409 `PAYER_CHAIN` |
| GET | `/admin/ledger/accounts?filter=due\|credit\|all` | 임원 | | `{ accounts: LedgerAccount[], dueTotal, duePeople, creditTotal }`. 기본 `due`, 많이 밀린 순 |
| GET | `/admin/ledger/accounts/{personId}` | 임원 | | `LedgerStatement`. 대신 내는 사람이 있으면 그 사람 계정을 줘요 |
| POST | `/admin/people/{id}/adjustments` | 총무 | `{ amount, reason, date? }` | `LedgerStatement`. `amount`가 양수면 낸 것으로, 음수면 더 받을 것으로 |
| DELETE | `/admin/adjustments/{id}` | 총무 | | `LedgerStatement` |
| POST | `/admin/bank/import` | 총무 | multipart `file` (토스뱅크 거래내역 xlsx, 2MB까지) | `BankImportResult`. 읽지 못하면 400 `BANK_FILE_INVALID` |
| GET | `/admin/bank/tx?status=pending\|all&month=` | 총무 | | `BankTx[]` 최신순. `month`가 없으면 전체(최대 500건) |
| PATCH | `/admin/bank/tx/{id}` | 총무 | `{ personId?: number \| null, category, remember? }` | `BankTx`. `DONE`이 돼요. `remember`가 참이면 같은 적요를 다음부터 같게 처리하고, 기다리던 같은 적요의 거래도 같이 정리해요 |
| POST | `/admin/bank/manual` | 임원 | `{ personId, amount, date?, category? }` | 201 `BankTx`. 손으로 찍는 입금 확인. 나중에 파일에서 같은 사람·금액·사흘 안의 거래가 들어오면 그걸로 대신해요 |
| DELETE | `/admin/bank/tx/{id}` | 임원 | | 204. 손으로 찍은 것만 지울 수 있어요. 파일에서 온 것은 409 `TX_FROM_FILE` |
| GET | `/admin/bank/summary?month=` | 총무 | | `BankSummary`. `month`가 없으면 이번 달 |
| PATCH | `/admin/settings` | 총무(아래 값만) | `{ memberPrice?, guestPrice?, priceFrom?, annualFee?, lapsePolicy?, newTreasurerPin? }` | `Settings`. 요금은 `priceFrom`(없으면 오늘)부터 적용되고 그 전 회차는 그대로예요 |

사람을 합치면 정회원 기간, 예외, 조정, 입금, 기억한 적요, 같이 내는 관계도 남는 쪽으로 옮겨요.

정회원 기간을 넣으면 그 기간의 연회비가 시작일에 매겨져요. 이 도구를 쓰기 전에 이미 받은 연회비라면 `fee: 0`으로 넣어요. 그러지 않으면 미납으로 잡혀요.

### 통장 파일에서 사람을 찾는 순서

1. 기억한 적요와 같으면 그 사람(또는 분류)
2. 입금이고 적요가 한 사람의 이름과 똑같으면 그 사람. 같은 이름이 둘이면 후보로만
3. 입금이고 적요가 "이름 + 대관료"나 "이름 + 연회비"처럼 **이름에 요금을 뜻하는 말만** 붙은 것이면 그 사람. 두 글자 이름은 후보로만
4. 나머지와 기억에 없는 출금은 `PENDING`. 적요 안에 이름이 들어 있는 사람은 후보(`candidates`)로 줘요

3에서 붙은 말이 "연회비", "회비", "가입" 쪽이면 `ANNUAL_FEE`, 아니면 `RINK_FEE`예요. "회식비 홍길동"처럼 다른 말이 붙은 입금은 대관료로 잘못 받지 않도록 사람이 봐요.

## 로컬 실행

도커 없이 돼요. 백엔드는 H2 파일 DB(`backend/build/localdb`)를 써요.

```bash
cd ledger/backend && ./gradlew bootRun
```

```bash
cd ledger/frontend && npm install && npm run dev
```

백엔드는 `http://localhost:8091`, 프런트는 `http://localhost:5181`이에요. 프런트의 `/api`는 백엔드로 넘어가요.

클럽은 가입 화면이 없어서 한 번 직접 만들어요. 응답의 `accessToken`으로 `http://localhost:5181/g/<accessToken>`에 들어가면 돼요.

```bash
curl -s -X POST http://localhost:8091/api/v1/bootstrap/clubs -H 'Content-Type: application/json' -H 'X-Bootstrap-Secret: local-bootstrap' -d '{"name":"테스트 클럽","adminPin":"2468"}' -w '\n%{http_code} %{content_type}\n'
```

## 배포

지금은 `reservation`과 같은 오라클 인스턴스에 올려요. 주소 이름과 인증서 폴더는 따로 둬서, 어느 한쪽을 다른 서버로 옮기거나 지워도 다른 쪽이 그대로 돌아요.

| 주소 | 역할 | 어디서 |
|---|---|---|
| `rink.splits.kr` | 화면 + `/api` 프록시 | Cloudflare Worker (`frontend/wrangler.jsonc`) |
| `rink-api.splits.kr:2053` | 백엔드 | 오라클 인스턴스의 2053 포트, Cloudflare 프록시 경유 |

- 브라우저는 `rink.splits.kr`만 불러요. Worker가 `/api` 요청을 백엔드 주소로 넘겨요.
- 2053은 Cloudflare가 프록시하는 HTTPS 포트 중 하나예요(8443은 `reservation`이 써요).
- `rink.splits.kr`은 프런트를 처음 배포할 때 Cloudflare에 자동으로 만들어져요.
- MySQL은 메모리를 작게 잡았어요(`docker-compose.prod.yml`). 백엔드와 합쳐 500MB쯤 써요.

### 처음 한 번 (사람이 직접)

`reservation`이 이미 배포돼 있다고 보고 적어요(저장소 비밀값과 Cloudflare 설정을 같이 써요).

1. Cloudflare DNS에 A 레코드를 추가해요: 이름 `rink-api`, 값은 인스턴스 공인 IP, **프록시됨**. `court-api` 레코드와 같은 값이에요.
2. 오라클 콘솔에서 인스턴스의 보안 목록에 수신 규칙을 추가해요: 소스 `0.0.0.0/0`, 프로토콜 TCP, 대상 포트 `2053`. `reservation`의 8443 규칙과 같은 자리에 같은 모양으로 넣으면 돼요.
3. 이 코드가 `main`에 들어간 뒤, 인스턴스에서 코드를 받고 스크립트를 돌려요. 클럽 이름과 임원 PIN을 물어봐요.

   ```bash
   cd ~/splits && git fetch origin && git checkout --force origin/main
   ```

   ```bash
   ./ledger/scripts/server-setup.sh
   ```

   스크립트가 하는 일: 인증서 준비 → 비밀값을 난수로 채운 `.env` 만들기 → 백엔드 띄우기 → 클럽 만들기 → 클럽 생성 통로 닫기. 끝에 참석자용 링크를 보여줘요. 중간에 실패해도 다시 돌리면 이어서 해요.

   인증서는 `reservation`의 것이 `rink-api.splits.kr`까지 덮으면(`*.splits.kr`로 만들었다면) `ledger/certs`로 복사해요. 덮지 않으면 스크립트가 멈추고 새로 만들 곳을 알려줘요.
4. GitHub의 Actions 탭에서 `ledger-deploy`를 골라 **Run workflow**를 눌러요. 프런트가 `rink.splits.kr`에 올라가요.

### 이후

`ledger-v0.1.0` 같은 태그를 푸시하거나 Actions 탭에서 `ledger-deploy`를 실행하면 백엔드와 프런트가 올라가요. 서버에 들어갈 일은 없어요.
이 워크플로는 `reservation` 배포와 같은 줄에 서요. 둘이 인스턴스의 같은 체크아웃(`~/splits`)을 바꾸기 때문이에요.

### 잘 안 될 때

- 스크립트가 "인증서가 없어요"라고 하면 Cloudflare의 SSL/TLS > Origin Server에서 인증서를 만들어 `ledger/certs/origin.pem`과 `origin.key`로 저장하고 다시 돌려요.
- 스크립트는 끝났는데 `rink.splits.kr`에서 API가 안 되면(522나 시간 초과) 1번 레코드와 2번 규칙을 다시 봐요. 서버 안에서는 `docker exec ledger-prod-backend curl -sk https://localhost:8443/api/v1/health`로 확인해요.
- 참석자용 링크를 잃어버리면 인스턴스에서 다시 볼 수 있어요.

  ```bash
  cd ~/splits/ledger && docker compose -f docker-compose.prod.yml exec mysql sh -c 'MYSQL_PWD=$MYSQL_PASSWORD mysql -u$MYSQL_USER -N $MYSQL_DATABASE -e "select access_token from club"'
  ```

### 운영을 시작하기 전에

- 참석자용 링크를 아는 사람은 이름을 등록하고 체크인할 수 있어요. 링크는 클럽 카톡방에만 올려요.
- DB 백업이 없어요. `ledger_mysql_data` 볼륨을 주기적으로 덤프하는 일은 따로 정해야 해요.

## 아직 없는 것

- DB 백업.
- 입금 하나를 여러 사람에게 나눠 붙이기. 지금은 낸 사람에게 붙이고 조정으로 옮기거나, 가족이면 "같이 내는 사람"으로 묶어요.
- 토스 엑셀이 아닌 거래내역(글 붙여넣기, 다른 은행).
- 장부 전체 내보내기.
- 운영자 화면에서 클럽 만들기. 클럽은 서버에서 `scripts/server-setup.sh`로 만들어요. 다시 돌리면 클럽을 하나 더 만들지 물어봐요.

## 테스트

```bash
cd ledger/backend && ./gradlew test
```

```bash
cd ledger/frontend && npm test && npm run build
```

- 백엔드 테스트는 실제 마이그레이션(`V1__init.sql`, `V2__money.sql`)으로 H2에 스키마를 만들어 돌리고, 시계를 옮겨 가며 회차 상태를 확인해요.
- 통장 파일 테스트는 토스 거래내역과 같은 모양의 엑셀을 테스트 안에서 만들어 올려요. 실제 파일은 저장소에 없어요.
- 프런트는 화면 렌더링 테스트를 두지 않고, 순수 로직(날짜 표기, 상태 문구, 출석 글과 표 만들기, 검색어 정리)만 테스트해요.
- 테스트 데이터의 이름은 모두 가상이에요. **저장소가 공개라서 실제 명단, 카톡 내보내기 파일, 거래내역은 넣지 않아요.**
