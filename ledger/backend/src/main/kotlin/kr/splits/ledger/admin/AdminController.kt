package kr.splits.ledger.admin

import kr.splits.ledger.club.AccessResolver
import kr.splits.ledger.club.Club
import kr.splits.ledger.club.ClubService
import kr.splits.ledger.club.CreatedClub
import kr.splits.ledger.club.SettingsRequest
import kr.splits.ledger.club.SettingsResponse
import kr.splits.ledger.common.NotFoundException
import kr.splits.ledger.person.BulkRequest
import kr.splits.ledger.person.BulkResponse
import kr.splits.ledger.person.PersonDto
import kr.splits.ledger.person.PersonRequest
import kr.splits.ledger.person.PersonService
import kr.splits.ledger.session.AdminPersonDto
import kr.splits.ledger.session.AttendanceRequest
import kr.splits.ledger.session.BoardResponse
import kr.splits.ledger.session.EventDto
import kr.splits.ledger.session.ExportResponse
import kr.splits.ledger.session.MergeRequest
import kr.splits.ledger.session.OverrideRequest
import kr.splits.ledger.session.PersonMergeService
import kr.splits.ledger.session.SessionDto
import kr.splits.ledger.session.SessionRequest
import kr.splits.ledger.session.SessionService
import org.springframework.beans.factory.annotation.Value
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import java.security.MessageDigest

data class LoginRequest(val pin: String)

data class LoginResponse(val token: String, val expiresAt: String, val role: AdminRole)

data class MeResponse(val role: AdminRole, val treasurerPinSet: Boolean, val actor: PersonDto?)

/** 임원 PIN으로 들어온 사람만 부르는 경로. 로그인만 토큰 없이 부른다. */
@RestController
@RequestMapping("/api/v1/admin")
class AdminController(
    private val access: AccessResolver,
    private val adminAuthService: AdminAuthService,
    private val clubService: ClubService,
    private val personService: PersonService,
    private val sessionService: SessionService,
    private val mergeService: PersonMergeService,
) {
    @PostMapping("/login")
    fun login(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestBody request: LoginRequest,
    ): LoginResponse {
        val token = adminAuthService.login(access.club(clubToken), request.pin)
        return LoginResponse(token.token, token.expiresAt.toString(), token.role)
    }

    /** 지금 토큰의 역할과, 기록에 남을 이름. */
    @GetMapping("/me")
    fun me(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
    ): MeResponse {
        val club = admin(clubToken, adminToken)
        return MeResponse(access.requireAdmin(club, adminToken), club.treasurerPinHash != null, access.actor()?.let(PersonDto::of))
    }

    // ── 회차 ──────────────────────────────────────────────────────────────

    @GetMapping("/sessions")
    fun sessions(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
    ): List<SessionDto> = sessionService.list(admin(clubToken, adminToken))

    @PostMapping("/sessions")
    @ResponseStatus(HttpStatus.CREATED)
    fun createSession(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestBody request: SessionRequest,
    ): SessionDto = sessionService.create(admin(clubToken, adminToken), request)

    @PatchMapping("/sessions/{sessionId}")
    fun updateSession(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
        @RequestBody request: SessionRequest,
    ): SessionDto = sessionService.update(admin(clubToken, adminToken), sessionId, request)

    @PostMapping("/sessions/{sessionId}/open")
    fun openSession(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
    ): SessionDto = sessionService.open(admin(clubToken, adminToken), sessionId)

    @PostMapping("/sessions/{sessionId}/close")
    fun closeSession(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
    ): SessionDto = sessionService.close(admin(clubToken, adminToken), sessionId)

    @PostMapping("/sessions/{sessionId}/auto")
    fun autoSession(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
    ): SessionDto = sessionService.auto(admin(clubToken, adminToken), sessionId)

    @DeleteMapping("/sessions/{sessionId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun deleteSession(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
    ) = sessionService.delete(admin(clubToken, adminToken), sessionId)

    // ── 현황 ──────────────────────────────────────────────────────────────

    /**
     * 화면이 3초마다 부른다. 마지막으로 본 버전을 `since`로 보내고, 바뀐 게 없으면 본문 없이 204를 받는다.
     * HTTP ETag 대신 쿼리 파라미터를 쓰는 이유: 중간 프록시가 ETag를 약한 형식으로 바꿔도 영향이 없다.
     */
    @GetMapping("/sessions/{sessionId}/board")
    fun board(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
        @RequestParam(required = false) since: Long?,
    ): ResponseEntity<BoardResponse> {
        val club = admin(clubToken, adminToken)
        if (since != null && sessionService.version(club, sessionId) == since) {
            return ResponseEntity.noContent().build()
        }
        return ResponseEntity.ok(sessionService.board(club, sessionId))
    }

    @PostMapping("/sessions/{sessionId}/attendances")
    fun addAttendance(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
        @RequestBody request: AttendanceRequest,
    ): BoardResponse = sessionService.addAttendance(admin(clubToken, adminToken), sessionId, request)

    @PatchMapping("/sessions/{sessionId}/attendances/{attendanceId}")
    fun updateAttendance(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
        @PathVariable attendanceId: Long,
        @RequestBody request: AttendanceRequest,
    ): BoardResponse = sessionService.updateAttendance(admin(clubToken, adminToken), sessionId, attendanceId, request)

    @DeleteMapping("/sessions/{sessionId}/attendances/{attendanceId}")
    fun cancelAttendance(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
        @PathVariable attendanceId: Long,
    ): BoardResponse = sessionService.cancelAttendance(admin(clubToken, adminToken), sessionId, attendanceId)

    @PutMapping("/sessions/{sessionId}/attendances/{attendanceId}/override")
    fun overrideAmount(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
        @PathVariable attendanceId: Long,
        @RequestBody request: OverrideRequest,
    ): BoardResponse =
        sessionService.overrideAmount(access.admin(clubToken, adminToken, treasurer = true), sessionId, attendanceId, request)

    @DeleteMapping("/sessions/{sessionId}/attendances/{attendanceId}/override")
    fun clearOverride(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
        @PathVariable attendanceId: Long,
    ): BoardResponse = sessionService.clearOverride(access.admin(clubToken, adminToken, treasurer = true), sessionId, attendanceId)

    @GetMapping("/sessions/{sessionId}/events")
    fun events(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable sessionId: Long,
    ): List<EventDto> = sessionService.events(admin(clubToken, adminToken), sessionId)

    // ── 사람 ──────────────────────────────────────────────────────────────

    @GetMapping("/people")
    fun people(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestParam(required = false) q: String?,
    ): List<AdminPersonDto> = sessionService.peopleWithStats(admin(clubToken, adminToken), q)

    @PostMapping("/people")
    @ResponseStatus(HttpStatus.CREATED)
    fun addPerson(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestBody request: PersonRequest,
    ): PersonDto = personService.registerByAdmin(admin(clubToken, adminToken), request)

    @PostMapping("/people/bulk")
    fun addPeople(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestBody request: BulkRequest,
    ): BulkResponse = personService.bulkAdd(admin(clubToken, adminToken), request)

    @PatchMapping("/people/{personId}")
    fun updatePerson(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable personId: Long,
        @RequestBody request: PersonRequest,
    ): PersonDto = personService.update(admin(clubToken, adminToken), personId, request)

    @PostMapping("/people/{personId}/merge")
    fun mergePerson(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable personId: Long,
        @RequestBody request: MergeRequest,
    ): PersonDto = mergeService.merge(admin(clubToken, adminToken), personId, request.intoId)

    // ── 내보내기와 설정 ───────────────────────────────────────────────────

    @GetMapping("/export")
    fun export(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestParam(required = false) from: String?,
        @RequestParam(required = false) to: String?,
    ): ExportResponse = sessionService.export(admin(clubToken, adminToken), from, to)

    @GetMapping("/settings")
    fun settings(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
    ): SettingsResponse = clubService.settings(admin(clubToken, adminToken))

    @PatchMapping("/settings")
    fun updateSettings(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestBody request: SettingsRequest,
    ): SettingsResponse {
        val club = admin(clubToken, adminToken)
        return clubService.updateSettings(club, request, access.requireAdmin(club, adminToken) == AdminRole.TREASURER)
    }

    private fun admin(clubToken: String?, adminToken: String?): Club = access.admin(clubToken, adminToken)
}

data class CreateClubRequest(val name: String, val adminPin: String)

/**
 * 클럽을 처음 만드는 통로. 가입 화면이 없으므로 운영자가 비밀값을 들고 한 번 호출한다.
 * 비밀값을 설정하지 않은 환경에서는 경로 자체가 없는 것처럼 404로 답한다.
 */
@RestController
@RequestMapping("/api/v1/bootstrap")
class BootstrapController(
    @Value("\${ledger.bootstrap-secret:}") private val bootstrapSecret: String,
    private val clubService: ClubService,
) {
    @PostMapping("/clubs")
    @ResponseStatus(HttpStatus.CREATED)
    fun createClub(
        @RequestHeader("X-Bootstrap-Secret", required = false) secret: String?,
        @RequestBody request: CreateClubRequest,
    ): CreatedClub {
        val matches = bootstrapSecret.isNotBlank() && secret != null &&
            MessageDigest.isEqual(bootstrapSecret.toByteArray(), secret.toByteArray())
        if (!matches) throw NotFoundException("찾을 수 없어요.")
        return clubService.create(request.name, request.adminPin)
    }
}
