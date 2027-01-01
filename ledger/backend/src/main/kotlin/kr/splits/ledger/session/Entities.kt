package kr.splits.ledger.session

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.LockModeType
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

@Entity
@Table(name = "rink_session")
class RinkSession(
    @Column(name = "club_id", nullable = false)
    var clubId: Long,

    @Column(name = "play_date", nullable = false)
    var playDate: LocalDate,

    @Column(name = "start_time", nullable = false)
    var startTime: LocalTime,

    @Column
    var place: String? = null,

    /** 임원이 직접 열었으면 그 시각. */
    @Column(name = "opened_at")
    var openedAt: LocalDateTime? = null,

    /** 임원이 마감한 시각. */
    @Column(name = "closed_at")
    var closedAt: LocalDateTime? = null,

    @Column(name = "board_version", nullable = false)
    var boardVersion: Long = 1,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
) {
    fun startsAt(): LocalDateTime = playDate.atTime(startTime)
}

enum class SessionState {
    /** 아직 시작 전. */
    SCHEDULED,

    /** 체크인을 받는다. */
    OPEN,

    /** 시간이 지났고 임원이 아직 마감하지 않았다. */
    ENDED,

    /** 임원이 인원을 확인하고 마감했다. */
    CLOSED,
}

@Entity
@Table(name = "attendance")
class Attendance(
    @Column(name = "session_id", nullable = false)
    var sessionId: Long,

    @Column(name = "person_id", nullable = false)
    var personId: Long,

    /** 이름 없이 같이 온 사람 수. */
    @Column(nullable = false)
    var companions: Int,

    @Column(nullable = false)
    var source: String,

    /** 살아 있으면 1, 취소되면 null. */
    @Column(name = "active_key")
    var activeKey: Int? = ACTIVE,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    @Column(name = "cancelled_at")
    var cancelledAt: LocalDateTime? = null,

    /** 이번 출석만 따로 정한 금액. 동반 인원까지 포함한 전부다. */
    @Column(name = "override_amount")
    var overrideAmount: Int? = null,

    @Column(name = "override_reason")
    var overrideReason: String? = null,

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
) {
    fun headcount(): Int = 1 + companions

    fun cancel(now: LocalDateTime) {
        activeKey = null
        cancelledAt = now
    }

    companion object {
        const val ACTIVE = 1
    }
}

interface RinkSessionRepository : JpaRepository<RinkSession, Long> {
    fun findByClubIdOrderByPlayDateDescStartTimeDesc(clubId: Long): List<RinkSession>

    fun findByClubId(clubId: Long): List<RinkSession>

    fun findByClubIdAndPlayDateBetweenOrderByPlayDateAscStartTimeAsc(
        clubId: Long,
        from: LocalDate,
        to: LocalDate,
    ): List<RinkSession>

    fun existsByClubIdAndPlayDateAndStartTime(clubId: Long, playDate: LocalDate, startTime: LocalTime): Boolean

    /** 요금처럼 클럽 전체의 금액을 바꾸는 설정이 달라지면, 열려 있는 현황 화면이 새로 받게 한다. */
    @Modifying
    @Query("update RinkSession s set s.boardVersion = s.boardVersion + 1 where s.clubId = :clubId")
    fun touchAll(@Param("clubId") clubId: Long): Int

    /** 현황을 바꾸는 요청은 회차 한 줄을 먼저 잠근다. 동시에 눌러도 한 번에 하나씩 반영된다. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from RinkSession s where s.id = :id")
    fun lockById(@Param("id") id: Long): RinkSession?
}

/** 회차별 인원. [people]은 체크인한 사람 수, [companions]는 동반 인원 합. */
interface HeadcountRow {
    val sessionId: Long
    val people: Long
    val companions: Long
}

/** 사람별 출석 횟수와 마지막 출석일. */
interface PersonStatRow {
    val personId: Long
    val attendCount: Long
    val lastAttendedOn: LocalDate
}

interface AttendanceRepository : JpaRepository<Attendance, Long> {
    fun findBySessionIdAndActiveKeyOrderByCreatedAtAscIdAsc(sessionId: Long, activeKey: Int): List<Attendance>

    fun findBySessionIdAndPersonIdAndActiveKey(sessionId: Long, personId: Long, activeKey: Int): Attendance?

    fun findBySessionIdInAndActiveKey(sessionIds: Collection<Long>, activeKey: Int): List<Attendance>

    fun findByPersonIdAndActiveKey(personId: Long, activeKey: Int): List<Attendance>

    fun findByPersonId(personId: Long): List<Attendance>

    fun findByPersonIdInAndActiveKey(personIds: Collection<Long>, activeKey: Int): List<Attendance>

    fun existsBySessionIdAndActiveKey(sessionId: Long, activeKey: Int): Boolean

    @Query(
        """
        select a.sessionId as sessionId, count(a) as people, coalesce(sum(a.companions), 0) as companions
        from Attendance a
        where a.sessionId in :sessionIds and a.activeKey = 1
        group by a.sessionId
        """,
    )
    fun headcounts(@Param("sessionIds") sessionIds: Collection<Long>): List<HeadcountRow>

    @Query(
        """
        select a.personId as personId, count(a) as attendCount, max(s.playDate) as lastAttendedOn
        from Attendance a, RinkSession s
        where s.id = a.sessionId and s.clubId = :clubId and a.activeKey = 1
        group by a.personId
        """,
    )
    fun personStats(@Param("clubId") clubId: Long): List<PersonStatRow>

    @Modifying
    @Query("delete from Attendance a where a.sessionId = :sessionId")
    fun deleteBySessionId(@Param("sessionId") sessionId: Long)
}
