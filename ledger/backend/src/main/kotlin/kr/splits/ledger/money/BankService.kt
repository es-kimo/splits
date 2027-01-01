package kr.splits.ledger.money

import com.fasterxml.jackson.databind.JsonNode
import kr.splits.ledger.club.Club
import kr.splits.ledger.common.BadRequestException
import kr.splits.ledger.common.ConflictException
import kr.splits.ledger.common.Kst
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
import java.security.MessageDigest
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit
import java.util.UUID
import kotlin.math.abs

data class BankTxDto(
    val id: Long,
    val at: String,
    val summary: String,
    val amount: Int,
    val balanceAfter: Long?,
    val bank: String?,
    val memo: String?,
    val source: String,
    val status: String,
    val auto: Boolean,
    val category: String?,
    val personId: Long?,
    val personName: String?,
    /** 사람이 봐야 하는 입금일 때, 적요와 이름이 비슷한 사람. */
    val candidates: List<PersonDto>,
)

data class BankImportResponse(
    val rows: Int,
    val added: Int,
    val duplicates: Int,
    val matched: Int,
    val pending: Int,
    val replacedManual: Int,
    val from: String?,
    val to: String?,
    val chainBreaks: Int,
)

data class ManualRequest(val personId: Long? = null, val amount: Int? = null, val date: String? = null, val category: String? = null)

data class ChainBreakDto(val after: String, val before: String, val diff: Long)

data class IncomeDto(val rinkFee: Int, val annualFee: Int, val other: Int)

data class ExpenseDto(val rinkCost: Int, val locker: Int, val refund: Int, val other: Int)

data class BankSummaryResponse(
    val month: String,
    val months: List<String>,
    val opening: Long?,
    val closing: Long?,
    val income: IncomeDto,
    val expense: ExpenseDto,
    val net: Int,
    val charged: Int,
    val sessionCount: Int,
    val attendanceCount: Int,
    val pendingCount: Int,
    val chainBreaks: List<ChainBreakDto>,
)

/**
 * 통장 거래. 파일을 올리면 이름으로 사람을 찾아 붙이고, 못 찾은 것만 사람에게 넘긴다.
 *
 * 통장 파일이 기준이다. 임원이 손으로 찍은 입금 확인은 파일이 올라오기 전까지의 임시 기록이고,
 * 같은 사람·같은 금액의 거래가 파일에서 들어오면 그걸로 대신한다.
 */
@Service
class BankService(
    private val txs: BankTxRepository,
    private val rules: BankRuleRepository,
    private val people: PersonRepository,
    private val personService: PersonService,
    private val sessions: RinkSessionRepository,
    private val attendances: AttendanceRepository,
    private val feeBooks: FeeBooks,
    private val events: EventLogger,
    private val clock: Clock,
) {
    // ── 가져오기 ──────────────────────────────────────────────────────────

    /** 같은 파일이나 기간이 겹치는 파일을 다시 올려도 이미 있는 거래는 건너뛴다. */
    @Transactional
    fun import(club: Club, bytes: ByteArray): BankImportResponse {
        val rows = TossXlsx.parse(bytes).sortedBy { it.at }
        if (rows.isEmpty()) throw BadRequestException("파일에 거래가 없어요.", "BANK_FILE_INVALID")
        val now = now()
        val matcher = Matcher(club)
        val existing = txs.findByClubId(club.id)
        val seen = existing.map { it.dedupeKey }.toMutableSet()
        val manuals = existing.filter { it.source == TxSource.MANUAL }.toMutableList()
        var added = 0
        var matched = 0
        var pending = 0
        var replaced = 0
        for (row in rows) {
            val key = dedupeKey(row)
            if (!seen.add(key)) continue
            val match = matcher.match(row.summary, row.amount)
            val tx = txs.save(
                BankTx(
                    clubId = club.id,
                    occurredAt = row.at,
                    summary = row.summary.take(MAX_SUMMARY),
                    summaryKey = PersonService.nameKey(row.summary).take(MAX_SUMMARY),
                    amount = row.amount,
                    balanceAfter = row.balanceAfter,
                    bank = row.bank?.take(MAX_BANK),
                    memo = row.memo?.take(MAX_MEMO),
                    source = TxSource.FILE,
                    status = if (match.done) TxStatus.DONE else TxStatus.PENDING,
                    category = match.category,
                    personId = match.person?.id,
                    auto = match.done,
                    dedupeKey = key,
                    createdAt = now,
                ),
            )
            added++
            if (match.done) matched++ else pending++
            if (absorbManual(tx, manuals, matcher)) replaced++
        }
        txs.flush()
        val breaks = chainBreaks(txs.findByClubId(club.id))
        events.admin(
            club.id, null, "BANK_IMPORT",
            "통장 거래 ${rows.size}건 중 ${added}건을 새로 넣음 (스스로 맞춤 ${matched}건, 볼 것 ${pending}건)",
        )
        return BankImportResponse(
            rows = rows.size,
            added = added,
            duplicates = rows.size - added,
            matched = matched,
            pending = pending,
            replacedManual = replaced,
            from = rows.first().at.toLocalDate().toString(),
            to = rows.last().at.toLocalDate().toString(),
            chainBreaks = breaks.size,
        )
    }

    // ── 보기와 고치기 ─────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    fun list(club: Club, status: String?, month: String?): List<BankTxDto> {
        val all = if (month.isNullOrBlank()) {
            txs.findByClubId(club.id)
        } else {
            val ym = parseMonth(month)
            txs.findByClubIdAndOccurredAtBetween(club.id, ym.atDay(1).atStartOfDay(), ym.plusMonths(1).atDay(1).atStartOfDay().minusNanos(1_000))
        }
        val matcher = Matcher(club)
        return all.filter { status != "pending" || it.status == TxStatus.PENDING }
            .sortedWith(compareByDescending<BankTx> { it.occurredAt }.thenByDescending { it.id })
            .take(MAX_LIST)
            .map { dto(it, matcher) }
    }

    /** 사람이나 분류를 정한다. `personId`를 null로 보내면 사람을 뗀다. */
    @Transactional
    fun resolve(club: Club, txId: Long, body: JsonNode): BankTxDto {
        val tx = find(club, txId)
        val category = body.get("category")?.takeIf { !it.isNull }?.asText()
        if (category == null || category !in TxCategory.ALL) throw BadRequestException("분류를 골라 주세요.")
        var person = tx.personId?.let { people.findById(it).orElse(null) }
        if (body.has("personId")) {
            val node = body.get("personId")
            person = if (node.isNull) null else personService.get(club, node.asLong())
        }
        when (category) {
            TxCategory.RINK_FEE, TxCategory.ANNUAL_FEE ->
                if (person == null) throw BadRequestException("누가 낸 돈인지 골라 주세요.")
            TxCategory.REFUND -> Unit
            else -> person = null
        }
        tx.personId = person?.id
        tx.category = category
        tx.status = TxStatus.DONE
        tx.auto = false
        val remember = body.get("remember")?.asBoolean() == true && tx.summaryKey.isNotEmpty()
        if (remember) {
            val rule = rules.findByClubIdAndSummaryKey(club.id, tx.summaryKey)
                ?: BankRule(club.id, tx.summaryKey, createdAt = now())
            rule.personId = person?.id
            rule.category = category
            rules.save(rule)
        }
        val matcher = Matcher(club)
        val all = txs.findByClubId(club.id)
        val manuals = all.filter { it.source == TxSource.MANUAL }.toMutableList()
        absorbManual(tx, manuals, matcher)
        if (remember) {
            // 이미 올라와 기다리던 같은 적요의 거래도 같이 정리한다. 빙상장 출금처럼 매주 같은 이름으로 찍히는 것들이다.
            all.filter { it.id != tx.id && it.status == TxStatus.PENDING && it.summaryKey == tx.summaryKey && (it.amount > 0) == (tx.amount > 0) }
                .forEach {
                    it.personId = person?.id
                    it.category = category
                    it.status = TxStatus.DONE
                    it.auto = true
                    absorbManual(it, manuals, matcher)
                }
        }
        events.admin(club.id, null, "BANK_RESOLVE", "${txLabel(tx)} → ${person?.let(PersonService::label) ?: CATEGORY_LABELS[category]}")
        return dto(tx, matcher)
    }

    /** 통장 파일을 올리기 전에 임원이 손으로 찍는 입금 확인. */
    @Transactional
    fun addManual(club: Club, request: ManualRequest): BankTxDto {
        val person = personService.get(club, request.personId ?: throw BadRequestException("누가 낸 돈인지 골라 주세요."))
        val amount = request.amount ?: throw BadRequestException("금액을 적어 주세요.")
        if (amount !in 1..MAX_MANUAL) throw BadRequestException("금액을 다시 적어 주세요.")
        val category = request.category ?: TxCategory.RINK_FEE
        if (category != TxCategory.RINK_FEE && category != TxCategory.ANNUAL_FEE) throw BadRequestException("분류를 다시 골라 주세요.")
        val now = now()
        val date = request.date?.let { MoneyService.parseDate(it, "날짜") } ?: now.toLocalDate()
        if (date.isAfter(now.toLocalDate())) throw BadRequestException("앞날의 입금은 넣을 수 없어요.")
        val tx = txs.save(
            BankTx(
                clubId = club.id,
                occurredAt = if (date == now.toLocalDate()) now else date.atTime(12, 0),
                summary = "",
                summaryKey = "",
                amount = amount,
                source = TxSource.MANUAL,
                status = TxStatus.DONE,
                category = category,
                personId = person.id,
                dedupeKey = "manual-${UUID.randomUUID()}",
                createdAt = now,
            ),
        )
        events.admin(club.id, null, "BANK_MANUAL", "${PersonService.label(person)} 입금 ${MoneyService.won(amount)} 확인")
        return dto(tx, Matcher(club))
    }

    @Transactional
    fun deleteManual(club: Club, txId: Long) {
        val tx = find(club, txId)
        if (tx.source != TxSource.MANUAL) {
            throw ConflictException("통장 파일에서 온 거래는 지울 수 없어요. 사람이나 분류를 고쳐 주세요.", "TX_FROM_FILE")
        }
        txs.delete(tx)
        events.admin(club.id, null, "BANK_MANUAL_DELETE", "손으로 찍은 입금 확인 ${MoneyService.won(tx.amount)} 을 지움")
    }

    // ── 월 정산 ───────────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    fun summary(club: Club, month: String?): BankSummaryResponse {
        val ym = if (month.isNullOrBlank()) YearMonth.from(LocalDate.now(clock)) else parseMonth(month)
        val all = txs.findByClubId(club.id)
        val inMonth = all.filter { YearMonth.from(it.occurredAt) == ym }
        fun sum(positive: Boolean, vararg categories: String?): Int =
            inMonth.filter { (it.amount > 0) == positive && it.category in categories }.sumOf { abs(it.amount) }

        val fromFile = inMonth.filter { it.source == TxSource.FILE && it.balanceAfter != null }
            .sortedWith(compareBy({ it.occurredAt }, { it.id }))
        val clubSessions = sessions.findByClubId(club.id)
        val monthSessions = clubSessions.filter { YearMonth.from(it.playDate) == ym }.associateBy { it.id }
        val rows = attendances.findBySessionIdInAndActiveKey(monthSessions.keys, Attendance.ACTIVE)
        val book = feeBooks.of(club)
        val months = (all.map { YearMonth.from(it.occurredAt) } + clubSessions.map { YearMonth.from(it.playDate) } + ym)
            .distinct().sortedDescending().map { it.toString() }

        return BankSummaryResponse(
            month = ym.toString(),
            months = months,
            opening = fromFile.firstOrNull()?.let { it.balanceAfter!! - it.amount },
            closing = fromFile.lastOrNull()?.balanceAfter,
            income = IncomeDto(
                rinkFee = sum(true, TxCategory.RINK_FEE),
                annualFee = sum(true, TxCategory.ANNUAL_FEE),
                other = sum(true, TxCategory.RINK_COST, TxCategory.LOCKER, TxCategory.REFUND, TxCategory.OTHER, null),
            ),
            expense = ExpenseDto(
                rinkCost = sum(false, TxCategory.RINK_COST),
                locker = sum(false, TxCategory.LOCKER),
                refund = sum(false, TxCategory.REFUND),
                other = sum(false, TxCategory.RINK_FEE, TxCategory.ANNUAL_FEE, TxCategory.OTHER, null),
            ),
            net = inMonth.sumOf { it.amount },
            charged = rows.sumOf { book.charge(it, monthSessions.getValue(it.sessionId).playDate).amount },
            sessionCount = monthSessions.size,
            attendanceCount = rows.sumOf { it.headcount() },
            pendingCount = inMonth.count { it.status == TxStatus.PENDING },
            chainBreaks = chainBreaks(all).take(MAX_BREAKS),
        )
    }

    // ── 안쪽 ──────────────────────────────────────────────────────────────

    private class Match(val person: Person?, val category: String?, val done: Boolean)

    /** 적요로 사람을 찾는다. 기억해 둔 적요 → 이름이 똑같은 사람 → 적요 안에 이름이 들어 있는 사람 순이다. */
    private inner class Matcher(club: Club) {
        private val persons = people.findByClubIdAndMergedIntoIdIsNull(club.id)
        private val byId = persons.associateBy { it.id }
        private val byKey = persons.groupBy { it.nameKey }
        private val rulesByKey = rules.findByClubId(club.id).associateBy { it.summaryKey }

        fun person(id: Long?): Person? = id?.let(byId::get)

        /** 같은 계정으로 묶이는 사람들. 대신 내는 사람과 그 사람이 내 주는 사람들이다. */
        fun holder(personId: Long): Long = byId[personId]?.let { it.payerId ?: it.id } ?: personId

        fun candidates(summary: String): List<Person> {
            val key = PersonService.nameKey(summary)
            if (key.isEmpty()) return emptyList()
            byKey[key]?.let { return it }
            val contained = persons.filter { it.nameKey.length >= MIN_NAME && key.contains(it.nameKey) }
            val longest = contained.maxOfOrNull { it.nameKey.length } ?: return emptyList()
            return contained.filter { it.nameKey.length == longest }
        }

        fun match(summary: String, amount: Int): Match {
            val key = PersonService.nameKey(summary)
            rulesByKey[key]?.let { rule ->
                val person = person(rule.personId)
                if (rule.personId == null || person != null) {
                    return Match(person, rule.category ?: TxCategory.RINK_FEE, done = true)
                }
            }
            if (amount <= 0) return Match(null, null, done = false)
            // 같은 이름이 둘이면 누구 것인지 알 수 없으니 사람에게 넘긴다.
            val found = candidates(summary).singleOrNull() ?: return Match(null, null, done = false)
            if (found.nameKey == key) return Match(found, TxCategory.RINK_FEE, done = true)
            // 이름에 다른 말이 붙었으면 그 말이 대관료나 연회비일 때만 스스로 붙인다.
            // "회식비 홍길동"을 대관료로 받으면 안 되고, 두 글자 이름은 남의 이름 안에도 들어 있기 쉽다("가람" ⊂ "다가람").
            val rest = key.replace(found.nameKey, "").filter { it.isLetterOrDigit() }
            val category = when (rest) {
                in RINK_WORDS -> TxCategory.RINK_FEE
                in ANNUAL_WORDS -> TxCategory.ANNUAL_FEE
                else -> null
            }
            if (category == null || found.nameKey.length < MIN_AUTO_CONTAINED) return Match(null, null, done = false)
            return Match(found, category, done = true)
        }
    }

    /**
     * 파일에서 온 입금이 사람에게 붙었을 때, 같은 계정에 손으로 찍어 둔 같은 금액의 확인이 사흘 안에 있으면 지운다.
     * 그러지 않으면 같은 돈이 두 번 잡힌다.
     */
    private fun absorbManual(tx: BankTx, manuals: MutableList<BankTx>, matcher: Matcher): Boolean {
        val personId = tx.personId ?: return false
        if (tx.source != TxSource.FILE || tx.amount <= 0) return false
        val holder = matcher.holder(personId)
        val twin = manuals
            .filter { it.amount == tx.amount && it.personId?.let(matcher::holder) == holder }
            .filter { abs(ChronoUnit.DAYS.between(it.occurredAt.toLocalDate(), tx.occurredAt.toLocalDate())) <= MANUAL_WINDOW_DAYS }
            .minByOrNull { abs(ChronoUnit.MINUTES.between(it.occurredAt, tx.occurredAt)) }
            ?: return false
        manuals.remove(twin)
        txs.delete(twin)
        return true
    }

    /**
     * 잔액이 이어지지 않는 곳을 찾는다. 앞 거래의 "거래 후 잔액"에 다음 거래 금액을 더하면 다음 잔액이 돼야 한다.
     * 안 맞으면 그 사이에 올리지 않은 거래가 있다는 뜻이다. 같은 시각의 거래는 순서를 알 수 없어 묶어서 본다.
     */
    private fun chainBreaks(all: List<BankTx>): List<ChainBreakDto> {
        val groups = all.filter { it.source == TxSource.FILE }
            .sortedWith(compareBy({ it.occurredAt }, { it.id }))
            .groupBy { it.occurredAt }
            .values.toList()
        val breaks = mutableListOf<ChainBreakDto>()
        for ((before, after) in groups.zipWithNext()) {
            if (before.any { it.balanceAfter == null } || after.any { it.balanceAfter == null }) continue
            val closings = before.map { it.balanceAfter!! }.toSet()
            val openings = after.map { it.balanceAfter!! - it.amount }
            if (openings.none { it in closings }) {
                breaks.add(ChainBreakDto(Kst.iso(before.last().occurredAt), Kst.iso(after.first().occurredAt), openings.first() - before.last().balanceAfter!!))
            }
        }
        return breaks.sortedByDescending { it.after }
    }

    private fun dto(tx: BankTx, matcher: Matcher): BankTxDto {
        val person = matcher.person(tx.personId)
        return BankTxDto(
            id = tx.id,
            at = Kst.iso(tx.occurredAt),
            summary = tx.summary,
            amount = tx.amount,
            balanceAfter = tx.balanceAfter,
            bank = tx.bank,
            memo = tx.memo,
            source = tx.source,
            status = tx.status,
            auto = tx.auto,
            category = tx.category,
            personId = person?.id,
            personName = person?.name,
            candidates = if (tx.status == TxStatus.PENDING && tx.amount > 0) {
                matcher.candidates(tx.summary).take(MAX_CANDIDATES).map(PersonDto::of)
            } else {
                emptyList()
            },
        )
    }

    private fun find(club: Club, txId: Long): BankTx =
        txs.findById(txId).orElse(null)?.takeIf { it.clubId == club.id }
            ?: throw NotFoundException("거래를 찾을 수 없어요.", "TX_NOT_FOUND")

    private fun txLabel(tx: BankTx): String =
        "${tx.occurredAt.toLocalDate()} ${tx.summary.ifBlank { "손으로 확인" }} ${MoneyService.won(tx.amount)}"

    private fun dedupeKey(row: BankRow): String {
        val text = "${row.at}|${row.amount}|${row.balanceAfter}|${row.summary}"
        return MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
    }

    private fun parseMonth(raw: String): YearMonth = try {
        YearMonth.parse(raw.trim())
    } catch (e: DateTimeParseException) {
        throw BadRequestException("달을 다시 골라 주세요.")
    }

    private fun now(): LocalDateTime = LocalDateTime.now(clock)

    companion object {
        private const val MAX_SUMMARY = 100
        private const val MAX_BANK = 40
        private const val MAX_MEMO = 200
        private const val MAX_LIST = 500
        private const val MAX_CANDIDATES = 5
        private const val MAX_BREAKS = 20
        private const val MAX_MANUAL = 10_000_000
        private const val MIN_NAME = 2
        private const val MIN_AUTO_CONTAINED = 3
        private const val MANUAL_WINDOW_DAYS = 3L
        private val RINK_WORDS = setOf("대관", "대관료", "대관비", "대관료입금", "대관비입금")
        private val ANNUAL_WORDS = setOf("연회비", "회비", "가입", "가입비", "정회원", "정회원가입", "정회원연회비", "연회비입금")
        private val CATEGORY_LABELS = mapOf(
            TxCategory.RINK_FEE to "대관료",
            TxCategory.ANNUAL_FEE to "연회비",
            TxCategory.RINK_COST to "대관 사용료",
            TxCategory.LOCKER to "락커비",
            TxCategory.REFUND to "환불",
            TxCategory.OTHER to "기타",
        )
    }
}
