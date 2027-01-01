package kr.splits.ledger

import org.junit.jupiter.api.Test
import org.springframework.http.HttpMethod
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AdminApiTest : ApiTestSupport() {

    @Test
    fun `비밀값이 틀리면 클럽을 만들 수 없다`() {
        val body = mapOf("name" to "몰래 만든 클럽", "adminPin" to "1234")

        assertEquals(404, call(HttpMethod.POST, "/bootstrap/clubs", body = body).status)
        assertEquals(
            404,
            call(HttpMethod.POST, "/bootstrap/clubs", body = body, extraHeaders = mapOf("X-Bootstrap-Secret" to "wrong")).status,
        )
    }

    @Test
    fun `임원 토큰이 없으면 현황도 명단도 볼 수 없다`() {
        val club = createClub("가람")
        val sessionId = club.session()

        assertEquals(401, call(HttpMethod.GET, "/admin/people", club.token).status)
        assertEquals(401, call(HttpMethod.GET, "/admin/sessions/$sessionId/board", club.token, adminToken = "123.bogus").status)
        assertEquals(401, call(HttpMethod.POST, "/admin/sessions", club.token, body = mapOf("date" to "2027-02-07", "startTime" to "10:30")).status)
        assertEquals("ADMIN_TOKEN_INVALID", call(HttpMethod.GET, "/admin/export", club.token).code)
    }

    @Test
    fun `다른 클럽의 임원 토큰은 통하지 않는다`() {
        val mine = createClub("가람")
        val other = createClub("나래")

        assertEquals(401, call(HttpMethod.GET, "/admin/people", mine.token, adminToken = other.adminToken).status)
    }

    @Test
    fun `PIN을 다섯 번 틀리면 맞는 PIN도 잠시 막힌다`() {
        val club = createClub()

        repeat(5) {
            assertEquals(401, call(HttpMethod.POST, "/admin/login", club.token, body = mapOf("pin" to "0000")).status)
        }
        val locked = call(HttpMethod.POST, "/admin/login", club.token, body = mapOf("pin" to TEST_PIN))

        assertEquals(429, locked.status)
        assertEquals("ADMIN_LOCKED", locked.code)
    }

    @Test
    fun `현황은 바뀐 게 없으면 본문 없이 답한다`() {
        val club = createClub("가람", "나래")
        val sessionId = club.session()
        club.checkIn("가람", sessionId)

        val board = club.board(sessionId)
        val version = board.body["version"].asLong()
        assertEquals(204, club.board(sessionId, since = version).status)

        club.checkIn("나래", sessionId, companions = 2)
        val changed = club.board(sessionId, since = version)

        assertEquals(200, changed.status)
        assertEquals(listOf("가람", "나래"), changed.body.names())
        assertEquals(4, changed.body["session"]["headcount"].asInt())
        assertTrue(changed.body["version"].asLong() > version)
    }

    @Test
    fun `임원은 끝난 회차에도 이름만으로 사람을 만들어 넣는다`() {
        val club = createClub("가람")
        val sessionId = club.session(date = "2026-12-20")

        val added = club.admin(HttpMethod.POST, "/sessions/$sessionId/attendances", mapOf("name" to "라온", "note" to "지인", "companions" to 1))
        assertEquals(200, added.status)
        assertEquals("ENDED", added.body["session"]["state"].asText())
        assertEquals("OFFICER", added.body["attendances"][0]["source"].asText())
        assertEquals(2, added.body["session"]["headcount"].asInt())

        // 같은 이름과 메모로 또 넣으면 사람이 새로 생기지 않는다.
        club.admin(HttpMethod.POST, "/sessions/$sessionId/attendances", mapOf("name" to "라온", "note" to "지인"))
        val people = club.admin(HttpMethod.GET, "/people?q=라온")
        assertEquals(1, people.body.size())
        assertEquals(1, people.body[0]["attendCount"].asInt())
        assertEquals("2026-12-20", people.body[0]["lastAttendedOn"].asText())

        assertEquals(400, club.admin(HttpMethod.POST, "/sessions/$sessionId/attendances", mapOf("companions" to 1)).status)
    }

    @Test
    fun `임원이 동반 인원을 고치고 출석을 지운다`() {
        val club = createClub("가람", "나래")
        val sessionId = club.session()
        club.checkIn("가람", sessionId)
        val attendanceId = club.checkIn("나래", sessionId).body["attendance"]["id"].asLong()

        val updated = club.admin(HttpMethod.PATCH, "/sessions/$sessionId/attendances/$attendanceId", mapOf("companions" to 3))
        assertEquals(5, updated.body["session"]["headcount"].asInt())

        val removed = club.admin(HttpMethod.DELETE, "/sessions/$sessionId/attendances/$attendanceId")
        assertEquals(listOf("가람"), removed.body.names())
        assertEquals(404, club.admin(HttpMethod.DELETE, "/sessions/$sessionId/attendances/$attendanceId").status)
        assertTrue(club.today("나래").body["attendance"].isNull)

        val events = club.admin(HttpMethod.GET, "/sessions/$sessionId/events")
        assertEquals("ATTENDANCE_CANCEL", events.body[0]["type"].asText())
        assertEquals("임원", events.body[0]["actor"].asText())
        assertTrue(events.body.any { it["type"].asText() == "CHECKIN" && it["actor"].asText() == "가람" })
    }

    @Test
    fun `같은 날짜와 시각의 회차는 하나뿐이고 출석이 있으면 지울 수 없다`() {
        val club = createClub("가람")
        val sessionId = club.session()

        val duplicate = club.admin(HttpMethod.POST, "/sessions", mapOf("date" to "2027-01-03", "startTime" to "10:30"))
        assertEquals(409, duplicate.status)
        assertEquals("SESSION_EXISTS", duplicate.code)
        assertEquals(400, club.admin(HttpMethod.POST, "/sessions", mapOf("date" to "1월 3일", "startTime" to "10:30")).status)

        val attendanceId = club.checkIn("가람", sessionId).body["attendance"]["id"].asLong()
        val blocked = club.admin(HttpMethod.DELETE, "/sessions/$sessionId")
        assertEquals(409, blocked.status)
        assertEquals("SESSION_HAS_ATTENDANCE", blocked.code)

        club.admin(HttpMethod.DELETE, "/sessions/$sessionId/attendances/$attendanceId")
        assertEquals(204, club.admin(HttpMethod.DELETE, "/sessions/$sessionId").status)
        assertEquals(0, club.admin(HttpMethod.GET, "/sessions").body.size())
    }

    @Test
    fun `회차 시각과 장소를 고친다`() {
        val club = createClub()
        val sessionId = club.session(place = "실내 빙상장")

        val moved = club.admin(HttpMethod.PATCH, "/sessions/$sessionId", mapOf("startTime" to "06:00", "place" to ""))

        assertEquals("06:00", moved.body["startTime"].asText())
        assertTrue(moved.body["place"].isNull)
        // 06:00 시작이면 10:00에는 이미 끝났다.
        assertEquals("ENDED", moved.body["state"].asText())
        assertEquals(1, club.admin(HttpMethod.GET, "/sessions").body.size())
    }

    @Test
    fun `두 이름을 합치면 출석이 남는 쪽으로 따라가고 예전 기기도 이어진다`() {
        val club = createClub("가람", "가랑", "나래")
        val first = club.session(date = "2026-12-20")
        val second = club.session(date = "2027-01-03")
        // 오타로 만든 "가랑"이 12월에 한 번, 1월에는 두 이름이 모두 들어갔다.
        club.admin(HttpMethod.POST, "/sessions/$first/attendances", mapOf("personId" to club.id("가랑")))
        club.checkIn("가람", second)
        club.checkIn("가랑", second, companions = 2)

        val merged = club.admin(HttpMethod.POST, "/people/${club.id("가랑")}/merge", mapOf("intoId" to club.id("가람")))

        assertEquals(200, merged.status)
        assertEquals("가람", merged.body["name"].asText())
        val board = club.board(second).body
        assertEquals(listOf("가람"), board.names())
        assertEquals(2, board["attendances"][0]["companions"].asInt())
        assertEquals(listOf("가람"), club.board(first).body.names())

        // 합쳐진 이름은 목록과 검색에서 사라진다.
        assertEquals(listOf("가람", "나래"), club.admin(HttpMethod.GET, "/people").body.map { it["name"].asText() })
        assertEquals(2, club.admin(HttpMethod.GET, "/people?q=가람").body[0]["attendCount"].asInt())

        // "가랑"으로 기억하던 기기는 "가람"으로 이어진다.
        val today = club.today("가랑")
        assertEquals(club.id("가람"), today.body["me"]["id"].asLong())
        assertFalse(today.body["attendance"].isNull)

        assertEquals(400, club.admin(HttpMethod.POST, "/people/${club.id("가람")}/merge", mapOf("intoId" to club.id("가람"))).status)
        assertEquals(404, club.admin(HttpMethod.POST, "/people/${club.id("가랑")}/merge", mapOf("intoId" to club.id("나래"))).status)
    }

    @Test
    fun `여러 명을 한꺼번에 넣으면 이미 있는 이름은 건너뛴다`() {
        val club = createClub("가람")

        val result = club.admin(HttpMethod.POST, "/people/bulk", mapOf("names" to listOf("가람", " 나래 ", "다온", "나래", "", "가".repeat(41))))

        assertEquals(2, result.body["created"].asInt())
        assertEquals(listOf("가람", "나래", "가".repeat(40)), result.body["skipped"].map { it.asText() })
        assertEquals(listOf("가람", "나래", "다온"), club.admin(HttpMethod.GET, "/people").body.map { it["name"].asText() })
    }

    @Test
    fun `사람 이름과 메모를 고치고 같은 이름과 겹치면 막는다`() {
        val club = createClub("가람", "나래")

        val renamed = club.admin(HttpMethod.PATCH, "/people/${club.id("나래")}", mapOf("name" to "나래", "note" to "코치"))
        assertEquals("코치", renamed.body["note"].asText())

        val clash = club.admin(HttpMethod.PATCH, "/people/${club.id("나래")}", mapOf("name" to "가람", "note" to ""))
        assertEquals(409, clash.status)
        assertEquals("PERSON_EXISTS", clash.code)
    }

    @Test
    fun `내보내기는 기간 안의 회차를 열로 온 사람을 줄로 준다`() {
        val club = createClub("가람", "나래", "다온")
        val first = club.session(date = "2027-01-03")
        val second = club.session(date = "2027-01-17")
        club.session(date = "2027-02-07")
        club.checkIn("나래", first, companions = 1)
        club.checkIn("가람", first)
        club.admin(HttpMethod.POST, "/sessions/$second/attendances", mapOf("personId" to club.id("가람")))

        val export = club.admin(HttpMethod.GET, "/export?from=2027-01-01&to=2027-01-31")

        assertEquals(listOf(first, second), export.body["sessions"].map { it["id"].asLong() })
        assertEquals(listOf("가람", "나래"), export.body["rows"].map { it["name"].asText() })
        assertEquals(1, export.body["rows"][0]["marks"]["$first"].asInt())
        assertEquals(1, export.body["rows"][0]["marks"]["$second"].asInt())
        assertEquals(2, export.body["rows"][1]["marks"]["$first"].asInt())
        assertFalse(export.body["rows"][1]["marks"].has("$second"))

        // 기간을 안 주면 이번 달(1월)이다.
        assertEquals(2, club.admin(HttpMethod.GET, "/export").body["sessions"].size())
        assertEquals(400, club.admin(HttpMethod.GET, "/export?from=2027-02-01&to=2027-01-01").status)
    }

    @Test
    fun `설정을 바꾸면 참석자 화면에 안내가 보이고 PIN을 바꾸면 예전 토큰이 끊긴다`() {
        val club = createClub()

        val saved = club.admin(
            HttpMethod.PATCH, "/settings",
            mapOf("notice" to "정회원 10,000원\n비회원 15,000원", "account" to "가상은행 000-0000-0000"),
        )
        assertEquals(200, saved.status)
        val seen = call(HttpMethod.GET, "/club", club.token)
        assertEquals("정회원 10,000원\n비회원 15,000원", seen.body["notice"].asText())
        assertEquals("가상은행 000-0000-0000", seen.body["account"].asText())

        assertTrue(club.admin(HttpMethod.PATCH, "/settings", mapOf("account" to " ")).body["account"].isNull)

        assertEquals(200, club.admin(HttpMethod.PATCH, "/settings", mapOf("newPin" to "135790")).status)
        assertEquals(401, club.admin(HttpMethod.GET, "/settings").status)
        assertEquals(200, call(HttpMethod.POST, "/admin/login", club.token, body = mapOf("pin" to "135790")).status)
    }
}
