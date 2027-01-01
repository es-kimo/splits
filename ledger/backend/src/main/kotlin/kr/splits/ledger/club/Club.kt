package kr.splits.ledger.club

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import java.time.LocalDateTime

@Entity
@Table(name = "club")
class Club(
    @Column(nullable = false)
    var name: String,

    /** 클럽 링크에 들어가는 값. 이 값을 아는 사람만 클럽 데이터를 볼 수 있다. */
    @Column(name = "access_token", nullable = false)
    var accessToken: String,

    @Column(name = "admin_pin_hash", nullable = false)
    var adminPinHash: String,

    @Column(name = "created_at", nullable = false)
    var createdAt: LocalDateTime,

    /** 체크인한 사람에게 보여주는 입금 안내 글. */
    @Column
    var notice: String? = null,

    /** 복사 버튼이 넣어주는 계좌 한 줄. */
    @Column
    var account: String? = null,

    /** 총무 PIN. 없으면 임원 PIN이 돈 권한까지 가진다. */
    @Column(name = "treasurer_pin_hash")
    var treasurerPinHash: String? = null,

    @Column(name = "annual_fee", nullable = false)
    var annualFee: Int = 30_000,

    /** 정회원 기간이 지난 뒤: KEEP(정회원가 유지) 또는 GUEST(비회원가). */
    @Column(name = "lapse_policy", nullable = false)
    var lapsePolicy: String = "KEEP",

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long = 0,
)

interface ClubRepository : JpaRepository<Club, Long> {
    fun findByAccessToken(accessToken: String): Club?
}
