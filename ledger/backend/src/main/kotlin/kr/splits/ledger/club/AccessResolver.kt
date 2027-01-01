package kr.splits.ledger.club

import kr.splits.ledger.admin.AdminAuthService
import kr.splits.ledger.admin.AdminRole
import kr.splits.ledger.common.BadRequestException
import kr.splits.ledger.common.ForbiddenException
import kr.splits.ledger.common.UnauthorizedException
import kr.splits.ledger.person.Person
import kr.splits.ledger.person.PersonRepository
import kr.splits.ledger.log.EventLogger
import org.springframework.stereotype.Component
import org.springframework.web.context.request.RequestAttributes
import org.springframework.web.context.request.RequestContextHolder
import org.springframework.web.context.request.ServletRequestAttributes

/**
 * 요청 헤더에서 "어느 클럽의 누구인지"를 풀어낸다.
 *
 * - X-Club-Token: 클럽 링크에 들어 있는 값. 모든 요청에 필요하다.
 * - X-Person-Id: 화면에서 고른 이름. 본인 확인이 아니라 기록용이다.
 * - X-Admin-Token: PIN을 넣고 받은 임원 토큰. 임원 요청에 X-Person-Id가 같이 오면 기록에 그 이름을 남긴다.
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

    fun requireAdmin(club: Club, adminToken: String?): AdminRole =
        adminAuthService.roleOf(club, adminToken)
            ?: throw UnauthorizedException("임원 PIN을 다시 입력해 주세요.", "ADMIN_TOKEN_INVALID")

    /** 돈을 바꾸는 일은 총무만 한다. */
    fun requireTreasurer(club: Club, adminToken: String?) {
        if (requireAdmin(club, adminToken) != AdminRole.TREASURER) {
            throw ForbiddenException("총무 PIN으로 들어와야 할 수 있어요.", "TREASURER_REQUIRED")
        }
    }

    /**
     * 임원 요청 하나를 연다. 클럽과 토큰을 확인하고, 고른 이름이 같이 왔으면 기록에 남기도록 요청에 붙여 둔다.
     * [treasurer]가 참이면 총무만 통과한다.
     */
    fun admin(clubToken: String?, adminToken: String?, treasurer: Boolean = false): Club {
        val club = club(clubToken)
        if (treasurer) requireTreasurer(club, adminToken) else requireAdmin(club, adminToken)
        val attributes = RequestContextHolder.getRequestAttributes() as? ServletRequestAttributes
        val actor = personOrNull(club, attributes?.request?.getHeader(PERSON_ID)?.trim()?.toLongOrNull())
        if (actor != null) attributes?.setAttribute(EventLogger.ACTOR_ATTRIBUTE, actor, RequestAttributes.SCOPE_REQUEST)
        return club
    }

    /** 이 요청을 보낸 임원이 고른 이름. [admin]을 부른 뒤에만 값이 있다. */
    fun actor(): Person? =
        RequestContextHolder.getRequestAttributes()?.getAttribute(EventLogger.ACTOR_ATTRIBUTE, RequestAttributes.SCOPE_REQUEST) as? Person

    companion object {
        const val CLUB_TOKEN = "X-Club-Token"
        const val PERSON_ID = "X-Person-Id"
        const val ADMIN_TOKEN = "X-Admin-Token"
        private const val MAX_MERGE_HOPS = 10
    }
}
