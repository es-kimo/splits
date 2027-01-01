package kr.splits.ledger.club

import kr.splits.ledger.admin.AdminAuthService
import kr.splits.ledger.common.BadRequestException
import kr.splits.ledger.common.ForbiddenException
import kr.splits.ledger.common.Kst
import kr.splits.ledger.log.EventLogger
import kr.splits.ledger.money.FeeBook
import kr.splits.ledger.money.LapsePolicy
import kr.splits.ledger.money.PriceRule
import kr.splits.ledger.money.PriceRuleRepository
import kr.splits.ledger.money.Prices
import kr.splits.ledger.session.RinkSessionRepository
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.security.SecureRandom
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeParseException

data class ClubResponse(
    val name: String,
    val notice: String?,
    val account: String?,
    val serverTime: String,
)

data class SettingsResponse(
    val name: String,
    val notice: String?,
    val account: String?,
    val memberPrice: Int,
    val guestPrice: Int,
    val annualFee: Int,
    val lapsePolicy: String,
    val treasurerPinSet: Boolean,
)

data class SettingsRequest(
    val name: String? = null,
    val notice: String? = null,
    val account: String? = null,
    val newPin: String? = null,
    // 아래는 총무만 바꾼다.
    val memberPrice: Int? = null,
    val guestPrice: Int? = null,
    /** 요금이 적용되기 시작하는 날. 없으면 오늘. 그 전 회차의 금액은 그대로다. */
    val priceFrom: String? = null,
    val annualFee: Int? = null,
    val lapsePolicy: String? = null,
    val newTreasurerPin: String? = null,
) {
    fun touchesMoney(): Boolean =
        memberPrice != null || guestPrice != null || annualFee != null || lapsePolicy != null || newTreasurerPin != null
}

data class CreatedClub(val clubId: Long, val accessToken: String)

@Service
class ClubService(
    private val clubs: ClubRepository,
    private val adminAuthService: AdminAuthService,
    private val priceRules: PriceRuleRepository,
    private val sessions: RinkSessionRepository,
    private val events: EventLogger,
    private val clock: Clock,
) {
    private val random = SecureRandom()

    fun describe(club: Club): ClubResponse =
        ClubResponse(club.name, club.notice, club.account, Kst.iso(LocalDateTime.now(clock)))

    fun settings(club: Club): SettingsResponse {
        val prices = pricesOn(club, LocalDate.now(clock))
        return SettingsResponse(
            club.name, club.notice, club.account,
            prices.member, prices.guest, club.annualFee, club.lapsePolicy, club.treasurerPinHash != null,
        )
    }

    /** 빈 글을 보내면 그 항목을 지운다. 보내지 않은 항목은 그대로 둔다. 돈에 관한 값은 [treasurer]만 바꾼다. */
    @Transactional
    fun updateSettings(club: Club, request: SettingsRequest, treasurer: Boolean): SettingsResponse {
        if (request.touchesMoney() && !treasurer) {
            throw ForbiddenException("총무 PIN으로 들어와야 바꿀 수 있어요.", "TREASURER_REQUIRED")
        }
        request.name?.let { club.name = validName(it) }
        request.notice?.let { club.notice = limited(it, MAX_NOTICE, "입금 안내") }
        request.account?.let { club.account = limited(it, MAX_ACCOUNT, "계좌") }
        request.newPin?.let {
            validatePin(it)
            if (adminAuthService.matches(it, club.treasurerPinHash)) throw samePin()
            club.adminPinHash = adminAuthService.hashPin(it)
        }
        request.newTreasurerPin?.let {
            validatePin(it)
            if (adminAuthService.matches(it, club.adminPinHash)) throw samePin()
            club.treasurerPinHash = adminAuthService.hashPin(it)
        }
        request.annualFee?.let { club.annualFee = validAmount(it, "연회비") }
        request.lapsePolicy?.let {
            if (it != LapsePolicy.KEEP && it != LapsePolicy.GUEST) throw BadRequestException("기간이 지난 뒤 처리를 다시 골라 주세요.")
            club.lapsePolicy = it
        }
        if (request.memberPrice != null || request.guestPrice != null) changePrices(club, request)
        clubs.save(club)
        if (request.memberPrice != null || request.guestPrice != null || request.lapsePolicy != null) sessions.touchAll(club.id)
        val pinChanged = request.newPin != null || request.newTreasurerPin != null
        events.admin(club.id, null, "SETTINGS", if (pinChanged) "설정과 PIN을 바꿨어요" else "설정을 바꿨어요")
        return settings(club)
    }

    private fun changePrices(club: Club, request: SettingsRequest) {
        val today = LocalDate.now(clock)
        val from = request.priceFrom?.let {
            try {
                LocalDate.parse(it.trim())
            } catch (e: DateTimeParseException) {
                throw BadRequestException("요금을 언제부터 적용할지 다시 골라 주세요.")
            }
        } ?: today
        val base = pricesOn(club, from)
        val member = validAmount(request.memberPrice ?: base.member, "정회원가")
        val guest = validAmount(request.guestPrice ?: base.guest, "비회원가")
        val rule = priceRules.findByClubIdAndEffectiveFrom(club.id, from)
        if (rule == null) {
            priceRules.save(PriceRule(club.id, from, member, guest, LocalDateTime.now(clock)))
        } else {
            rule.memberPrice = member
            rule.guestPrice = guest
        }
    }

    private fun pricesOn(club: Club, date: LocalDate): Prices =
        FeeBook(club.lapsePolicy, priceRules.findByClubIdOrderByEffectiveFromAsc(club.id), emptyList(), emptyList()).prices(date)

    private fun validAmount(amount: Int, label: String): Int {
        if (amount !in 0..MAX_AMOUNT) throw BadRequestException("$label 금액을 다시 적어 주세요.")
        return amount
    }

    private fun samePin() = BadRequestException("임원 PIN과 총무 PIN은 서로 달라야 해요.", "PIN_SAME")

    @Transactional
    fun create(name: String, adminPin: String): CreatedClub {
        validatePin(adminPin)
        val club = clubs.save(
            Club(
                name = validName(name),
                accessToken = newAccessToken(),
                adminPinHash = adminAuthService.hashPin(adminPin),
                createdAt = LocalDateTime.now(clock),
            ),
        )
        return CreatedClub(club.id, club.accessToken)
    }

    private fun validName(name: String): String {
        val trimmed = name.trim()
        if (trimmed.isEmpty() || trimmed.length > 60) throw BadRequestException("클럽 이름은 1~60자로 적어 주세요.")
        return trimmed
    }

    private fun limited(text: String, max: Int, label: String): String? {
        val trimmed = text.trim()
        if (trimmed.length > max) throw BadRequestException("$label 글은 ${max}자까지 적을 수 있어요.")
        return trimmed.ifEmpty { null }
    }

    /** 256비트 난수. 링크를 모르면 맞힐 수 없다. */
    private fun newAccessToken(): String {
        val bytes = ByteArray(32)
        random.nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    companion object {
        private const val MAX_NOTICE = 2000
        private const val MAX_ACCOUNT = 100
        private const val MAX_AMOUNT = 1_000_000

        fun validatePin(pin: String) {
            if (pin.length !in 4..32) throw BadRequestException("PIN은 4자 이상으로 정해 주세요.")
        }
    }
}
