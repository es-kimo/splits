package kr.splits.ledger.person

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.LocalDateTime

@Entity
@Table(name = "person")
class Person(
    @Column(name = "club_id", nullable = false)
    var clubId: Long,

    @Column(nullable = false)
    var name: String,

    /** 공백을 빼고 소문자로 바꾼 이름. 검색과 중복 확인에 쓴다. */
    @Column(name = "name_key", nullable = false)
    var nameKey: String,

    /** 소속이나 별명. 같은 이름을 구분하는 데 쓴다. */
    @Column
    var note: String? = null,

    @Column(nullable = false)
    var active: Boolean = true,

    /** 다른 사람에게 합쳐졌으면 그 사람. */
    @Column(name = "merged_into_id")
    var mergedIntoId: Long? = null,

    /** 대신 내는 사람. 이 사람의 요금과 입금은 그 사람 계정으로 모인다. */
    @Column(name = "payer_id")
    var payerId: Long? = null,

    @Column(name = "created_by", nullable = false)
    var createdBy: String,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
)

/** 누가 넣었는지. 사람 등록과 출석 입력에 같이 쓴다. */
object Source {
    const val SELF = "SELF"
    const val OFFICER = "OFFICER"
}

interface PersonRepository : JpaRepository<Person, Long> {
    /** 합쳐져 사라진 사람은 어디에도 나오지 않는다. */
    @Query(
        """
        select p from Person p
        where p.clubId = :clubId and p.mergedIntoId is null
          and (:activeOnly = false or p.active = true)
          and p.nameKey like concat('%', :key, '%')
        order by p.name asc, p.id asc
        """,
    )
    fun search(
        @Param("clubId") clubId: Long,
        @Param("key") key: String,
        @Param("activeOnly") activeOnly: Boolean,
        pageable: Pageable,
    ): List<Person>

    fun findByClubIdAndNameKeyAndMergedIntoIdIsNull(clubId: Long, nameKey: String): List<Person>

    fun findByClubIdAndMergedIntoIdIsNull(clubId: Long): List<Person>

    fun findByPayerId(payerId: Long): List<Person>

    fun countByClubIdAndCreatedByAndCreatedAtGreaterThanEqual(clubId: Long, createdBy: String, since: LocalDateTime): Long
}
