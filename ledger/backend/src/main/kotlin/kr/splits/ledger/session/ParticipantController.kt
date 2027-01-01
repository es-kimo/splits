package kr.splits.ledger.session

import kr.splits.ledger.club.AccessResolver
import kr.splits.ledger.club.ClubResponse
import kr.splits.ledger.club.ClubService
import kr.splits.ledger.person.PersonDto
import kr.splits.ledger.person.PersonRequest
import kr.splits.ledger.person.PersonService
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/** 클럽 링크만 가진 사람이 부르는 경로. */
@RestController
@RequestMapping("/api/v1")
class ParticipantController(
    private val access: AccessResolver,
    private val clubService: ClubService,
    private val personService: PersonService,
    private val sessionService: SessionService,
) {
    @GetMapping("/health")
    fun health(): Map<String, String> = mapOf("status" to "ok")

    @GetMapping("/club")
    fun club(@RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?): ClubResponse =
        clubService.describe(access.club(clubToken))

    /** 기기에 남은 번호를 쓸 수 없으면 실패가 아니라 `me: null`로 답한다. 화면이 이름을 다시 고르게 한다. */
    @GetMapping("/today")
    fun today(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.PERSON_ID, required = false) personId: Long?,
    ): TodayResponse {
        val club = access.club(clubToken)
        return sessionService.today(club, access.personOrNull(club, personId))
    }

    @GetMapping("/people/search")
    fun search(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestParam(required = false) q: String?,
    ): List<PersonDto> = personService.searchForParticipant(access.club(clubToken), q)

    @PostMapping("/people")
    @ResponseStatus(HttpStatus.CREATED)
    fun register(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestBody request: PersonRequest,
    ): PersonDto = personService.registerSelf(access.club(clubToken), request)

    @PostMapping("/sessions/{sessionId}/checkin")
    fun checkIn(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.PERSON_ID, required = false) personId: Long?,
        @PathVariable sessionId: Long,
        @RequestBody(required = false) request: CheckinRequest?,
    ): TodayResponse {
        val club = access.club(clubToken)
        return sessionService.checkIn(club, access.person(club, personId), sessionId, request ?: CheckinRequest())
    }

    @DeleteMapping("/sessions/{sessionId}/checkin")
    fun cancelCheckIn(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.PERSON_ID, required = false) personId: Long?,
        @PathVariable sessionId: Long,
    ): TodayResponse {
        val club = access.club(clubToken)
        return sessionService.cancelCheckIn(club, access.person(club, personId), sessionId)
    }

    /** 자기 기록만 준다. 다른 사람의 출석은 임원 화면에만 있다. */
    @GetMapping("/me/attendances")
    fun history(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.PERSON_ID, required = false) personId: Long?,
    ): HistoryResponse {
        val club = access.club(clubToken)
        return sessionService.history(club, access.person(club, personId))
    }
}
