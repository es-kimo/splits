# ledger

대관하는 날 **참석자가 직접 체크인하고, 임원이 한 화면에서 인원을 확인하는** 도구예요.
설계와 배경은 [docs/ledger/design.md](../docs/ledger/design.md)에 있어요. 지금은 그 문서의 1단계(체크인)까지예요.

- 카톡방 링크나 빙상장 QR로 들어와요. 설치와 가입이 없어요.
- 처음 한 번 이름을 찾거나 등록하면 다음부터는 한 번만 눌러요.
- 임원은 PIN으로 들어가 현황을 보고, 빠진 사람을 넣고, 마감해요.
- 출석은 지금 쓰는 시트에 붙여넣을 수 있는 표로 복사해요.

## 하지 않는 것 (1단계)

- 돈을 다루지 않아요. 요금 계산, 입금 대조, 미납은 2단계예요. 입금 안내는 임원이 적은 글을 그대로 보여줄 뿐이에요.
- 본인 확인을 하지 않아요. 링크를 아는 사람은 누구 이름으로든 체크인할 수 있고, 대신 모든 변경을 기록해요.

## 구조

```
ledger/
  backend/    Kotlin + Spring Boot, Flyway, MySQL 8 (로컬은 H2)
  frontend/   Vite + React SPA, @es-kimo/design-system, Cloudflare Worker(API 프록시)
```

| 저장 단위 | 담는 것 |
|---|---|
| 사람 (`person`) | 이름, 메모(소속 등), 합쳐진 대상 |
| 회차 (`rink_session`) | 날짜, 시작 시각, 장소, 연 시각, 마감 시각 |
| 출석 (`attendance`) | 회차, 사람, 동반 인원, 누가 넣었는지 |
| 변경 기록 (`event_log`) | 누가 언제 무엇을 바꿨는지 |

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
| 임원 | PIN을 넣고 받은 30일짜리 토큰 | `X-Admin-Token` |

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
| POST | `/admin/sessions/{id}/auto` | | `Session`. 연 것·마감을 풀고 시간에 맡겨요 |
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

`reservation`과 같은 오라클 인스턴스, 같은 Cloudflare 영역(`splits.kr`)에 올려요.

| 주소 | 역할 | 어디서 |
|---|---|---|
| `rink.splits.kr` | 화면 + `/api` 프록시 | Cloudflare Worker (`frontend/wrangler.jsonc`) |
| `rink-api.splits.kr` | 백엔드 | 오라클 인스턴스의 2053 포트, Cloudflare 프록시 경유 |

- 8443은 `reservation`이 쓰고 있어서 2053을 써요. Cloudflare가 프록시하는 HTTPS 포트 중 하나예요.
- 주소를 바꾸려면 `frontend/wrangler.jsonc`의 두 곳과 아래 DNS 이름을 함께 바꿔요.
- MySQL은 메모리를 작게 잡았어요(`docker-compose.prod.yml`). 백엔드와 합쳐 500MB쯤 써요.

### 처음 한 번 (사람이 직접)

1. Cloudflare DNS에 A 레코드 `rink-api` → 인스턴스 공인 IP를 **프록시됨**으로 추가해요.
2. 오라클 콘솔의 보안 목록에 수신 규칙(TCP 2053)을 추가해요.
3. 인스턴스에서 환경 파일을 만들어 채워요.

   ```bash
   cd ~/splits/ledger && cp env.example .env
   ```

4. 인증서를 `certs/origin.pem`, 개인 키를 `certs/origin.key`로 두고, 컨테이너 사용자(UID 1001)만 읽게 해요. `reservation`에서 만든 Cloudflare Origin CA 인증서가 `*.splits.kr`을 덮으면 그대로 복사해도 돼요. 아니면 `rink-api.splits.kr`용으로 새로 만들어요.

   ```bash
   sudo cp -r ~/splits/reservation/certs ~/splits/ledger/certs
   ```

   ```bash
   sudo chown -R 1001:1001 certs && sudo chmod 600 certs/origin.key
   ```

5. 백엔드를 띄워요.

   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```

6. 클럽을 만들고, `.env`의 `BOOTSTRAP_SECRET`을 비운 뒤 백엔드를 다시 띄워 엔드포인트를 닫아요. 응답의 `accessToken`이 참석자용 링크(`https://rink.splits.kr/g/<accessToken>`)에 들어가요.

   ```bash
   curl -s -X POST https://rink-api.splits.kr:2053/api/v1/bootstrap/clubs -H 'Content-Type: application/json' -H 'X-Bootstrap-Secret: <BOOTSTRAP_SECRET 값>' -d '{"name":"<클럽 이름>","adminPin":"<PIN>"}' -w '\n%{http_code} %{content_type}\n'
   ```

GitHub 저장소 비밀값(`ORACLE_HOST`, `ORACLE_USERNAME`, `ORACLE_SSH_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`)은 `reservation`과 같은 것을 써요.

### 이후

`ledger-v0.1.0` 같은 태그를 푸시하면 `.github/workflows/ledger-deploy.yml`이 백엔드와 프런트를 올려요.
이 워크플로는 `reservation` 배포와 같은 줄에 서요. 둘이 인스턴스의 같은 체크아웃(`~/splits`)을 바꾸기 때문이에요.

### 운영을 시작하기 전에

- 참석자용 링크를 아는 사람은 이름을 등록하고 체크인할 수 있어요. 링크는 클럽 카톡방에만 올려요.
- DB 백업이 없어요. `ledger_mysql_data` 볼륨을 주기적으로 덤프하는 일은 따로 정해야 해요.

## 아직 없는 것

- DB 백업.
- 넓은 화면 배치. PC에서는 좁은 화면이 가운데 기둥으로 보여요.
- 요금, 입금 대조, 미납(2단계).

## 테스트

```bash
cd ledger/backend && ./gradlew test
```

```bash
cd ledger/frontend && npm test && npm run build
```

- 백엔드 테스트는 실제 마이그레이션(`V1__init.sql`)으로 H2에 스키마를 만들어 돌리고, 시계를 옮겨 가며 회차 상태를 확인해요.
- 프런트는 화면 렌더링 테스트를 두지 않고, 순수 로직(날짜 표기, 상태 문구, 출석 글과 표 만들기, 검색어 정리)만 테스트해요.
- 테스트 데이터의 이름은 모두 가상이에요. **저장소가 공개라서 실제 명단, 카톡 내보내기 파일, 거래내역은 넣지 않아요.**
