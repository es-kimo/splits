package kr.splits.ledger.money

import kr.splits.ledger.club.Club
import kr.splits.ledger.common.Kst
import kr.splits.ledger.common.NotFoundException
import kr.splits.ledger.person.Person
import kr.splits.ledger.person.PersonDto
import kr.splits.ledger.person.PersonRepository
import kr.splits.ledger.session.Attendance
import kr.splits.ledger.session.AttendanceRepository
import kr.splits.ledger.session.RinkSessionRepository
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.LocalDate

data class LedgerAccountDto(
    val personId: Long,
    val name: String,
    val note: String?,
    val memberState: MemberState,
    val memberUntil: String?,
    val dependents: List<PersonDto>,
    val charged: Int,
    val paid: Int,
    val adjusted: Int,
    /** paid + adjusted - charged. 음수면 덜 낸 것. */
    val balance: Int,
    /** 오늘 전 날짜의 요금 중 아직 안 낸 금액. */
    val due: Int,
    val oldestUnpaidOn: String?,
    val lastPaidOn: String?,
)

data class LedgerEntryDto(
    val kind: String,
    val refId: Long,
    val date: String,
    val label: String,
    val detail: String?,
    val personName: String,
    val amount: Int,
    val balanceAfter: Int,
    /** 지울 수 있는 줄: 손으로 찍은 입금 확인과 조정. 파일에서 온 입금은 지우지 못한다. */
    val removable: Boolean,
)

data class UnpaidDto(val date: String, val label: String, val personName: String, val amount: Int)

data class LedgerStatementResponse(val account: LedgerAccountDto, val entries: List<LedgerEntryDto>, val unpaid: List<UnpaidDto>)

data class LedgerAccountsResponse(val accounts: List<LedgerAccountDto>, val dueTotal: Int, val duePeople: Int, val creditTotal: Int)

/**
 * 사람별 장부. 잔액 = 입금 + 조정 - (대관료 + 연회비).
 *
 * 입금은 회차가 아니라 사람에게 붙는다. 그래서 미리 낸 돈은 다음 회차에서 저절로 빠지고,
 * 여러 회차를 한 번에 낸 돈도 따로 나눌 필요가 없다. 대신 내는 사람이 있으면 그 사람 계정으로 모은다.
 */
@Service
class LedgerService(
    private val people: PersonRepository,
    private val sessions: RinkSessionRepository,
    private val attendances: AttendanceRepository,
    private val memberships: MembershipRepository,
    private val adjustments: AdjustmentRepository,
    private val bankTxs: BankTxRepository,
    private val feeBooks: FeeBooks,
    private val clock: Clock,
) {
    @Transactional(readOnly = true)
    fun accounts(club: Club, filter: String?): LedgerAccountsResponse {
        val all = build(club).values.map { it.account }
        val due = all.filter { it.due > 0 }
        val shown = when (filter) {
            "all" -> all.sortedWith(compareBy({ it.name }, { it.personId }))
            "credit" -> all.filter { it.balance > 0 }.sortedByDescending { it.balance }
            else -> due.sortedWith(compareByDescending<LedgerAccountDto> { it.due }.thenBy { it.oldestUnpaidOn })
        }
        return LedgerAccountsResponse(shown, due.sumOf { it.due }, due.size, all.filter { it.balance > 0 }.sumOf { it.balance })
    }

    /** 대신 내는 사람이 있으면 그 사람 계정을 준다. */
    @Transactional(readOnly = true)
    fun statement(club: Club, personId: Long): LedgerStatementResponse {
        val person = people.findById(personId).orElse(null)?.takeIf { it.clubId == club.id && it.mergedIntoId == null }
            ?: throw NotFoundException("사람을 찾을 수 없어요.", "PERSON_NOT_FOUND")
        val holderId = person.payerId ?: person.id
        return build(club, only = holderId)[holderId]?.let { LedgerStatementResponse(it.account, it.entries, it.unpaid) }
            ?: throw NotFoundException("사람을 찾을 수 없어요.", "PERSON_NOT_FOUND")
    }

    private class Built(val account: LedgerAccountDto, val entries: List<LedgerEntryDto>, val unpaid: List<UnpaidDto>)

    private class Line(
        val kind: String,
        val refId: Long,
        val date: LocalDate,
        val label: String,
        val detail: String?,
        val personName: String,
        /** 요금은 음수, 입금은 양수. */
        val amount: Int,
        val removable: Boolean = false,
    )

    /**
     * 계정 번호 → 장부. [only]를 주면 그 계정 하나만 만든다(기록이 없어도 빈 장부를 준다).
     * 클럽 하나의 한 해 자료가 몇 천 줄이라 전부 읽어서 메모리에서 셈한다.
     */
    private fun build(club: Club, only: Long? = null): Map<Long, Built> {
        val today = LocalDate.now(clock)
        val book = feeBooks.of(club)
        val persons = people.findByClubIdAndMergedIntoIdIsNull(club.id).associateBy { it.id }
        fun holderOf(personId: Long): Long? = persons[personId]?.let { it.payerId ?: it.id }
        fun nameOf(personId: Long): String = persons[personId]?.name ?: "알 수 없음"

        val lines = mutableMapOf<Long, MutableList<Line>>()
        fun add(personId: Long, line: Line) {
            val holder = holderOf(personId) ?: return
            if (only != null && holder != only) return
            lines.getOrPut(holder) { mutableListOf() }.add(line)
        }

        val sessionById = sessions.findByClubId(club.id).associateBy { it.id }
        for (attendance in attendances.findBySessionIdInAndActiveKey(sessionById.keys, Attendance.ACTIVE)) {
            val session = sessionById.getValue(attendance.sessionId)
            val charge = book.charge(attendance, session.playDate)
            add(
                attendance.personId,
                Line(
                    "SESSION", attendance.id, session.playDate, "${Kst.dayLabel(session.playDate)} 대관",
                    chargeDetail(charge, attendance.companions), nameOf(attendance.personId), -charge.amount,
                ),
            )
        }
        for (membership in memberships.findByClubId(club.id)) {
            if (membership.fee == 0) continue
            add(
                membership.personId,
                Line("ANNUAL_FEE", membership.id, membership.startsOn, "연회비", "${membership.endsOn}까지", nameOf(membership.personId), -membership.fee),
            )
        }
        for (tx in bankTxs.findByClubIdAndStatus(club.id, TxStatus.DONE)) {
            val personId = tx.personId ?: continue
            val manual = if (tx.source == TxSource.MANUAL) "손으로 확인" else null
            add(
                personId,
                Line(
                    "PAYMENT", tx.id, tx.occurredAt.toLocalDate(), if (tx.amount >= 0) "입금" else "환불",
                    listOfNotNull(tx.summary.ifBlank { null }, manual).joinToString(" · ").ifEmpty { null }, nameOf(personId), tx.amount,
                    removable = tx.source == TxSource.MANUAL,
                ),
            )
        }
        for (adjustment in adjustments.findByClubId(club.id)) {
            add(
                adjustment.personId,
                Line("ADJUSTMENT", adjustment.id, adjustment.occurredOn, "조정", adjustment.reason, nameOf(adjustment.personId), adjustment.amount, removable = true),
            )
        }

        val holders = if (only != null) listOfNotNull(persons[only]) else lines.keys.mapNotNull { persons[it] }
        val dependents = persons.values.filter { it.payerId != null }.groupBy { it.payerId!! }
        return holders.associate { holder ->
            holder.id to settle(holder, dependents[holder.id].orEmpty(), lines[holder.id].orEmpty(), book, today)
        }
    }

    private fun settle(holder: Person, dependents: List<Person>, lines: List<Line>, book: FeeBook, today: LocalDate): Built {
        val sorted = lines.sortedWith(compareBy({ it.date }, { KIND_ORDER.indexOf(it.kind) }, { it.refId }))
        var running = 0
        val entries = sorted.map {
            running += it.amount
            LedgerEntryDto(it.kind, it.refId, it.date.toString(), it.label, it.detail, it.personName, it.amount, running, it.removable)
        }

        // 먼저 생긴 요금부터 채운다. 요금은 대관료, 연회비, 음수 조정이고 나머지가 채우는 돈이다.
        fun isCharge(line: Line) = line.kind == "SESSION" || line.kind == "ANNUAL_FEE" || (line.kind == "ADJUSTMENT" && line.amount < 0)
        var available = sorted.filterNot(::isCharge).sumOf { it.amount }.coerceAtLeast(0)
        val unpaid = mutableListOf<Pair<LocalDate, UnpaidDto>>()
        for (line in sorted.filter(::isCharge)) {
            val owed = -line.amount
            val covered = minOf(available, owed)
            available -= covered
            if (owed > covered) unpaid.add(line.date to UnpaidDto(line.date.toString(), line.label, line.personName, owed - covered))
        }
        val overdue = unpaid.filter { it.first.isBefore(today) }

        val charged = -sorted.filter { it.kind == "SESSION" || it.kind == "ANNUAL_FEE" }.sumOf { it.amount }
        val paid = sorted.filter { it.kind == "PAYMENT" }.sumOf { it.amount }
        val adjusted = sorted.filter { it.kind == "ADJUSTMENT" }.sumOf { it.amount }
        val account = LedgerAccountDto(
            personId = holder.id,
            name = holder.name,
            note = holder.note,
            memberState = book.memberState(holder.id, today),
            memberUntil = book.memberUntil(holder.id)?.toString(),
            dependents = dependents.sortedBy { it.name }.map(PersonDto::of),
            charged = charged,
            paid = paid,
            adjusted = adjusted,
            balance = paid + adjusted - charged,
            due = overdue.sumOf { it.second.amount },
            oldestUnpaidOn = overdue.minOfOrNull { it.first }?.toString(),
            lastPaidOn = sorted.filter { it.kind == "PAYMENT" && it.amount > 0 }.maxOfOrNull { it.date }?.toString(),
        )
        return Built(account, entries, unpaid.map { it.second })
    }

    private fun chargeDetail(charge: Rate, companions: Int): String? {
        val kind = when (charge.kind) {
            RateKind.MEMBER -> "정회원"
            RateKind.GUEST -> "비회원"
            RateKind.EXCEPTION -> "예외" + charge.reason?.let { " ($it)" }.orEmpty()
            RateKind.OVERRIDE -> "직접 정함" + charge.reason?.let { " ($it)" }.orEmpty()
        }
        return if (companions > 0) "$kind · 동반 ${companions}명" else kind
    }

    companion object {
        private val KIND_ORDER = listOf("SESSION", "ANNUAL_FEE", "PAYMENT", "ADJUSTMENT")
    }
}
