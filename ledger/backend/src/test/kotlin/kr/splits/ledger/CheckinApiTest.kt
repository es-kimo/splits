package kr.splits.ledger

import org.junit.jupiter.api.Test
import org.springframework.http.HttpMethod
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class CheckinApiTest : ApiTestSupport() {

    @Test
    fun `링크가 없거나 틀리면 아무것도 볼 수 없다`() {
        assertEquals(401, call(HttpMethod.GET, "/today").status)
        assertEquals("CLUB_TOKEN_INVALID", call(HttpMethod.GET, "/club", clubToken = "nope").code)
    }

    @Test
    fun `체크인하면 오늘 화면에 내 출석이 보이고 인원이 는다`() {
        val club = createClub("가람", "나래")
        val sessionId = club.session(place = "실내 빙상장")

        val before = club.today("가람")
        assertEquals("OPEN", before.body["session"]["state"].asText())
        assertTrue(before.body["attendance"].isNull)

        val result = club.checkIn("가람", sessionId)

        assertEquals(200, result.status)
        assertEquals("가람", result.body["me"]["name"].asText())
        assertEquals(0, result.body["attendance"]["companions"].asInt())
        assertEquals(1, result.body["session"]["headcount"].asInt())
        assertEquals("실내 빙상장", result.body["session"]["place"].asText())
        assertEquals("10:30", result.body["session"]["startTime"].asText())
    }

    @Test
    fun `두 번 눌러도 출석은 한 줄이고 동반 인원만 바뀐다`() {
        val club = createClub("가람")
        val sessionId = club.session()

        club.checkIn("가람", sessionId)
        club.checkIn("가람", sessionId)
        val withKids = club.checkIn("가람", sessionId, companions = 2)

        assertEquals(2, withKids.body["attendance"]["companions"].asInt())
        assertEquals(3, withKids.body["session"]["headcount"].asInt())
        assertEquals(listOf("가람"), club.board(sessionId).body.names())
    }

    @Test
    fun `동반 인원을 안 보내고 다시 누르면 넣어 둔 인원이 그대로다`() {
        val club = createClub("가람")
        val sessionId = club.session()
        club.checkIn("가람", sessionId, companions = 1)

        val again = call(HttpMethod.POST, "/sessions/$sessionId/checkin", club.token, personId = club.id("가람"))

        assertEquals(1, again.body["attendance"]["companions"].asInt())
    }

    @Test
    fun `동반 인원은 0에서 9명까지다`() {
        val club = createClub("가람")
        val sessionId = club.session()

        assertEquals(400, club.checkIn("가람", sessionId, companions = 10).status)
        assertEquals(400, club.checkIn("가람", sessionId, companions = -1).status)
    }

    @Test
    fun `취소하면 현황에서 빠지고 다시 체크인할 수 있다`() {
        val club = createClub("가람", "나래")
        val sessionId = club.session()
        club.checkIn("가람", sessionId)
        club.checkIn("나래", sessionId)

        val cancelled = call(HttpMethod.DELETE, "/sessions/$sessionId/checkin", club.token, personId = club.id("가람"))

        assertTrue(cancelled.body["attendance"].isNull)
        assertEquals(listOf("나래"), club.board(sessionId).body.names())
        assertEquals(200, club.checkIn("가람", sessionId).status)
        assertEquals(listOf("나래", "가람"), club.board(sessionId).body.names())
    }

    @Test
    fun `시작 한 시간 전부터 세 시간 뒤까지만 체크인을 받는다`() {
        val club = createClub("가람")
        val sessionId = club.session()

        clock.set("2027-01-03T09:29")
        assertEquals("SCHEDULED", club.today().body["session"]["state"].asText())
        val early = club.checkIn("가람", sessionId)
        assertEquals(409, early.status)
        assertEquals("SESSION_NOT_OPEN", early.code)

        clock.set("2027-01-03T09:30")
        assertEquals("OPEN", club.today().body["session"]["state"].asText())
        assertEquals(200, club.checkIn("가람", sessionId).status)

        clock.set("2027-01-03T13:31")
        assertEquals("ENDED", club.today().body["session"]["state"].asText())
        assertEquals(409, call(HttpMethod.DELETE, "/sessions/$sessionId/checkin", club.token, personId = club.id("가람")).status)
        // 끝난 뒤에도 내 체크인은 보인다.
        assertEquals(1, club.today("가람").body["attendance"]["companions"].asInt() + 1)
    }

    @Test
    fun `임원이 열면 시간 전에도 되고 마감하면 안 된다`() {
        val club = createClub("가람", "나래")
        val sessionId = club.session(date = "2027-01-17")

        assertEquals(409, club.checkIn("가람", sessionId).status)

        val opened = club.admin(HttpMethod.POST, "/sessions/$sessionId/open").body
        assertEquals("OPEN", opened["state"].asText())
        assertTrue(opened["openedByOfficer"].asBoolean())
        assertEquals(200, club.checkIn("가람", sessionId).status)

        val closed = club.admin(HttpMethod.POST, "/sessions/$sessionId/close").body
        assertEquals("CLOSED", closed["state"].asText())
        assertFalse(closed["openedByOfficer"].asBoolean())
        assertEquals(409, club.checkIn("나래", sessionId).status)

        val released = club.admin(HttpMethod.POST, "/sessions/$sessionId/auto").body
        assertEquals("SCHEDULED", released["state"].asText())
        assertFalse(released["openedByOfficer"].asBoolean())
        assertEquals("마감을 풀었어요", club.admin(HttpMethod.GET, "/sessions/$sessionId/events").body[0]["detail"].asText())

        // 직접 연 것을 풀면 그렇게 적힌다.
        club.admin(HttpMethod.POST, "/sessions/$sessionId/open")
        club.admin(HttpMethod.POST, "/sessions/$sessionId/auto")
        assertEquals("직접 연 것을 취소했어요", club.admin(HttpMethod.GET, "/sessions/$sessionId/events").body[0]["detail"].asText())
    }

    @Test
    fun `오늘 화면은 열린 회차를 먼저 보여주고 없으면 가장 가까운 예정 회차를 보여준다`() {
        val club = createClub()
        assertTrue(club.today().body["session"].isNull)

        val later = club.session(date = "2027-01-17")
        val sooner = club.session(date = "2027-01-10")
        clock.set("2027-01-05T12:00")
        assertEquals(sooner, club.today().body["session"]["id"].asLong())

        club.admin(HttpMethod.POST, "/sessions/$later/open")
        assertEquals(later, club.today().body["session"]["id"].asLong())
    }

    @Test
    fun `처음 온 사람은 직접 등록하고 바로 체크인한다`() {
        val club = createClub("가람")
        val sessionId = club.session()

        val registered = call(HttpMethod.POST, "/people", club.token, body = mapOf("name" to "  다온 ", "note" to "빙상 모임"))
        assertEquals(201, registered.status)
        assertEquals("다온", registered.body["name"].asText())

        val checked = call(HttpMethod.POST, "/sessions/$sessionId/checkin", club.token, personId = registered.body["id"].asLong())
        assertEquals(200, checked.status)
        val row = club.board(sessionId).body["attendances"][0]
        assertEquals("다온", row["name"].asText())
        assertEquals("빙상 모임", row["note"].asText())
        assertEquals("SELF", row["source"].asText())
    }

    @Test
    fun `같은 이름은 메모가 달라야 등록된다`() {
        val club = createClub("가람")

        val same = call(HttpMethod.POST, "/people", club.token, body = mapOf("name" to "가 람"))
        assertEquals(409, same.status)
        assertEquals("PERSON_EXISTS", same.code)

        assertEquals(201, call(HttpMethod.POST, "/people", club.token, body = mapOf("name" to "가람", "note" to "대학 동아리")).status)
        assertEquals(409, call(HttpMethod.POST, "/people", club.token, body = mapOf("name" to "가람", "note" to "대학동아리")).status)
        assertEquals(400, call(HttpMethod.POST, "/people", club.token, body = mapOf("name" to "  ")).status)
    }

    @Test
    fun `이름 찾기는 두 글자부터 되고 쓰지 않는 사람은 나오지 않는다`() {
        val club = createClub("김가람", "김나래", "이다온")
        club.admin(HttpMethod.PATCH, "/people/${club.id("김나래")}", mapOf("active" to false))

        val short = call(HttpMethod.GET, "/people/search?q=김", club.token)
        assertEquals(400, short.status)
        assertEquals("QUERY_TOO_SHORT", short.code)
        // LIKE 와일드카드만 보내서 명단 전체를 훑을 수 없다.
        assertEquals(400, call(HttpMethod.GET, "/people/search?q=__", club.token).status)
        assertEquals(400, call(HttpMethod.GET, "/people/search", club.token).status)

        val found = call(HttpMethod.GET, "/people/search?q=김가", club.token)
        assertEquals(listOf("김가람"), found.body.map { it["name"].asText() })
        assertEquals(0, call(HttpMethod.GET, "/people/search?q=김나", club.token).body.size())
        assertEquals(listOf("이다온"), call(HttpMethod.GET, "/people/search?q=다온", club.token).body.map { it["name"].asText() })
    }

    @Test
    fun `다른 클럽 사람의 번호로는 체크인할 수 없다`() {
        val mine = createClub("가람")
        val other = createClub("나래")
        val sessionId = mine.session()

        val result = call(HttpMethod.POST, "/sessions/$sessionId/checkin", mine.token, personId = other.id("나래"))
        assertEquals(400, result.status)
        assertEquals("PERSON_INVALID", result.code)
        assertTrue(call(HttpMethod.GET, "/today", mine.token, personId = other.id("나래")).body["me"].isNull)

        // 다른 클럽의 회차 번호도 통하지 않는다.
        val otherSession = other.session()
        assertEquals(404, mine.checkIn("가람", otherSession).status)
    }

    @Test
    fun `내 기록은 내 출석만 최신순으로 준다`() {
        val club = createClub("가람", "나래")
        val first = club.session(date = "2026-12-20")
        val second = club.session(date = "2027-01-03")
        club.admin(HttpMethod.POST, "/sessions/$first/attendances", mapOf("personId" to club.id("가람")))
        club.admin(HttpMethod.POST, "/sessions/$first/attendances", mapOf("personId" to club.id("나래")))
        club.checkIn("가람", second, companions = 1)

        val history = call(HttpMethod.GET, "/me/attendances", club.token, personId = club.id("가람"))

        assertEquals("가람", history.body["me"]["name"].asText())
        assertEquals(listOf("2027-01-03", "2026-12-20"), history.body["items"].map { it["date"].asText() })
        assertEquals(1, history.body["items"][0]["companions"].asInt())
        assertEquals(400, call(HttpMethod.GET, "/me/attendances", club.token).status)
    }
}
