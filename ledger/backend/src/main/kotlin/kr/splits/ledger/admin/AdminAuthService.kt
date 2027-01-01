package kr.splits.ledger.admin

import kr.splits.ledger.club.Club
import kr.splits.ledger.common.TooManyRequestsException
import kr.splits.ledger.common.UnauthorizedException
import org.springframework.beans.factory.annotation.Value
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.stereotype.Service
import java.security.MessageDigest
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** 임원은 출석과 명단을, 총무는 돈까지 다룬다. */
enum class AdminRole { OFFICER, TREASURER }

data class AdminToken(val token: String, val expiresAt: Instant, val role: AdminRole)

/**
 * 임원 PIN 확인과 임원 토큰 발급.
 *
 * 토큰은 서버에 저장하지 않는다. `만료시각.역할.서명` 형태이고, 서명에 두 PIN의 해시를 섞어서
 * 어느 PIN이든 바꾸면 이전 토큰이 모두 무효가 된다.
 *
 * 총무 PIN을 정하지 않은 클럽에서는 임원 PIN이 총무 역할까지 받는다.
 */
@Service
class AdminAuthService(
    @Value("\${ledger.admin-token-secret}") private val secret: String,
    private val clock: Clock,
) {
    private val encoder = BCryptPasswordEncoder()
    private val failures = ConcurrentHashMap<Long, MutableList<Instant>>()

    init {
        require(secret.isNotBlank()) { "ledger.admin-token-secret 값이 비어 있습니다." }
    }

    fun hashPin(pin: String): String = encoder.encode(pin)

    fun login(club: Club, pin: String): AdminToken {
        val now = clock.instant()
        if (recentFailures(club.id, now) >= MAX_FAILURES) {
            throw TooManyRequestsException("PIN을 여러 번 틀렸어요. 10분 뒤에 다시 시도해 주세요.", "ADMIN_LOCKED")
        }
        val role = when {
            club.treasurerPinHash?.let { encoder.matches(pin, it) } == true -> AdminRole.TREASURER
            encoder.matches(pin, club.adminPinHash) ->
                if (club.treasurerPinHash == null) AdminRole.TREASURER else AdminRole.OFFICER
            else -> null
        }
        if (role == null) {
            failures.computeIfAbsent(club.id) { mutableListOf() }.let { synchronized(it) { it.add(now) } }
            throw UnauthorizedException("PIN이 맞지 않아요.", "ADMIN_PIN_INVALID")
        }
        failures.remove(club.id)
        val expiresAt = now.plus(TOKEN_TTL)
        return AdminToken("${expiresAt.epochSecond}.${role.name}.${sign(club, expiresAt.epochSecond, role)}", expiresAt, role)
    }

    /** 토큰이 살아 있으면 그 역할, 아니면 null. */
    fun roleOf(club: Club, token: String?): AdminRole? {
        val parts = token?.split('.') ?: return null
        if (parts.size != 3) return null
        val expiresAt = parts[0].toLongOrNull() ?: return null
        if (expiresAt <= clock.instant().epochSecond) return null
        val role = AdminRole.entries.firstOrNull { it.name == parts[1] } ?: return null
        val valid = MessageDigest.isEqual(sign(club, expiresAt, role).toByteArray(), parts[2].toByteArray())
        return role.takeIf { valid }
    }

    fun isValid(club: Club, token: String?): Boolean = roleOf(club, token) != null

    /** 새 PIN이 이미 쓰는 PIN과 같은지. 두 PIN이 같으면 역할을 가를 수 없다. */
    fun matches(pin: String, hash: String?): Boolean = hash != null && encoder.matches(pin, hash)

    private fun recentFailures(clubId: Long, now: Instant): Int {
        val list = failures[clubId] ?: return 0
        synchronized(list) {
            list.removeIf { it.isBefore(now.minus(LOCK_WINDOW)) }
            return list.size
        }
    }

    private fun sign(club: Club, expiresAtEpochSecond: Long, role: AdminRole): String {
        val mac = Mac.getInstance(ALGORITHM)
        mac.init(SecretKeySpec(secret.toByteArray(), ALGORITHM))
        val text = "${club.id}.$expiresAtEpochSecond.${role.name}.${club.adminPinHash}.${club.treasurerPinHash.orEmpty()}"
        return Base64.getUrlEncoder().withoutPadding().encodeToString(mac.doFinal(text.toByteArray()))
    }

    companion object {
        private const val ALGORITHM = "HmacSHA256"
        private const val MAX_FAILURES = 5
        private val LOCK_WINDOW: Duration = Duration.ofMinutes(10)
        private val TOKEN_TTL: Duration = Duration.ofDays(30)
    }
}
