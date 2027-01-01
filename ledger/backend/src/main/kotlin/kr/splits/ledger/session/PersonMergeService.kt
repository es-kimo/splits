package kr.splits.ledger.session

import kr.splits.ledger.club.Club
import kr.splits.ledger.common.BadRequestException
import kr.splits.ledger.log.EventLogger
import kr.splits.ledger.money.AdjustmentRepository
import kr.splits.ledger.money.BankRuleRepository
import kr.splits.ledger.money.BankTxRepository
import kr.splits.ledger.money.FeeExceptionRepository
import kr.splits.ledger.money.MembershipRepository
import kr.splits.ledger.person.Person
import kr.splits.ledger.person.PersonRepository
import kr.splits.ledger.person.PersonDto
import kr.splits.ledger.person.PersonService
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.LocalDateTime

/**
 * 같은 사람이 두 번 등록됐을 때 하나로 합친다.
 * 처음 온 사람이 오타로 새 이름을 만들어도, 합치면 출석이 남는 쪽으로 따라간다.
 */
@Service
class PersonMergeService(
    private val personService: PersonService,
    private val attendances: AttendanceRepository,
    private val sessions: RinkSessionRepository,
    private val people: PersonRepository,
    private val memberships: MembershipRepository,
    private val exceptions: FeeExceptionRepository,
    private val adjustments: AdjustmentRepository,
    private val bankTxs: BankTxRepository,
    private val bankRules: BankRuleRepository,
    private val events: EventLogger,
    private val clock: Clock,
) {
    @Transactional
    fun merge(club: Club, fromId: Long, intoId: Long): PersonDto {
        if (fromId == intoId) throw BadRequestException("다른 사람을 골라 주세요.")
        val from = personService.get(club, fromId)
        val into = personService.get(club, intoId)
        val now = LocalDateTime.now(clock)

        val kept = attendances.findByPersonIdAndActiveKey(into.id, Attendance.ACTIVE).associateBy { it.sessionId }
        val touched = mutableSetOf<Long>()
        for (attendance in attendances.findByPersonId(from.id)) {
            val duplicate = kept[attendance.sessionId]?.takeIf { attendance.activeKey == Attendance.ACTIVE }
            if (duplicate != null) {
                // 두 이름으로 같은 회차에 들어가 있으면 한 줄만 남긴다. 동반 인원은 큰 쪽을 따른다.
                duplicate.companions = maxOf(duplicate.companions, attendance.companions)
                attendance.cancel(now)
            }
            attendance.personId = into.id
            touched.add(attendance.sessionId)
        }
        sessions.findAllById(touched).forEach { it.boardVersion += 1 }

        moveMoney(from, into)
        from.mergedIntoId = into.id
        from.active = false
        into.active = true
        events.admin(club.id, null, "PERSON_MERGE", "${PersonService.label(from)} → ${PersonService.label(into)} 합침")
        return PersonDto.of(into)
    }

    /** 정회원 기간, 예외, 조정, 입금, 기억한 적요, 대신 내는 관계도 남는 쪽으로 옮긴다. */
    private fun moveMoney(from: Person, into: Person) {
        memberships.findByPersonId(from.id).forEach { it.personId = into.id }
        exceptions.findByPersonId(from.id).forEach { it.personId = into.id }
        adjustments.findByPersonId(from.id).forEach { it.personId = into.id }
        bankTxs.findByPersonId(from.id).forEach { it.personId = into.id }
        bankRules.findByPersonId(from.id).forEach { it.personId = into.id }
        // 대신 내는 관계는 한 단계만 둔다.
        val dependents = people.findByPayerId(from.id).filter { it.id != into.id }
        dependents.forEach { it.payerId = into.payerId ?: into.id }
        if (into.payerId == from.id) into.payerId = null
        if (into.payerId == null && from.payerId != null && from.payerId != into.id &&
            dependents.isEmpty() && people.findByPayerId(into.id).isEmpty()
        ) {
            into.payerId = from.payerId
        }
        from.payerId = null
    }
}
