package kr.splits.ledger

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.springframework.http.HttpMethod

/** 요금, 정회원 기간, 예외, 대신 내는 사람, 장부. 기준 시각은 2027-01-03(일) 10:00이다. */
class MoneyApiTest : ApiTestSupport() {

    private fun TestClub.member(name: String, startsOn: String, endsOn: String? = null): ApiResult =
        admin(HttpMethod.POST, "/people/${id(name)}/memberships", mapOf("startsOn" to startsOn, "endsOn" to endsOn))

    private fun TestClub.account(name: String): ApiResult = admin(HttpMethod.GET, "/ledger/accounts/${id(name)}")

    private fun TestClub.paid(name: String, amount: Int, date: String? = null): ApiResult =
        admin(HttpMethod.POST, "/bank/manual", mapOf("personId" to id(name), "amount" to amount, "date" to date))

    @Test
    fun `정회원은 정회원가 비회원은 비회원가이고 이름 없는 동반은 한 명당 비회원가다`() {
        val club = createClub("가람", "나래")
        club.member("가람", "2026-07-01")
        val session = club.session()

        val before = club.today("가람").body["fee"]
        assertEquals(10_000, before["memberPrice"].asInt())
        assertEquals(15_000, before["guestPrice"].asInt())
        assertEquals(10_000, before["rate"].asInt())
        assertEquals("MEMBER", before["rateKind"].asText())
        assertTrue(before["amount"].isNull)
        assertEquals("GUEST", club.today("나래").body["fee"]["rateKind"].asText())
        assertTrue(club.today().body["fee"]["rate"].isNull)

        assertEquals(25_000, club.checkIn("가람", session, companions = 1).body["fee"]["amount"].asInt())
        club.checkIn("나래", session)

        val board = club.board(session).body
        assertEquals(40_000, board["expectedTotal"].asInt())
        assertEquals(listOf("MEMBER", "GUEST"), board["attendances"].map { it["rateKind"].asText() })
        assertEquals(listOf(25_000, 15_000), board["attendances"].map { it["amount"].asInt() })

        val mine = call(HttpMethod.GET, "/me/attendances", club.token, personId = club.id("가람")).body
        assertEquals(25_000, mine["items"][0]["amount"].asInt())

        val people = club.admin(HttpMethod.GET, "/people").body.associateBy { it["name"].asText() }
        assertEquals("ACTIVE", people.getValue("가람")["memberState"].asText())
        assertEquals("2027-06-30", people.getValue("가람")["memberUntil"].asText())
        assertEquals("NONE", people.getValue("나래")["memberState"].asText())
    }

    @Test
    fun `정회원 기간이 지나도 클럽이 유지하기로 했으면 끝내기 전까지 정회원가다`() {
        val club = createClub("가람")
        val added = club.member("가람", "2025-12-01", "2026-11-30")
        val membershipId = added.body["memberships"][0]["id"].asLong()
        assertEquals("EXPIRED", added.body["memberState"].asText())
        assertEquals(409, club.member("가람", "2026-06-01").status)

        club.session()
        assertEquals("MEMBER", club.today("가람").body["fee"]["rateKind"].asText())

        club.admin(HttpMethod.PATCH, "/settings", mapOf("lapsePolicy" to "GUEST"))
        assertEquals("GUEST", club.today("가람").body["fee"]["rateKind"].asText())

        club.admin(HttpMethod.PATCH, "/settings", mapOf("lapsePolicy" to "KEEP"))
        val closed = club.admin(HttpMethod.POST, "/memberships/$membershipId/close").body
        assertEquals("NONE", closed["memberState"].asText())
        assertEquals("GUEST", club.today("가람").body["fee"]["rateKind"].asText())

        // 끝나는 날을 올해 6월로 고치면 다시 기간 안이다. 연회비는 기간마다 한 번이다.
        club.admin(HttpMethod.DELETE, "/memberships/$membershipId")
        club.member("가람", "2026-07-01")
        assertEquals("MEMBER", club.today("가람").body["fee"]["rateKind"].asText())
        assertEquals(-30_000, club.account("가람").body["entries"][0]["amount"].asInt())
    }

    @Test
    fun `예외 요금은 정한 날부터 걸리고 이번 출석만 따로 정할 수도 있다`() {
        val club = createClub("가람", "다온")
        val old = club.session(date = "2026-12-27")
        val today = club.session()
        club.admin(HttpMethod.POST, "/sessions/$old/attendances", mapOf("personId" to club.id("다온")))

        val added = club.admin(
            HttpMethod.POST, "/people/${club.id("다온")}/exceptions",
            mapOf("amount" to 0, "reason" to "보호자 동반 자녀"),
        )
        assertEquals(200, added.status)
        assertEquals("2027-01-03", added.body["exceptions"][0]["startsOn"].asText())
        assertEquals(400, club.admin(HttpMethod.POST, "/people/${club.id("다온")}/exceptions", mapOf("amount" to 0)).status)

        assertEquals("EXCEPTION", club.today("다온").body["fee"]["rateKind"].asText())
        assertEquals(15_000, club.checkIn("다온", today, companions = 1).body["fee"]["amount"].asInt())
        // 예외를 걸기 전 회차는 그대로 비회원가다.
        assertEquals(15_000, club.board(old).body["attendances"][0]["amount"].asInt())
        assertEquals(0, club.admin(HttpMethod.GET, "/people?q=다온").body[0]["exceptionAmount"].asInt())

        val attendanceId = club.board(today).body["attendances"][0]["id"].asLong()
        val version = club.board(today).body["version"].asLong()
        val overridden = club.admin(
            HttpMethod.PUT, "/sessions/$today/attendances/$attendanceId/override",
            mapOf("amount" to 5_000, "reason" to "행사 초대"),
        ).body
        assertEquals(5_000, overridden["attendances"][0]["amount"].asInt())
        assertEquals("OVERRIDE", overridden["attendances"][0]["rateKind"].asText())
        assertEquals("행사 초대", overridden["attendances"][0]["overrideReason"].asText())
        assertTrue(overridden["version"].asLong() > version)

        val cleared = club.admin(HttpMethod.DELETE, "/sessions/$today/attendances/$attendanceId/override").body
        assertEquals("EXCEPTION", cleared["attendances"][0]["rateKind"].asText())

        // 어제로 끝내면 오늘 회차는 다시 비회원가다. 끝을 없애면 다시 걸린다.
        val exceptionId = added.body["exceptions"][0]["id"].asLong()
        club.admin(HttpMethod.PATCH, "/exceptions/$exceptionId", mapOf("startsOn" to "2027-01-01", "endsOn" to "2027-01-02"))
        assertEquals("GUEST", club.today("다온").body["fee"]["rateKind"].asText())
        club.admin(HttpMethod.PATCH, "/exceptions/$exceptionId", mapOf("endsOn" to null))
        assertEquals("EXCEPTION", club.today("다온").body["fee"]["rateKind"].asText())
        assertEquals(0, club.admin(HttpMethod.DELETE, "/exceptions/$exceptionId").body["exceptions"].size())
    }

    @Test
    fun `장부는 먼저 생긴 요금부터 채우고 오늘 회차는 밀린 돈으로 치지 않는다`() {
        val club = createClub("가람", "나래")
        val first = club.session(date = "2026-12-20")
        val second = club.session(date = "2026-12-27")
        val today = club.session()
        listOf(first, second).forEach { club.admin(HttpMethod.POST, "/sessions/$it/attendances", mapOf("personId" to club.id("가람"))) }
        club.checkIn("가람", today)
        club.checkIn("나래", today)

        assertEquals(201, club.paid("가람", 20_000, "2026-12-21").status)

        val statement = club.account("가람").body
        val account = statement["account"]
        assertEquals(45_000, account["charged"].asInt())
        assertEquals(20_000, account["paid"].asInt())
        assertEquals(-25_000, account["balance"].asInt())
        assertEquals(10_000, account["due"].asInt())
        assertEquals("2026-12-27", account["oldestUnpaidOn"].asText())
        assertEquals("2026-12-21", account["lastPaidOn"].asText())
        assertEquals(listOf("SESSION", "PAYMENT", "SESSION", "SESSION"), statement["entries"].map { it["kind"].asText() })
        assertEquals(listOf(-15_000, 5_000, -10_000, -25_000), statement["entries"].map { it["balanceAfter"].asInt() })
        assertEquals(listOf(false, true, false, false), statement["entries"].map { it["removable"].asBoolean() })
        assertEquals(listOf(10_000, 15_000), statement["unpaid"].map { it["amount"].asInt() })
        assertEquals("12월 27일 (일) 대관", statement["unpaid"][0]["label"].asText())

        // 오늘 회차만 있는 사람은 아직 밀린 것이 아니다.
        val due = club.admin(HttpMethod.GET, "/ledger/accounts").body
        assertEquals(listOf("가람"), due["accounts"].map { it["name"].asText() })
        assertEquals(10_000, due["dueTotal"].asInt())
        assertEquals(1, due["duePeople"].asInt())
        assertEquals(2, club.admin(HttpMethod.GET, "/ledger/accounts?filter=all").body["accounts"].size())

        // 미리 낸 돈은 다음 회차에서 빠진다.
        club.paid("나래", 40_000)
        val credit = club.admin(HttpMethod.GET, "/ledger/accounts?filter=credit").body
        assertEquals(listOf("나래"), credit["accounts"].map { it["name"].asText() })
        assertEquals(25_000, credit["creditTotal"].asInt())

        // 조정: 양수는 낸 것으로, 음수는 더 받을 것으로 친다.
        val adjusted = club.admin(
            HttpMethod.POST, "/people/${club.id("가람")}/adjustments",
            mapOf("amount" to 10_000, "reason" to "현금으로 받음", "date" to "2026-12-28"),
        )
        assertEquals(0, adjusted.body["account"]["due"].asInt())
        assertEquals(10_000, adjusted.body["account"]["adjusted"].asInt())
        val adjustmentId = adjusted.body["entries"].first { it["kind"].asText() == "ADJUSTMENT" }["refId"].asLong()
        assertEquals(10_000, club.admin(HttpMethod.DELETE, "/adjustments/$adjustmentId").body["account"]["due"].asInt())
        assertEquals(400, club.admin(HttpMethod.POST, "/people/${club.id("가람")}/adjustments", mapOf("amount" to 0, "reason" to "x")).status)
    }

    @Test
    fun `대신 내는 사람을 정하면 요금과 입금이 그 사람 장부로 모인다`() {
        val club = createClub("가람", "다온", "라온")
        val session = club.session(date = "2026-12-27")
        listOf("가람", "다온").forEach { club.admin(HttpMethod.POST, "/sessions/$session/attendances", mapOf("personId" to club.id(it))) }

        val set = club.admin(HttpMethod.PUT, "/people/${club.id("다온")}/payer", mapOf("payerId" to club.id("가람")))
        assertEquals("가람", set.body["payer"]["name"].asText())
        assertEquals(listOf("다온"), club.admin(HttpMethod.GET, "/people/${club.id("가람")}/money").body["dependents"].map { it["name"].asText() })
        // 한 단계만 된다.
        assertEquals("PAYER_CHAIN", club.admin(HttpMethod.PUT, "/people/${club.id("가람")}/payer", mapOf("payerId" to club.id("라온"))).body["code"].asText())
        assertEquals("PAYER_CHAIN", club.admin(HttpMethod.PUT, "/people/${club.id("라온")}/payer", mapOf("payerId" to club.id("다온"))).body["code"].asText())

        club.paid("다온", 30_000, "2026-12-27")

        val byChild = club.account("다온").body
        assertEquals(club.id("가람"), byChild["account"]["personId"].asLong())
        assertEquals(30_000, byChild["account"]["charged"].asInt())
        assertEquals(0, byChild["account"]["balance"].asInt())
        assertEquals(setOf("가람", "다온"), byChild["entries"].map { it["personName"].asText() }.toSet())
        assertEquals(listOf("가람"), club.admin(HttpMethod.GET, "/ledger/accounts?filter=all").body["accounts"].map { it["name"].asText() })
        assertEquals("가람", club.admin(HttpMethod.GET, "/people?q=다온").body[0]["payerName"].asText())

        val cleared = club.admin(HttpMethod.PUT, "/people/${club.id("다온")}/payer", mapOf("payerId" to null))
        assertTrue(cleared.body["payer"].isNull)
        assertEquals(15_000, club.account("다온").body["account"]["balance"].asInt())
    }

    @Test
    fun `요금을 바꾸면 적용 시작일부터의 회차만 달라진다`() {
        val club = createClub("나래")
        val old = club.session(date = "2026-12-27")
        val today = club.session()
        club.admin(HttpMethod.POST, "/sessions/$old/attendances", mapOf("personId" to club.id("나래")))
        club.checkIn("나래", today)

        val version = club.board(today).body["version"].asLong()
        val saved = club.admin(HttpMethod.PATCH, "/settings", mapOf("guestPrice" to 18_000, "priceFrom" to "2027-01-01", "annualFee" to 40_000))
        // 열려 있는 현황 화면이 새 금액을 받도록 버전이 오른다.
        assertEquals(200, club.board(today, since = version).status)
        assertEquals(18_000, saved.body["guestPrice"].asInt())
        assertEquals(10_000, saved.body["memberPrice"].asInt())
        assertEquals(40_000, saved.body["annualFee"].asInt())

        assertEquals(15_000, club.board(old).body["attendances"][0]["amount"].asInt())
        assertEquals(18_000, club.board(today).body["attendances"][0]["amount"].asInt())
        assertEquals(40_000, club.admin(HttpMethod.POST, "/people/${club.id("나래")}/memberships", mapOf("startsOn" to "2027-02-01")).body["memberships"][0]["fee"].asInt())
        assertEquals(400, club.admin(HttpMethod.PATCH, "/settings", mapOf("memberPrice" to -1)).status)
    }

    @Test
    fun `총무 PIN을 정하면 임원은 돈을 바꾸지 못하고 기록에는 고른 이름이 남는다`() {
        val club = createClub("가람", "나래")
        val session = club.session()
        assertEquals("TREASURER", call(HttpMethod.POST, "/admin/login", club.token, body = mapOf("pin" to TEST_PIN)).body["role"].asText())
        assertFalse(club.admin(HttpMethod.GET, "/me").body["treasurerPinSet"].asBoolean())

        assertEquals("PIN_SAME", club.admin(HttpMethod.PATCH, "/settings", mapOf("newTreasurerPin" to TEST_PIN)).body["code"].asText())
        assertEquals(200, club.admin(HttpMethod.PATCH, "/settings", mapOf("newTreasurerPin" to "975310")).status)
        // 어느 PIN이든 바뀌면 예전 토큰은 끊긴다.
        assertEquals(401, club.admin(HttpMethod.GET, "/settings").status)

        val officer = call(HttpMethod.POST, "/admin/login", club.token, body = mapOf("pin" to TEST_PIN)).body
        val treasurer = call(HttpMethod.POST, "/admin/login", club.token, body = mapOf("pin" to "975310")).body
        assertEquals("OFFICER", officer["role"].asText())
        assertEquals("TREASURER", treasurer["role"].asText())
        val officerToken = officer["token"].asText()
        val treasurerToken = treasurer["token"].asText()
        fun asOfficer(method: HttpMethod, path: String, body: Any? = null) =
            call(method, "/admin$path", club.token, personId = club.id("나래"), adminToken = officerToken, body = body)

        val me = asOfficer(HttpMethod.GET, "/me").body
        assertEquals("OFFICER", me["role"].asText())
        assertTrue(me["treasurerPinSet"].asBoolean())
        assertEquals("나래", me["actor"]["name"].asText())

        val membership = mapOf("startsOn" to "2027-01-01")
        assertEquals("TREASURER_REQUIRED", asOfficer(HttpMethod.POST, "/people/${club.id("가람")}/memberships", membership).body["code"].asText())
        assertEquals(403, asOfficer(HttpMethod.GET, "/bank/summary").status)
        assertEquals(403, asOfficer(HttpMethod.GET, "/bank/tx").status)
        assertEquals(403, asOfficer(HttpMethod.PATCH, "/settings", mapOf("annualFee" to 1)).status)
        assertEquals(403, asOfficer(HttpMethod.POST, "/people/${club.id("가람")}/adjustments", mapOf("amount" to 1, "reason" to "x")).status)
        // 임원도 볼 수 있고, 출석과 안내 글은 고칠 수 있고, 손으로 입금 확인을 찍을 수 있다.
        assertEquals(200, asOfficer(HttpMethod.GET, "/ledger/accounts").status)
        assertEquals(200, asOfficer(HttpMethod.GET, "/people/${club.id("가람")}/money").status)
        assertEquals(200, asOfficer(HttpMethod.PATCH, "/settings", mapOf("notice" to "당일 입금")).status)
        assertEquals(201, asOfficer(HttpMethod.POST, "/bank/manual", mapOf("personId" to club.id("가람"), "amount" to 15_000)).status)
        assertEquals(200, asOfficer(HttpMethod.POST, "/sessions/$session/attendances", mapOf("personId" to club.id("가람"))).status)

        val asTreasurer = call(HttpMethod.POST, "/admin/people/${club.id("가람")}/memberships", club.token, adminToken = treasurerToken, body = membership)
        assertEquals(200, asTreasurer.status)

        val events = call(HttpMethod.GET, "/admin/sessions/$session/events", club.token, adminToken = officerToken).body
        assertEquals("임원 나래", events[0]["actor"].asText())
    }

    @Test
    fun `사람을 합치면 정회원 기간과 입금과 대신 내는 관계도 남는 쪽으로 간다`() {
        val club = createClub("가람", "가람이", "다온")
        club.member("가람이", "2026-07-01")
        club.paid("가람이", 50_000, "2026-12-01")
        club.admin(HttpMethod.PUT, "/people/${club.id("다온")}/payer", mapOf("payerId" to club.id("가람이")))

        assertEquals(200, club.admin(HttpMethod.POST, "/people/${club.id("가람이")}/merge", mapOf("intoId" to club.id("가람"))).status)

        val money = club.admin(HttpMethod.GET, "/people/${club.id("가람")}/money").body
        assertEquals("ACTIVE", money["memberState"].asText())
        assertEquals(listOf("다온"), money["dependents"].map { it["name"].asText() })
        val account = club.account("다온").body["account"]
        assertEquals(club.id("가람"), account["personId"].asLong())
        assertEquals(20_000, account["balance"].asInt())
    }
}
