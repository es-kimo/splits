package kr.splits.ledger.money

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import java.time.LocalDate
import java.time.LocalDateTime

@Entity
@Table(name = "price_rule")
class PriceRule(
    @Column(name = "club_id", nullable = false)
    var clubId: Long,

    @Column(name = "effective_from", nullable = false)
    var effectiveFrom: LocalDate,

    @Column(name = "member_price", nullable = false)
    var memberPrice: Int,

    @Column(name = "guest_price", nullable = false)
    var guestPrice: Int,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
)

interface PriceRuleRepository : JpaRepository<PriceRule, Long> {
    fun findByClubIdOrderByEffectiveFromAsc(clubId: Long): List<PriceRule>

    fun findByClubIdAndEffectiveFrom(clubId: Long, effectiveFrom: LocalDate): PriceRule?
}

@Entity
@Table(name = "membership")
class Membership(
    @Column(name = "club_id", nullable = false)
    var clubId: Long,

    @Column(name = "person_id", nullable = false)
    var personId: Long,

    @Column(name = "starts_on", nullable = false)
    var startsOn: LocalDate,

    @Column(name = "ends_on", nullable = false)
    var endsOn: LocalDate,

    /** 이 기간에 매긴 연회비. */
    @Column(nullable = false)
    var fee: Int,

    /** 임원이 정회원을 끝냈다. */
    @Column(nullable = false)
    var closed: Boolean = false,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
)

interface MembershipRepository : JpaRepository<Membership, Long> {
    fun findByClubId(clubId: Long): List<Membership>

    fun findByPersonId(personId: Long): List<Membership>
}

@Entity
@Table(name = "fee_exception")
class FeeException(
    @Column(name = "club_id", nullable = false)
    var clubId: Long,

    @Column(name = "person_id", nullable = false)
    var personId: Long,

    @Column(nullable = false)
    var amount: Int,

    @Column(nullable = false)
    var reason: String,

    @Column(name = "starts_on", nullable = false)
    var startsOn: LocalDate,

    @Column(name = "ends_on")
    var endsOn: LocalDate? = null,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
) {
    fun covers(date: LocalDate): Boolean = !date.isBefore(startsOn) && (endsOn == null || !date.isAfter(endsOn))
}

interface FeeExceptionRepository : JpaRepository<FeeException, Long> {
    fun findByClubId(clubId: Long): List<FeeException>

    fun findByPersonId(personId: Long): List<FeeException>
}

@Entity
@Table(name = "adjustment")
class Adjustment(
    @Column(name = "club_id", nullable = false)
    var clubId: Long,

    @Column(name = "person_id", nullable = false)
    var personId: Long,

    /** 양수는 낸 것으로, 음수는 더 받을 것으로 친다. */
    @Column(nullable = false)
    var amount: Int,

    @Column(nullable = false)
    var reason: String,

    @Column(name = "occurred_on", nullable = false)
    var occurredOn: LocalDate,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
)

interface AdjustmentRepository : JpaRepository<Adjustment, Long> {
    fun findByClubId(clubId: Long): List<Adjustment>

    fun findByPersonId(personId: Long): List<Adjustment>
}

@Entity
@Table(name = "bank_tx")
class BankTx(
    @Column(name = "club_id", nullable = false)
    var clubId: Long,

    @Column(name = "occurred_at", nullable = false)
    var occurredAt: LocalDateTime,

    @Column(nullable = false)
    var summary: String,

    @Column(name = "summary_key", nullable = false)
    var summaryKey: String,

    /** 입금은 양수, 출금은 음수. */
    @Column(nullable = false)
    var amount: Int,

    @Column(name = "balance_after")
    var balanceAfter: Long? = null,

    @Column
    var bank: String? = null,

    @Column
    var memo: String? = null,

    @Column(nullable = false)
    var source: String,

    @Column(nullable = false)
    var status: String,

    @Column
    var category: String? = null,

    @Column(name = "person_id")
    var personId: Long? = null,

    @Column(nullable = false)
    var auto: Boolean = false,

    @Column(name = "dedupe_key", nullable = false)
    var dedupeKey: String,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
)

object TxSource {
    const val FILE = "FILE"
    const val MANUAL = "MANUAL"
}

object TxStatus {
    const val PENDING = "PENDING"
    const val DONE = "DONE"
}

/** 거래 분류. 앞의 둘은 사람에게 붙는 입금이고, 나머지는 클럽의 지출이나 그 밖의 돈이다. */
object TxCategory {
    const val RINK_FEE = "RINK_FEE"
    const val ANNUAL_FEE = "ANNUAL_FEE"
    const val RINK_COST = "RINK_COST"
    const val LOCKER = "LOCKER"
    const val REFUND = "REFUND"
    const val OTHER = "OTHER"

    val ALL = setOf(RINK_FEE, ANNUAL_FEE, RINK_COST, LOCKER, REFUND, OTHER)
}

interface BankTxRepository : JpaRepository<BankTx, Long> {
    fun findByClubId(clubId: Long): List<BankTx>

    fun findByClubIdAndOccurredAtBetween(clubId: Long, from: LocalDateTime, to: LocalDateTime): List<BankTx>

    fun findByClubIdAndStatus(clubId: Long, status: String): List<BankTx>

    fun findByPersonId(personId: Long): List<BankTx>

    fun countByClubIdAndSummaryKeyAndPersonIdIsNotNull(clubId: Long, summaryKey: String): Long
}

@Entity
@Table(name = "bank_rule")
class BankRule(
    @Column(name = "club_id", nullable = false)
    var clubId: Long,

    @Column(name = "summary_key", nullable = false)
    var summaryKey: String,

    @Column(name = "person_id")
    var personId: Long? = null,

    @Column
    var category: String? = null,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
)

interface BankRuleRepository : JpaRepository<BankRule, Long> {
    fun findByClubId(clubId: Long): List<BankRule>

    fun findByClubIdAndSummaryKey(clubId: Long, summaryKey: String): BankRule?

    fun findByPersonId(personId: Long): List<BankRule>
}
