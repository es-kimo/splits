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

화면은 폭 1024px을 기준으로 좁은 화면과 넓은 화면 두 벌이에요. 어느 쪽을 그릴지는 `frontend/src/lib/viewport.ts`의 `useWide()`가 정하고, 넓은 화면의 틀(왼쪽 내비와 본문)은 `components/Shell.tsx`에 있어요. 기준 폭을 바꿀 때는 `viewport.ts`와 `styles/app.css`의 미디어 쿼리를 같이 바꿔요.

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
