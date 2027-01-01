package kr.splits.ledger.club

import kr.splits.ledger.admin.AdminAuthService
import kr.splits.ledger.common.BadRequestException
import kr.splits.ledger.common.Kst
import kr.splits.ledger.log.EventLogger
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.security.SecureRandom
import java.time.Clock
import java.time.LocalDateTime

data class ClubResponse(
    val name: String,
    val notice: String?,
    val account: String?,
    val serverTime: String,
)

data class SettingsResponse(val name: String, val notice: String?, val account: String?)

data class SettingsRequest(
    val name: String? = null,
    val notice: String? = null,
    val account: String? = null,
    val newPin: String? = null,
)

data class CreatedClub(val clubId: Long, val accessToken: String)

@Service
class ClubService(
    private val clubs: ClubRepository,
    private val adminAuthService: AdminAuthService,
    private val events: EventLogger,
    private val clock: Clock,
) {
    private val random = SecureRandom()

    fun describe(club: Club): ClubResponse =
        ClubResponse(club.name, club.notice, club.account, Kst.iso(LocalDateTime.now(clock)))

    fun settings(club: Club): SettingsResponse = SettingsResponse(club.name, club.notice, club.account)

    /** 빈 글을 보내면 그 항목을 지운다. 보내지 않은 항목은 그대로 둔다. */
    @Transactional
    fun updateSettings(club: Club, request: SettingsRequest): SettingsResponse {
        request.name?.let { club.name = validName(it) }
        request.notice?.let { club.notice = limited(it, MAX_NOTICE, "입금 안내") }
        request.account?.let { club.account = limited(it, MAX_ACCOUNT, "계좌") }
        request.newPin?.let {
            validatePin(it)
            club.adminPinHash = adminAuthService.hashPin(it)
        }
        clubs.save(club)
        events.admin(club.id, null, "SETTINGS", if (request.newPin != null) "설정과 PIN을 바꿨어요" else "설정을 바꿨어요")
        return settings(club)
    }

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

        fun validatePin(pin: String) {
            if (pin.length !in 4..32) throw BadRequestException("PIN은 4자 이상으로 정해 주세요.")
        }
    }
}
