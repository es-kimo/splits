package kr.splits.ledger

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import kr.splits.ledger.common.Kst
import org.junit.jupiter.api.BeforeEach
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.annotation.Primary
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders
import java.time.Clock
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.concurrent.atomic.AtomicInteger

data class ApiResult(val status: Int, val body: JsonNode) {
    val message: String get() = body.path("message").asText()
    val code: String get() = body.path("code").asText()
}

/** 테스트가 시각을 마음대로 옮길 수 있는 시계. */
class MutableClock(private var instant: Instant) : Clock() {
    override fun getZone(): ZoneId = Kst.ZONE
    override fun withZone(zone: ZoneId): Clock = this
    override fun instant(): Instant = instant

    /** 한국 시간. 예: 2027-01-03T10:00 */
    fun set(kst: String) {
        instant = LocalDateTime.parse(kst).atZone(Kst.ZONE).toInstant()
    }
}

@TestConfiguration
class TestClockConfig {
    @Bean
    @Primary
    fun testClock(): MutableClock = MutableClock(Instant.parse("2027-01-01T00:00:00Z"))
}

/** 테스트마다 새로 만드는 클럽. 이름은 모두 가상이다. */
data class TestClub(
    val token: String,
    val adminToken: String,
    val people: Map<String, Long>,
) {
    fun id(name: String): Long = people.getValue(name)
}

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestClockConfig::class)
abstract class ApiTestSupport {

    @Autowired
    protected lateinit var mockMvc: MockMvc

    @Autowired
    protected lateinit var objectMapper: ObjectMapper

    @Autowired
    protected lateinit var clock: MutableClock

    /** 기본은 1월 3일 일요일 대관(10:30) 시작 30분 전이다. */
    @BeforeEach
    fun resetClock() {
        clock.set("2027-01-03T10:00")
    }

    protected fun call(
        method: HttpMethod,
        path: String,
        clubToken: String? = null,
        personId: Long? = null,
        adminToken: String? = null,
        body: Any? = null,
        extraHeaders: Map<String, String> = emptyMap(),
    ): ApiResult {
        val request = MockMvcRequestBuilders.request(method, "/api/v1$path")
        clubToken?.let { request.header("X-Club-Token", it) }
        personId?.let { request.header("X-Person-Id", it.toString()) }
        adminToken?.let { request.header("X-Admin-Token", it) }
        extraHeaders.forEach { (name, value) -> request.header(name, value) }
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body))
        }
        val response = mockMvc.perform(request).andReturn().response
        val text = response.getContentAsString(Charsets.UTF_8)
        return ApiResult(response.status, if (text.isBlank()) objectMapper.createObjectNode() else objectMapper.readTree(text))
    }

    protected fun createClub(vararg names: String, pin: String = TEST_PIN): TestClub {
        val created = call(
            HttpMethod.POST, "/bootstrap/clubs",
            body = mapOf("name" to "테스트 클럽 ${sequence.incrementAndGet()}", "adminPin" to pin),
            extraHeaders = mapOf("X-Bootstrap-Secret" to "test-bootstrap"),
        )
        check(created.status == 201) { "클럽 생성 실패: ${created.body}" }
        val token = created.body["accessToken"].asText()

        val login = call(HttpMethod.POST, "/admin/login", clubToken = token, body = mapOf("pin" to pin))
        check(login.status == 200) { "임원 로그인 실패: ${login.body}" }
        val adminToken = login.body["token"].asText()

        val people = names.associateWith { name ->
            val added = call(HttpMethod.POST, "/admin/people", token, adminToken = adminToken, body = mapOf("name" to name))
            check(added.status == 201) { "사람 추가 실패: ${added.body}" }
            added.body["id"].asLong()
        }
        return TestClub(token, adminToken, people)
    }

    protected fun TestClub.admin(method: HttpMethod, path: String, body: Any? = null): ApiResult =
        call(method, "/admin$path", token, adminToken = adminToken, body = body)

    /** 회차를 만들고 번호를 돌려준다. */
    protected fun TestClub.session(date: String = "2027-01-03", startTime: String = "10:30", place: String? = null): Long {
        val created = admin(HttpMethod.POST, "/sessions", mapOf("date" to date, "startTime" to startTime, "place" to place))
        check(created.status == 201) { "회차 생성 실패: ${created.body}" }
        return created.body["id"].asLong()
    }

    protected fun TestClub.checkIn(name: String, sessionId: Long, companions: Int? = null): ApiResult =
        call(
            HttpMethod.POST, "/sessions/$sessionId/checkin", token, personId = id(name),
            body = mapOf("companions" to companions),
        )

    protected fun TestClub.today(name: String? = null): ApiResult =
        call(HttpMethod.GET, "/today", token, personId = name?.let(::id))

    protected fun TestClub.board(sessionId: Long, since: Long? = null): ApiResult =
        admin(HttpMethod.GET, "/sessions/$sessionId/board${since?.let { "?since=$it" } ?: ""}")

    protected fun JsonNode.names(): List<String> = this["attendances"].map { it["name"].asText() }

    companion object {
        const val TEST_PIN = "2468"
        private val sequence = AtomicInteger()
    }
}
