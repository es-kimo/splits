package kr.splits.ledger.log

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import kr.splits.ledger.person.Person
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.stereotype.Component
import org.springframework.web.context.request.RequestAttributes
import org.springframework.web.context.request.RequestContextHolder
import java.time.Clock
import java.time.LocalDateTime

@Entity
@Table(name = "event_log")
class EventLog(
    @Column(name = "club_id", nullable = false)
    var clubId: Long,

    @Column(name = "session_id")
    var sessionId: Long? = null,

    @Column(name = "actor_person_id")
    var actorPersonId: Long? = null,

    /** 이름이 나중에 바뀌어도 기록은 당시 이름으로 남긴다. */
    @Column(name = "actor_name", nullable = false)
    var actorName: String,

    @Column(nullable = false)
    var type: String,

    @Column(nullable = false)
    var detail: String,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
)

interface EventLogRepository : JpaRepository<EventLog, Long> {
    fun findBySessionIdOrderByIdDesc(sessionId: Long, pageable: Pageable): List<EventLog>
}

@Component
class EventLogger(
    private val repository: EventLogRepository,
    private val clock: Clock,
) {
    fun person(actor: Person, sessionId: Long?, type: String, detail: String) {
        save(actor.clubId, sessionId, actor.id, actor.name, type, detail)
    }

    /** 임원이 한 일. 요청에 고른 이름이 같이 왔으면 "임원 홍길동"으로 남긴다. */
    fun admin(clubId: Long, sessionId: Long?, type: String, detail: String) {
        val actor = currentActor()?.takeIf { it.clubId == clubId }
        save(clubId, sessionId, actor?.id, actor?.let { "$ADMIN_NAME ${it.name}" } ?: ADMIN_NAME, type, detail)
    }

    private fun currentActor(): Person? =
        RequestContextHolder.getRequestAttributes()?.getAttribute(ACTOR_ATTRIBUTE, RequestAttributes.SCOPE_REQUEST) as? Person

    private fun save(clubId: Long, sessionId: Long?, actorId: Long?, actorName: String, type: String, detail: String) {
        repository.save(
            EventLog(
                clubId = clubId,
                sessionId = sessionId,
                actorPersonId = actorId,
                actorName = actorName,
                type = type,
                detail = detail.take(MAX_DETAIL),
                createdAt = LocalDateTime.now(clock),
            ),
        )
    }

    companion object {
        const val ADMIN_NAME = "임원"

        /** 임원 요청을 보낸 사람. 컨트롤러가 요청에 붙여 둔다. */
        const val ACTOR_ATTRIBUTE = "ledger.actor"
        private const val MAX_DETAIL = 500
    }
}
