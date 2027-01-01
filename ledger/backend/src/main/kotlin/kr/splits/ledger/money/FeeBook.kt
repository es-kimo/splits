package kr.splits.ledger.money

import kr.splits.ledger.club.Club
import kr.splits.ledger.club.ClubRepository
import kr.splits.ledger.session.Attendance
import org.springframework.stereotype.Component
import java.time.LocalDate

enum class RateKind { MEMBER, GUEST, EXCEPTION, OVERRIDE }

enum class MemberState { NONE, ACTIVE, EXPIRED }

data class Prices(val member: Int, val guest: Int)

data class Rate(val amount: Int, val kind: RateKind, val reason: String? = null)

/**
 * 한 클럽의 요금 규칙을 한 번 읽어 둔 것. 출석 하나의 금액을 그때그때 계산한다.
 *
 * 금액을 출석에 저장하지 않는 이유: 요금, 정회원 기간, 예외는 모두 날짜가 붙은 자료라서
 * 언제 계산해도 같은 답이 나온다. 저장해 두면 나중에 기간을 고쳤을 때 어긋난다.
 */
class FeeBook(
    private val lapsePolicy: String,
    rules: List<PriceRule>,
    memberships: List<Membership>,
    exceptions: List<FeeException>,
) {
    private val rules = rules.sortedBy { it.effectiveFrom }
    private val memberships = memberships.groupBy { it.personId }
    private val exceptions = exceptions.groupBy { it.personId }

    fun prices(date: LocalDate): Prices {
        val rule = rules.lastOrNull { !it.effectiveFrom.isAfter(date) } ?: return DEFAULT_PRICES
        return Prices(rule.memberPrice, rule.guestPrice)
    }

    /** 그날 정회원가를 받는지. 기간 안이거나, 기간이 지났어도 클럽이 유지하기로 했고 끝내지 않았으면 참. */
    fun memberOn(personId: Long, date: LocalDate): Boolean {
        val started = memberships[personId].orEmpty().filter { !it.startsOn.isAfter(date) }
        if (started.any { !it.endsOn.isBefore(date) }) return true
        if (lapsePolicy != LapsePolicy.KEEP) return false
        val latest = started.maxByOrNull { it.endsOn } ?: return false
        return !latest.closed
    }

    fun memberState(personId: Long, date: LocalDate): MemberState {
        val started = memberships[personId].orEmpty().filter { !it.startsOn.isAfter(date) }
        if (started.any { !it.endsOn.isBefore(date) }) return MemberState.ACTIVE
        val latest = started.maxByOrNull { it.endsOn } ?: return MemberState.NONE
        return if (latest.closed) MemberState.NONE else MemberState.EXPIRED
    }

    /** 가장 늦게 끝나는 기간의 끝나는 날. 끝낸 기간만 있으면 null. */
    fun memberUntil(personId: Long): LocalDate? =
        memberships[personId].orEmpty().filter { !it.closed }.maxOfOrNull { it.endsOn }

    fun exceptionOn(personId: Long, date: LocalDate): FeeException? =
        exceptions[personId].orEmpty().filter { it.covers(date) }.maxWithOrNull(compareBy({ it.startsOn }, { it.id }))

    /** 한 사람 몫. */
    fun rate(personId: Long, date: LocalDate): Rate {
        exceptionOn(personId, date)?.let { return Rate(it.amount, RateKind.EXCEPTION, it.reason) }
        val prices = prices(date)
        return if (memberOn(personId, date)) Rate(prices.member, RateKind.MEMBER) else Rate(prices.guest, RateKind.GUEST)
    }

    /** 출석 하나에 매겨지는 금액. 이름 없는 동반 인원은 한 명당 비회원가다. */
    fun charge(attendance: Attendance, date: LocalDate): Rate {
        attendance.overrideAmount?.let { return Rate(it, RateKind.OVERRIDE, attendance.overrideReason) }
        val rate = rate(attendance.personId, date)
        return rate.copy(amount = rate.amount + attendance.companions * prices(date).guest)
    }

    companion object {
        val DEFAULT_PRICES = Prices(member = 10_000, guest = 15_000)
    }
}

object LapsePolicy {
    const val KEEP = "KEEP"
    const val GUEST = "GUEST"
}

@Component
class FeeBooks(
    private val rules: PriceRuleRepository,
    private val memberships: MembershipRepository,
    private val exceptions: FeeExceptionRepository,
    private val clubs: ClubRepository,
) {
    fun of(club: Club): FeeBook = FeeBook(
        club.lapsePolicy,
        rules.findByClubIdOrderByEffectiveFromAsc(club.id),
        memberships.findByClubId(club.id),
        exceptions.findByClubId(club.id),
    )

    fun of(clubId: Long): FeeBook = of(clubs.findById(clubId).orElseThrow())
}
