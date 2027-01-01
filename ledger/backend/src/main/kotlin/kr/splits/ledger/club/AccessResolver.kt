package kr.splits.ledger.club

import kr.splits.ledger.admin.AdminAuthService
import kr.splits.ledger.common.BadRequestException
import kr.splits.ledger.common.UnauthorizedException
import kr.splits.ledger.person.Person
import kr.splits.ledger.person.PersonRepository
import org.springframework.stereotype.Component

/**
 * 요청 헤더에서 "어느 클럽의 누구인지"를 풀어낸다.
 *
 * - X-Club-Token: 클럽 링크에 들어 있는 값. 모든 요청에 필요하다.
 * - X-Person-Id: 화면에서 고른 이름. 본인 확인이 아니라 기록용이다.
 * - X-Admin-Token: PIN을 넣고 받은 임원 토큰.
 */
@Component
class AccessResolver(
    private val clubRepository: ClubRepository,
    private val personRepository: PersonRepository,
    private val adminAuthService: AdminAuthService,
) {
    fun club(clubToken: String?): Club =
        clubToken?.takeIf { it.isNotBlank() }?.let(clubRepository::findByAccessToken)
            ?: throw UnauthorizedException(
                "링크가 올바르지 않아요. 카톡방에 올라온 링크로 다시 들어와 주세요.",
                "CLUB_TOKEN_INVALID",
            )

    /**
     * 기기에 남은 번호로 사람을 찾는다. 합쳐진 사람이면 합쳐진 쪽을 돌려준다.
     * 다른 클럽의 번호, 없는 번호, 쓰지 않는 사람은 null이다.
     */
    fun personOrNull(club: Club, personId: Long?): Person? {
        var person = personId?.let { personRepository.findById(it).orElse(null) } ?: return null
        repeat(MAX_MERGE_HOPS) {
            val next = person.mergedIntoId ?: return person.takeIf { it.clubId == club.id && it.active }
            person = personRepository.findById(next).orElse(null) ?: return null
        }
        return null
    }

    fun person(club: Club, personId: Long?): Person =
        personOrNull(club, personId) ?: throw BadRequestException("이름을 다시 골라 주세요.", "PERSON_INVALID")

    fun requireAdmin(club: Club, adminToken: String?) {
        if (!adminAuthService.isValid(club, adminToken)) {
            throw UnauthorizedException("임원 PIN을 다시 입력해 주세요.", "ADMIN_TOKEN_INVALID")
        }
    }

    companion object {
        const val CLUB_TOKEN = "X-Club-Token"
        const val PERSON_ID = "X-Person-Id"
        const val ADMIN_TOKEN = "X-Admin-Token"
        private const val MAX_MERGE_HOPS = 10
    }
}
