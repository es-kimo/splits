package kr.splits.ledger.money

import com.fasterxml.jackson.databind.JsonNode
import kr.splits.ledger.club.Club
import kr.splits.ledger.common.BadRequestException
import kr.splits.ledger.common.ConflictException
import kr.splits.ledger.common.NotFoundException
import kr.splits.ledger.log.EventLogger
import kr.splits.ledger.person.Person
import kr.splits.ledger.person.PersonDto
import kr.splits.ledger.person.PersonRepository
import kr.splits.ledger.person.PersonService
import kr.splits.ledger.session.Attendance
import kr.splits.ledger.session.AttendanceRepository
import kr.splits.ledger.session.RinkSessionRepository
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeParseException

data class MembershipDto(val id: Long, val startsOn: String, val endsOn: String, val fee: Int, val closed: Boolean)

data class FeeExceptionDto(val id: Long, val amount: Int, val reason: String, val startsOn: String, val endsOn: String?)

data class PersonMoneyResponse(
    val person: PersonDto,
    val memberState: MemberState,
    val memberships: List<MembershipDto>,
    val exceptions: List<FeeExceptionDto>,
    val payer: PersonDto?,
    val dependents: List<PersonDto>,
    /** 이 사람으로 기억한 통장 적요. */
    val aliases: List<String>,
)

data class MembershipRequest(val startsOn: String? = null, val endsOn: String? = null, val fee: Int? = null)

data class PayerRequest(val payerId: Long? = null)

data class AdjustmentRequest(val amount: Int? = null, val reason: String? = null, val date: String? = null)

/** 한 사람의 돈 설정: 정회원 기간, 예외 요금, 대신 내는 사람, 조정. */
@Service
class MoneyService(
    private val people: PersonRepository,
    private val personService: PersonService,
    private val memberships: MembershipRepository,
    private val exceptions: FeeExceptionRepository,
    private val adjustments: AdjustmentRepository,
    private val rules: BankRuleRepository,
    private val attendances: AttendanceRepository,
    private val sessions: RinkSessionRepository,
    private val feeBooks: FeeBooks,
    private val ledger: LedgerService,
    private val events: EventLogger,
    private val clock: Clock,
) {
    @Transactional(readOnly = true)
    fun personMoney(club: Club, personId: Long): PersonMoneyResponse = describe(club, personService.get(club, personId))

    // ── 정회원 기간 ───────────────────────────────────────────────────────

    /** 끝나는 날을 안 주면 시작일에서 1년 뒤 하루 전, 연회비를 안 주면 클럽 연회비다. */
    @Transactional
    fun addMembership(club: Club, personId: Long, request: MembershipRequest): PersonMoneyResponse {
        val person = personService.get(club, personId)
        val startsOn = parseDate(request.startsOn, "시작일")
        val endsOn = request.endsOn?.let { parseDate(it, "끝나는 날") } ?: startsOn.plusYears(1).minusDays(1)
        val fee = validAmount(request.fee ?: club.annualFee, "연회비")
        requirePeriod(person, startsOn, endsOn, except = null)
        memberships.save(Membership(club.id, person.id, startsOn, endsOn, fee, createdAt = now()))
        events.admin(club.id, null, "MEMBERSHIP_ADD", "${PersonService.label(person)} 정회원 $startsOn ~ $endsOn (연회비 ${won(fee)})")
        return changed(club, person)
    }

    @Transactional
    fun updateMembership(club: Club, membershipId: Long, request: MembershipRequest): PersonMoneyResponse {
        val membership = membership(club, membershipId)
        val person = personService.get(club, membership.personId)
        val startsOn = request.startsOn?.let { parseDate(it, "시작일") } ?: membership.startsOn
        val endsOn = request.endsOn?.let { parseDate(it, "끝나는 날") } ?: membership.endsOn
        requirePeriod(person, startsOn, endsOn, except = membership.id)
        membership.startsOn = startsOn
        membership.endsOn = endsOn
        request.fee?.let { membership.fee = validAmount(it, "연회비") }
        events.admin(club.id, null, "MEMBERSHIP_UPDATE", "${PersonService.label(person)} 정회원 기간을 $startsOn ~ $endsOn 으로 고침")
        return changed(club, person)
    }

    /** 정회원을 끝낸다. 끝나는 날이 오늘보다 뒤면 오늘로 당긴다. */
    @Transactional
    fun closeMembership(club: Club, membershipId: Long): PersonMoneyResponse {
        val membership = membership(club, membershipId)
        val person = personService.get(club, membership.personId)
        val today = LocalDate.now(clock)
        membership.closed = true
        if (membership.endsOn.isAfter(today)) membership.endsOn = maxOf(today, membership.startsOn)
        events.admin(club.id, null, "MEMBERSHIP_CLOSE", "${PersonService.label(person)} 정회원을 끝냄")
        return changed(club, person)
    }

    @Transactional
    fun deleteMembership(club: Club, membershipId: Long): PersonMoneyResponse {
        val membership = membership(club, membershipId)
        val person = personService.get(club, membership.personId)
        memberships.delete(membership)
        events.admin(club.id, null, "MEMBERSHIP_DELETE", "${PersonService.label(person)} 정회원 기간 ${membership.startsOn} ~ ${membership.endsOn} 을 지움")
        return changed(club, person)
    }

    // ── 예외 요금 ─────────────────────────────────────────────────────────

    @Transactional
    fun addException(club: Club, personId: Long, body: JsonNode): PersonMoneyResponse {
        val person = personService.get(club, personId)
        val amount = validAmount(body.int("amount") ?: throw BadRequestException("금액을 적어 주세요."), "예외")
        val reason = validReason(body.text("reason"))
        val startsOn = body.text("startsOn")?.let { parseDate(it, "시작일") } ?: LocalDate.now(clock)
        val endsOn = body.text("endsOn")?.let { parseDate(it, "끝나는 날") }
        if (endsOn != null && endsOn.isBefore(startsOn)) throw BadRequestException("끝나는 날이 시작일보다 앞이에요.")
        exceptions.save(FeeException(club.id, person.id, amount, reason, startsOn, endsOn, createdAt = now()))
        events.admin(club.id, null, "EXCEPTION_ADD", "${PersonService.label(person)} 예외 요금 ${won(amount)} ($reason)")
        return changed(club, person)
    }

    /** 보낸 항목만 고친다. `endsOn`을 null로 보내면 끝을 없앤다. */
    @Transactional
    fun updateException(club: Club, exceptionId: Long, body: JsonNode): PersonMoneyResponse {
        val exception = exception(club, exceptionId)
        val person = personService.get(club, exception.personId)
        body.int("amount")?.let { exception.amount = validAmount(it, "예외") }
        if (body.has("reason")) exception.reason = validReason(body.text("reason"))
        body.text("startsOn")?.let { exception.startsOn = parseDate(it, "시작일") }
        if (body.has("endsOn")) exception.endsOn = body.text("endsOn")?.let { parseDate(it, "끝나는 날") }
        if (exception.endsOn?.isBefore(exception.startsOn) == true) throw BadRequestException("끝나는 날이 시작일보다 앞이에요.")
        events.admin(club.id, null, "EXCEPTION_UPDATE", "${PersonService.label(person)} 예외 요금을 고침 (${won(exception.amount)}, ${exception.reason})")
        return changed(club, person)
    }

    @Transactional
    fun deleteException(club: Club, exceptionId: Long): PersonMoneyResponse {
        val exception = exception(club, exceptionId)
        val person = personService.get(club, exception.personId)
        exceptions.delete(exception)
        events.admin(club.id, null, "EXCEPTION_DELETE", "${PersonService.label(person)} 예외 요금 ${won(exception.amount)} 을 지움")
        return changed(club, person)
    }

    // ── 대신 내는 사람 ────────────────────────────────────────────────────

    /** 한 단계만 허용한다. 대신 내는 사람에게 또 대신 내는 사람이 있으면 누구 장부인지 흐려진다. */
    @Transactional
    fun setPayer(club: Club, personId: Long, request: PayerRequest): PersonMoneyResponse {
        val person = personService.get(club, personId)
        if (request.payerId == null) {
            person.payerId = null
            events.admin(club.id, null, "PAYER_CLEAR", "${PersonService.label(person)} 대신 내는 사람을 없앰")
            return changed(club, person)
        }
        if (request.payerId == person.id) throw BadRequestException("다른 사람을 골라 주세요.")
        val payer = personService.get(club, request.payerId)
        if (payer.payerId != null || people.findByPayerId(person.id).any { it.mergedIntoId == null }) {
            throw ConflictException("대신 내는 사람은 한 단계만 정할 수 있어요.", "PAYER_CHAIN")
        }
        person.payerId = payer.id
        events.admin(club.id, null, "PAYER_SET", "${PersonService.label(person)} 요금을 ${PersonService.label(payer)} 님이 냄")
        return changed(club, person)
    }

    // ── 조정 ──────────────────────────────────────────────────────────────

    @Transactional
    fun addAdjustment(club: Club, personId: Long, request: AdjustmentRequest): LedgerStatementResponse {
        val person = personService.get(club, personId)
        val amount = request.amount ?: throw BadRequestException("금액을 적어 주세요.")
        if (amount == 0 || amount !in -MAX_ADJUSTMENT..MAX_ADJUSTMENT) throw BadRequestException("조정 금액을 다시 적어 주세요.")
        val reason = validReason(request.reason)
        val date = request.date?.let { parseDate(it, "날짜") } ?: LocalDate.now(clock)
        adjustments.save(Adjustment(club.id, person.id, amount, reason, date, createdAt = now()))
        events.admin(club.id, null, "ADJUSTMENT_ADD", "${PersonService.label(person)} 조정 ${won(amount)} ($reason)")
        return ledger.statement(club, person.id)
    }

    @Transactional
    fun deleteAdjustment(club: Club, adjustmentId: Long): LedgerStatementResponse {
        val adjustment = adjustments.findById(adjustmentId).orElse(null)?.takeIf { it.clubId == club.id }
            ?: throw NotFoundException("이미 지워진 조정이에요.", "ADJUSTMENT_NOT_FOUND")
        val person = personService.get(club, adjustment.personId)
        adjustments.delete(adjustment)
        adjustments.flush()
        events.admin(club.id, null, "ADJUSTMENT_DELETE", "${PersonService.label(person)} 조정 ${won(adjustment.amount)} 을 지움")
        return ledger.statement(club, person.id)
    }

    // ── 안쪽 ──────────────────────────────────────────────────────────────

    /** 요금이 달라졌을 수 있으니, 이 사람이 나온 회차의 현황을 새로 받게 한다. */
    private fun changed(club: Club, person: Person): PersonMoneyResponse {
        memberships.flush()
        exceptions.flush()
        val attended = attendances.findByPersonIdAndActiveKey(person.id, Attendance.ACTIVE).map { it.sessionId }.toSet()
        sessions.findAllById(attended).forEach { it.boardVersion += 1 }
        return describe(club, person)
    }

    private fun describe(club: Club, person: Person): PersonMoneyResponse {
        val book = feeBooks.of(club)
        return PersonMoneyResponse(
            person = PersonDto.of(person),
            memberState = book.memberState(person.id, LocalDate.now(clock)),
            memberships = memberships.findByPersonId(person.id).sortedByDescending { it.startsOn }
                .map { MembershipDto(it.id, it.startsOn.toString(), it.endsOn.toString(), it.fee, it.closed) },
            exceptions = exceptions.findByPersonId(person.id).sortedWith(compareByDescending<FeeException> { it.startsOn }.thenByDescending { it.id })
                .map { FeeExceptionDto(it.id, it.amount, it.reason, it.startsOn.toString(), it.endsOn?.toString()) },
            payer = person.payerId?.let { people.findById(it).orElse(null) }?.let(PersonDto::of),
            dependents = people.findByPayerId(person.id).filter { it.mergedIntoId == null }.sortedBy { it.name }.map(PersonDto::of),
            aliases = rules.findByPersonId(person.id).map { it.summaryKey }.sorted(),
        )
    }

    /** 끝내지 않은 기간끼리 겹치면 연회비가 두 번 매겨진다. */
    private fun requirePeriod(person: Person, startsOn: LocalDate, endsOn: LocalDate, except: Long?) {
        if (endsOn.isBefore(startsOn)) throw BadRequestException("끝나는 날이 시작일보다 앞이에요.")
        val overlaps = memberships.findByPersonId(person.id)
            .filter { it.id != except }
            .any { !it.startsOn.isAfter(endsOn) && !it.endsOn.isBefore(startsOn) }
        if (overlaps) throw ConflictException("이미 있는 정회원 기간과 겹쳐요.", "MEMBERSHIP_OVERLAP")
    }

    private fun membership(club: Club, id: Long): Membership =
        memberships.findById(id).orElse(null)?.takeIf { it.clubId == club.id }
            ?: throw NotFoundException("이미 지워진 기간이에요.", "MEMBERSHIP_NOT_FOUND")

    private fun exception(club: Club, id: Long): FeeException =
        exceptions.findById(id).orElse(null)?.takeIf { it.clubId == club.id }
            ?: throw NotFoundException("이미 지워진 예외예요.", "EXCEPTION_NOT_FOUND")

    private fun now(): LocalDateTime = LocalDateTime.now(clock)

    companion object {
        private const val MAX_AMOUNT = 1_000_000
        private const val MAX_ADJUSTMENT = 10_000_000
        private const val MAX_REASON = 100

        fun won(amount: Int): String = "%,d원".format(amount)

        fun parseDate(raw: String?, label: String): LocalDate = try {
            LocalDate.parse(raw.orEmpty().trim())
        } catch (e: DateTimeParseException) {
            throw BadRequestException("$label 을(를) 다시 골라 주세요.")
        }

        fun validAmount(amount: Int, label: String): Int {
            if (amount !in 0..MAX_AMOUNT) throw BadRequestException("$label 금액을 다시 적어 주세요.")
            return amount
        }

        fun validReason(raw: String?): String {
            val reason = raw.orEmpty().trim()
            if (reason.isEmpty()) throw BadRequestException("사유를 적어 주세요.")
            if (reason.length > MAX_REASON) throw BadRequestException("사유는 ${MAX_REASON}자까지 적을 수 있어요.")
            return reason
        }

        private fun JsonNode.text(field: String): String? = get(field)?.takeIf { !it.isNull }?.asText()?.trim()?.ifEmpty { null }

        private fun JsonNode.int(field: String): Int? = get(field)?.takeIf { it.isInt || it.isLong }?.asInt()
    }
}
