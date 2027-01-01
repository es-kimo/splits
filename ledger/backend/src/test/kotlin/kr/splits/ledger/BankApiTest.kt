package kr.splits.ledger

import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.springframework.http.HttpMethod
import org.springframework.mock.web.MockMultipartFile
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** 통장 파일 올리기, 이름으로 맞추기, 손 확인과 짝짓기, 월 정산. 기준 시각은 2027-01-03(일) 10:00이다. */
class BankApiTest : ApiTestSupport() {

    private data class Row(val at: String, val summary: String, val amount: Int, val balance: Long?)

    /**
     * 토스뱅크 거래내역 엑셀과 같은 모양의 파일을 만든다.
     * 위쪽 여덟 줄은 안내, 아홉째 줄이 머리줄, 그 아래가 최신순 거래다. 글은 공유 문자열로, 금액은 숫자로 들어간다.
     */
    private fun tossXlsx(vararg rows: Row): ByteArray {
        val strings = mutableListOf<String>()
        fun s(ref: String, text: String) = """<c r="$ref" t="s"><v>${strings.size.also { strings.add(text) }}</v></c>"""
        fun n(ref: String, value: Number?) = if (value == null) """<c r="$ref"/>""" else """<c r="$ref"><v>$value</v></c>"""
        val sheet = StringBuilder()
        sheet.append("""<row r="1">${s("B1", "토스뱅크 거래내역")}</row>""")
        sheet.append("""<row r="2">${s("B2", "성명")}${s("C2", "테스트")}</row>""")
        sheet.append("""<row r="4">${s("B4", "조회기간")}${s("C4", "2026.12.01 - 2027.01.03")}</row>""")
        val headers = listOf("거래 일시", "적요", "거래 유형", "거래 기관", "계좌번호", "거래 금액", "거래 후 잔액", "메모")
        sheet.append("""<row r="9">${headers.mapIndexed { i, h -> s("${'B' + i}9", h) }.joinToString("")}</row>""")
        rows.sortedByDescending { it.at }.forEachIndexed { index, row ->
            val r = 10 + index
            sheet.append("""<row r="$r">""")
            sheet.append(s("B$r", row.at)).append(s("C$r", row.summary))
            sheet.append(s("D$r", if (row.amount < 0) "출금" else "입금")).append(s("E$r", "가상은행"))
            sheet.append(n("G$r", row.amount)).append(n("H$r", row.balance))
            sheet.append("</row>")
        }
        val ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { zip ->
            fun put(name: String, text: String) {
                zip.putNextEntry(ZipEntry(name))
                zip.write(text.toByteArray())
                zip.closeEntry()
            }
            put("xl/worksheets/sheet1.xml", """<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="$ns"><sheetData>$sheet</sheetData></worksheet>""")
            put(
                "xl/sharedStrings.xml",
                """<?xml version="1.0" encoding="UTF-8"?><sst xmlns="$ns">${strings.joinToString("") { "<si><t>$it</t></si>" }}</sst>""",
            )
        }
        return out.toByteArray()
    }

    private fun TestClub.upload(bytes: ByteArray, token: String = adminToken): ApiResult {
        val request = MockMvcRequestBuilders.multipart("/api/v1/admin/bank/import")
            .file(MockMultipartFile("file", "토스뱅크_거래내역.xlsx", "application/octet-stream", bytes))
            .header("X-Club-Token", this.token)
            .header("X-Admin-Token", token)
        val response = mockMvc.perform(request).andReturn().response
        return ApiResult(response.status, objectMapper.readTree(response.getContentAsString(Charsets.UTF_8)))
    }

    private fun TestClub.pending(): JsonNode = admin(HttpMethod.GET, "/bank/tx?status=pending").body

    private fun TestClub.balance(name: String): Int =
        admin(HttpMethod.GET, "/ledger/accounts/${id(name)}").body["account"]["balance"].asInt()

    @Test
    fun `통장 파일을 올리면 이름으로 사람을 찾고 못 찾은 것만 남긴다`() {
        val club = createClub("김가람", "이나래", "박다온", "마루")
        club.admin(HttpMethod.POST, "/people", mapOf("name" to "박다온", "note" to "학생"))
        val file = tossXlsx(
            Row("2026.12.27 09:10:00", "김가람", 10_000, 110_000),
            Row("2026.12.27 09:12:30", "이나래 대관료", 15_000, 125_000),
            Row("2026.12.27 09:20:00", "박다온", 15_000, 140_000),
            Row("2026.12.27 09:30:00", "나래맘", 15_000, 155_000),
            Row("2026.12.28 11:00:00", "가상빙상장", -100_000, 55_000),
            Row("2026.12.29 08:00:00", "김가람 연회비", 30_000, 85_000),
            // 두 글자 이름은 똑같을 때만 스스로 붙인다.
            Row("2026.12.29 08:10:00", "마루", 15_000, 100_000),
            Row("2026.12.29 08:20:00", "한마루", 15_000, 115_000),
            // 이름에 대관료나 연회비가 아닌 말이 붙으면 묻는다.
            Row("2026.12.30 19:00:00", "회식비 이나래", 20_000, 135_000),
        )

        val result = club.upload(file)
        assertEquals(200, result.status)
        assertEquals(9, result.body["rows"].asInt())
        assertEquals(9, result.body["added"].asInt())
        assertEquals(4, result.body["matched"].asInt())
        assertEquals(5, result.body["pending"].asInt())
        assertEquals("2026-12-27", result.body["from"].asText())
        assertEquals("2026-12-30", result.body["to"].asText())
        assertEquals(0, result.body["chainBreaks"].asInt())

        assertEquals(40_000, club.balance("김가람"))
        assertEquals(15_000, club.balance("이나래"))

        val all = club.admin(HttpMethod.GET, "/bank/tx?month=2026-12").body
        assertEquals(9, all.size())
        assertEquals("김가람 연회비", all[3]["summary"].asText())
        assertEquals("ANNUAL_FEE", all[3]["category"].asText())
        assertTrue(all[3]["auto"].asBoolean())
        assertEquals("2026-12-29T08:00:00+09:00", all[3]["at"].asText())
        assertEquals(15_000, club.balance("마루"))
        assertEquals(0, club.admin(HttpMethod.GET, "/bank/tx?month=2027-01").body.size())

        val pending = club.pending().associateBy { it["summary"].asText() }
        assertEquals(setOf("박다온", "나래맘", "가상빙상장", "한마루", "회식비 이나래"), pending.keys)
        assertEquals(listOf("이나래"), pending.getValue("회식비 이나래")["candidates"].map { it["name"].asText() })
        assertEquals(listOf("마루"), pending.getValue("한마루")["candidates"].map { it["name"].asText() })
        // 같은 이름이 둘이면 누구 것인지 묻는다.
        assertEquals(2, pending.getValue("박다온")["candidates"].size())
        assertEquals(0, pending.getValue("나래맘")["candidates"].size())

        // 같은 파일을 다시 올려도 늘지 않는다.
        val again = club.upload(file)
        assertEquals(0, again.body["added"].asInt())
        assertEquals(9, again.body["duplicates"].asInt())
        assertEquals(40_000, club.balance("김가람"))
    }

    @Test
    fun `봐야 할 거래를 정리하면서 기억시키면 다음 파일에서는 스스로 맞춘다`() {
        val club = createClub("이나래")
        club.upload(
            tossXlsx(
                Row("2026.12.20 09:30:00", "나래맘", 15_000, 215_000),
                Row("2026.12.21 11:00:00", "가상빙상장", -100_000, 115_000),
                Row("2026.12.27 09:30:00", "나래맘", 15_000, 130_000),
                Row("2026.12.28 11:00:00", "가상빙상장", -100_000, 30_000),
            ),
        )
        assertEquals(4, club.pending().size())
        // 최신순이라 같은 적요 가운데 12월 27~28일 것이 잡힌다.
        val pending = club.pending().reversed().associateBy { it["summary"].asText() }
        val deposit = pending.getValue("나래맘")["id"].asLong()
        val cost = pending.getValue("가상빙상장")["id"].asLong()

        assertEquals(400, club.admin(HttpMethod.PATCH, "/bank/tx/$deposit", mapOf("category" to "RINK_FEE")).status)
        val resolved = club.admin(
            HttpMethod.PATCH, "/bank/tx/$deposit",
            mapOf("personId" to club.id("이나래"), "category" to "RINK_FEE", "remember" to true),
        ).body
        assertEquals("DONE", resolved["status"].asText())
        assertEquals("이나래", resolved["personName"].asText())
        assertEquals(false, resolved["auto"].asBoolean())
        // 기억시키면 기다리던 같은 적요의 거래도 같이 정리된다.
        assertEquals(2, club.pending().size())
        assertEquals(30_000, club.balance("이나래"))
        club.admin(HttpMethod.PATCH, "/bank/tx/$cost", mapOf("category" to "RINK_COST", "remember" to true))
        assertEquals(0, club.pending().size())
        assertEquals(listOf("나래맘"), club.admin(HttpMethod.GET, "/people/${club.id("이나래")}/money").body["aliases"].map { it.asText() })

        val next = club.upload(
            tossXlsx(
                Row("2027.01.02 20:00:00", "나래맘", 15_000, 45_000),
                Row("2027.01.02 21:00:00", "가상빙상장", -20_000, 25_000),
            ),
        )
        assertEquals(2, next.body["matched"].asInt())
        assertEquals(0, next.body["pending"].asInt())
        assertEquals(45_000, club.balance("이나래"))

        // 잘못 붙인 것은 다시 고칠 수 있다. 사람을 떼면 장부에서도 빠진다.
        club.admin(HttpMethod.PATCH, "/bank/tx/$deposit", mapOf("personId" to null, "category" to "OTHER"))
        assertEquals(30_000, club.balance("이나래"))
        assertEquals("TX_FROM_FILE", club.admin(HttpMethod.DELETE, "/bank/tx/$deposit").body["code"].asText())
    }

    @Test
    fun `손으로 찍어 둔 입금 확인은 파일에서 같은 돈이 들어오면 그걸로 대신한다`() {
        val club = createClub("김가람", "이나래")
        val manual = club.admin(HttpMethod.POST, "/bank/manual", mapOf("personId" to club.id("김가람"), "amount" to 10_000, "date" to "2026-12-27"))
        assertEquals(201, manual.status)
        assertEquals("MANUAL", manual.body["source"].asText())
        club.admin(HttpMethod.POST, "/bank/manual", mapOf("personId" to club.id("이나래"), "amount" to 15_000, "date" to "2026-12-20"))
        assertEquals(400, club.admin(HttpMethod.POST, "/bank/manual", mapOf("personId" to club.id("김가람"), "amount" to 10_000, "date" to "2027-01-04")).status)

        val result = club.upload(
            tossXlsx(
                Row("2026.12.28 07:00:00", "김가람", 10_000, 60_000),
                // 사흘 넘게 떨어진 것은 다른 돈으로 본다.
                Row("2026.12.29 07:00:00", "이나래", 15_000, 75_000),
            ),
        )
        assertEquals(1, result.body["replacedManual"].asInt())
        assertEquals(10_000, club.balance("김가람"))
        assertEquals(30_000, club.balance("이나래"))

        val left = club.admin(HttpMethod.GET, "/bank/tx").body.filter { it["source"].asText() == "MANUAL" }
        assertEquals(1, left.size)
        assertEquals(204, club.admin(HttpMethod.DELETE, "/bank/tx/${left[0]["id"].asLong()}").status)
        assertEquals(15_000, club.balance("이나래"))
    }

    @Test
    fun `월 정산은 들어온 돈과 나간 돈을 나눠 보여주고 잔액이 안 이어지는 곳을 알려준다`() {
        val club = createClub("김가람", "이나래")
        club.admin(HttpMethod.POST, "/people/${club.id("김가람")}/memberships", mapOf("startsOn" to "2026-12-01"))
        val session = club.session(date = "2026-12-27")
        club.admin(HttpMethod.POST, "/sessions/$session/attendances", mapOf("personId" to club.id("김가람")))
        club.admin(HttpMethod.POST, "/sessions/$session/attendances", mapOf("personId" to club.id("이나래"), "companions" to 1))

        club.upload(
            tossXlsx(
                Row("2026.12.01 10:00:00", "김가람 연회비", 30_000, 130_000),
                Row("2026.12.27 09:10:00", "김가람", 10_000, 140_000),
                Row("2026.12.27 09:12:00", "이나래", 30_000, 170_000),
                Row("2026.12.27 09:12:00", "결산이자", 12, 170_012),
                Row("2026.12.28 11:00:00", "가상빙상장", -100_000, 70_012),
                // 1월 2일 거래 하나를 일부러 뺐다: 잔액이 20,000원 비는 자리다.
                Row("2027.01.03 09:00:00", "김가람", 10_000, 100_012),
            ),
        )
        val pending = club.pending().associateBy { it["summary"].asText() }
        club.admin(HttpMethod.PATCH, "/bank/tx/${pending.getValue("가상빙상장")["id"].asLong()}", mapOf("category" to "RINK_COST"))

        val december = club.admin(HttpMethod.GET, "/bank/summary?month=2026-12").body
        assertEquals("2026-12", december["month"].asText())
        assertEquals(listOf("2027-01", "2026-12"), december["months"].map { it.asText() })
        assertEquals(100_000, december["opening"].asLong())
        assertEquals(70_012, december["closing"].asLong())
        assertEquals(40_000, december["income"]["rinkFee"].asInt())
        assertEquals(30_000, december["income"]["annualFee"].asInt())
        assertEquals(12, december["income"]["other"].asInt())
        assertEquals(100_000, december["expense"]["rinkCost"].asInt())
        assertEquals(-29_988, december["net"].asInt())
        assertEquals(40_000, december["charged"].asInt())
        assertEquals(1, december["sessionCount"].asInt())
        assertEquals(3, december["attendanceCount"].asInt())
        assertEquals(1, december["pendingCount"].asInt())
        assertEquals(1, december["chainBreaks"].size())
        assertEquals(20_000, december["chainBreaks"][0]["diff"].asLong())
        assertEquals("2026-12-28T11:00:00+09:00", december["chainBreaks"][0]["after"].asText())

        val january = club.admin(HttpMethod.GET, "/bank/summary").body
        assertEquals("2027-01", january["month"].asText())
        assertEquals(10_000, january["income"]["rinkFee"].asInt())
        assertEquals(90_012, january["opening"].asLong())
    }

    @Test
    fun `토스 거래내역이 아닌 파일은 받지 않는다`() {
        val club = createClub()
        assertEquals("BANK_FILE_INVALID", club.upload("엑셀이 아님".toByteArray()).body["code"].asText())
        val empty = tossXlsx()
        assertEquals("BANK_FILE_INVALID", club.upload(empty).body["code"].asText())
        assertEquals(401, club.upload(empty, token = "없는 토큰").status)
    }
}
