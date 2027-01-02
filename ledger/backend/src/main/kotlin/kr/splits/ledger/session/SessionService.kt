package kr.splits.ledger.session

import kr.splits.ledger.club.Club
import kr.splits.ledger.common.BadRequestException
import kr.splits.ledger.common.ConflictException
import kr.splits.ledger.common.Kst
import kr.splits.ledger.common.NotFoundException
import kr.splits.ledger.log.EventLogRepository
import kr.splits.ledger.log.EventLogger
import kr.splits.ledger.money.FeeBooks
import kr.splits.ledger.money.MoneyService
import kr.splits.ledger.person.Person
import kr.splits.ledger.person.PersonDto
import kr.splits.ledger.person.PersonRepository
import kr.splits.ledger.person.PersonService
import kr.splits.ledger.person.Source
import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.YearMonth
import java.time.format.DateTimeParseException

/**
 * 회차와 출석.
 *
 * 현황을 바꾸는 동작은 전부 [lock]으로 회차 한 줄을 먼저 잠근다. 시작 시각에 여러 명이 동시에
 * 체크인해도 한 번에 하나씩 반영되고, 같은 사람이 두 번 눌러도 출석은 한 줄이다.
 */
@Service
class SessionService(
    private val sessions: RinkSessionRepository,
    private val attendances: AttendanceRepository,
    private val people: PersonRepository,
    private val personService: PersonService,
    private val eventLogs: EventLogRepository,
    private val events: EventLogger,
    private val feeBooks: FeeBooks,
    private val clock: Clock,
) {
    // ── 참석자 ────────────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    fun today(club: Club, person: Person?): TodayResponse {
        val now = now()
        val session = pickCurrent(sessions.findByClubIdOrderByPlayDateDescStartTimeDesc(club.id), now)
        val mine = if (session != null && person != null) {
            attendances.findBySessionIdAndPersonIdAndActiveKey(session.id, person.id, Attendance.ACTIVE)
        } else {
            null
        }
        val book = feeBooks.of(club)
        val date = session?.playDate ?: now.toLocalDate()
        val prices = book.prices(date)
        val rate = if (session != null && person != null) book.rate(person.id, date) else null
        return TodayResponse(
            session = session?.let { dto(it, now, headcountOf(it.id)) },
            me = person?.let(PersonDto::of),
            attendance = mine?.let { MyAttendanceDto(it.id, it.companions, Kst.iso(it.createdAt)) },
            fee = TodayFeeDto(prices.member, prices.guest, rate?.amount, rate?.kind, mine?.let { book.charge(it, date).amount }),
            serverTime = Kst.iso(now),
        )
    }

    /** 이미 체크인했으면 동반 인원만 고친다. 두 번 눌러도 결과가 같다. */
    @Transactional
    fun checkIn(club: Club, person: Person, sessionId: Long, request: CheckinRequest): TodayResponse {
        val session = lock(club, sessionId)
        requireOpen(session)
        val existing = attendances.findBySessionIdAndPersonIdAndActiveKey(session.id, person.id, Attendance.ACTIVE)
        val companions = validCompanions(request.companions ?: existing?.companions ?: 0)
        if (existing == null) {
            attendances.save(Attendance(session.id, person.id, companions, Source.SELF, createdAt = now()))
            touch(session)
            events.person(person, session.id, "CHECKIN", "체크인${companionText(companions)}")
        } else if (existing.companions != companions) {
            existing.companions = companions
            touch(session)
            events.person(person, session.id, "CHECKIN_UPDATE", "동반 ${companions}명으로 바꿈")
        }
        return today(club, person)
    }

    @Transactional
    fun cancelCheckIn(club: Club, person: Person, sessionId: Long): TodayResponse {
        val session = lock(club, sessionId)
        requireOpen(session)
        attendances.findBySessionIdAndPersonIdAndActiveKey(session.id, person.id, Attendance.ACTIVE)?.let {
            it.cancel(now())
            touch(session)
            events.person(person, session.id, "CHECKIN_CANCEL", "체크인 취소")
        }
        return today(club, person)
    }

    @Transactional(readOnly = true)
    fun history(club: Club, person: Person): HistoryResponse {
        val mine = attendances.findByPersonIdAndActiveKey(person.id, Attendance.ACTIVE)
        val book = feeBooks.of(club)
        val byId = sessions.findAllById(mine.map { it.sessionId }).associateBy { it.id }
        val items = mine.mapNotNull { attendance -> byId[attendance.sessionId]?.let { it to attendance } }
            .filter { (session, _) -> session.clubId == club.id }
            .sortedWith(compareByDescending<Pair<RinkSession, Attendance>> { it.first.playDate }.thenByDescending { it.first.startTime })
            .map { (session, attendance) ->
                HistoryItemDto(
                    session.id,
                    session.playDate.toString(),
                    Kst.hourMinute(session.startTime),
                    session.place,
                    attendance.companions,
                    book.charge(attendance, session.playDate).amount,
                )
            }
        return HistoryResponse(PersonDto.of(person), items)
    }

    // ── 임원: 회차 ────────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    fun list(club: Club): List<SessionDto> {
        val now = now()
        val all = sessions.findByClubIdOrderByPlayDateDescStartTimeDesc(club.id)
        val counts = headcounts(all.map { it.id })
        return all.map { dto(it, now, counts[it.id] ?: 0) }
    }

    @Transactional
    fun create(club: Club, request: SessionRequest): SessionDto {
        val date = parseDate(request.date)
        val time = parseTime(request.startTime)
        requireFree(club, date, time)
        val session = sessions.save(
            RinkSession(club.id, date, time, validPlace(request.place), createdAt = now()),
        )
        events.admin(club.id, session.id, "SESSION_CREATE", "${Kst.sessionLabel(date, time)} 회차를 만들었어요")
        return dto(session, now(), 0)
    }

    @Transactional
    fun update(club: Club, sessionId: Long, request: SessionRequest): SessionDto {
        val session = lock(club, sessionId)
        val date = request.date?.let(::parseDate) ?: session.playDate
        val time = request.startTime?.let(::parseTime) ?: session.startTime
        if (date != session.playDate || time != session.startTime) {
            requireFree(club, date, time)
            session.playDate = date
            session.startTime = time
        }
        // 장소는 빈 글을 보내면 지운다. 보내지 않으면 그대로 둔다.
        request.place?.let { session.place = validPlace(it) }
        touch(session)
        events.admin(club.id, session.id, "SESSION_UPDATE", "${Kst.sessionLabel(date, time)}(으)로 고쳤어요")
        return dto(session, now(), headcountOf(session.id))
    }

    /** 시간과 상관없이 체크인을 받는다. 마감했던 회차를 다시 열 때도 쓴다. */
    @Transactional
    fun open(club: Club, sessionId: Long): SessionDto = changeState(club, sessionId, "SESSION_OPEN", "체크인을 열었어요") {
        it.openedAt = now()
        it.closedAt = null
    }

    @Transactional
    fun close(club: Club, sessionId: Long): SessionDto {
        val headcount = headcountOf(sessionId)
        return changeState(club, sessionId, "SESSION_CLOSE", "${headcount}명으로 마감했어요") {
            it.openedAt = null
            it.closedAt = now()
        }
    }

    /** 직접 연 것과 마감을 풀고 시간에 맡긴다. 변경 기록에는 무엇을 풀었는지 남긴다. */
    @Transactional
    fun auto(club: Club, sessionId: Long): SessionDto {
        val session = lock(club, sessionId)
        val detail = when {
            session.closedAt != null -> "마감을 풀었어요"
            session.openedAt != null -> "직접 연 것을 취소했어요"
            else -> "시간에 맞춰 열고 닫게 했어요"
        }
        session.openedAt = null
        session.closedAt = null
        touch(session)
        events.admin(club.id, session.id, "SESSION_AUTO", detail)
        return dto(session, now(), headcountOf(session.id))
    }

    @Transactional
    fun delete(club: Club, sessionId: Long) {
        val session = lock(club, sessionId)
        if (attendances.existsBySessionIdAndActiveKey(session.id, Attendance.ACTIVE)) {
            throw ConflictException("출석이 있는 회차는 지울 수 없어요. 출석을 먼저 지워 주세요.", "SESSION_HAS_ATTENDANCE")
        }
        // 취소된 출석만 남아 있으면 함께 지운다.
        attendances.deleteBySessionId(session.id)
        sessions.delete(session)
        events.admin(club.id, null, "SESSION_DELETE", "${Kst.sessionLabel(session.playDate, session.startTime)} 회차를 지웠어요")
    }

    // ── 임원: 현황 ────────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    fun version(club: Club, sessionId: Long): Long = find(club, sessionId).boardVersion

    @Transactional(readOnly = true)
    fun board(club: Club, sessionId: Long): BoardResponse = board(find(club, sessionId))

    /** 사람 번호를 주면 그 사람을, 이름을 주면 찾거나 만들어서 넣는다. 이미 있으면 동반 인원만 고친다. */
    @Transactional
    fun addAttendance(club: Club, sessionId: Long, request: AttendanceRequest): BoardResponse {
        val session = lock(club, sessionId)
        val person = when {
            request.personId != null -> personService.get(club, request.personId).also { it.active = true }
            !request.name.isNullOrBlank() -> personService.findOrCreateByAdmin(club, request.name, request.note)
            else -> throw BadRequestException("누구를 넣을지 골라 주세요.")
        }
        val existing = attendances.findBySessionIdAndPersonIdAndActiveKey(session.id, person.id, Attendance.ACTIVE)
        val companions = validCompanions(request.companions ?: existing?.companions ?: 0)
        if (existing == null) {
            attendances.save(Attendance(session.id, person.id, companions, Source.OFFICER, createdAt = now()))
            events.admin(club.id, session.id, "ATTENDANCE_ADD", "${PersonService.label(person)} 출석 넣음${companionText(companions)}")
        } else if (existing.companions != companions) {
            existing.companions = companions
            events.admin(club.id, session.id, "ATTENDANCE_UPDATE", "${PersonService.label(person)} 동반 ${companions}명으로 바꿈")
        }
        touch(session)
        return board(session)
    }

    @Transactional
    fun updateAttendance(club: Club, sessionId: Long, attendanceId: Long, request: AttendanceRequest): BoardResponse {
        val session = lock(club, sessionId)
        val attendance = activeAttendance(session, attendanceId)
        val companions = validCompanions(request.companions ?: attendance.companions)
        if (attendance.companions != companions) {
            attendance.companions = companions
            touch(session)
            events.admin(club.id, session.id, "ATTENDANCE_UPDATE", "${personLabel(attendance.personId)} 동반 ${companions}명으로 바꿈")
        }
        return board(session)
    }

    @Transactional
    fun cancelAttendance(club: Club, sessionId: Long, attendanceId: Long): BoardResponse {
        val session = lock(club, sessionId)
        val attendance = activeAttendance(session, attendanceId)
        attendance.cancel(now())
        touch(session)
        events.admin(club.id, session.id, "ATTENDANCE_CANCEL", "${personLabel(attendance.personId)} 출석 지움")
        return board(session)
    }

    /** 이번 출석만 금액을 따로 정한다. 동반 인원까지 포함한 전부다. */
    @Transactional
    fun overrideAmount(club: Club, sessionId: Long, attendanceId: Long, request: OverrideRequest): BoardResponse {
        val session = lock(club, sessionId)
        val attendance = activeAttendance(session, attendanceId)
        val amount = MoneyService.validAmount(request.amount ?: throw BadRequestException("금액을 적어 주세요."), "이번 출석")
        val reason = MoneyService.validReason(request.reason)
        attendance.overrideAmount = amount
        attendance.overrideReason = reason
        touch(session)
        events.admin(club.id, session.id, "ATTENDANCE_OVERRIDE", "${personLabel(attendance.personId)} 이번만 ${MoneyService.won(amount)} ($reason)")
        return board(session)
    }

    @Transactional
    fun clearOverride(club: Club, sessionId: Long, attendanceId: Long): BoardResponse {
        val session = lock(club, sessionId)
        val attendance = activeAttendance(session, attendanceId)
        if (attendance.overrideAmount != null) {
            attendance.overrideAmount = null
            attendance.overrideReason = null
            touch(session)
            events.admin(club.id, session.id, "ATTENDANCE_OVERRIDE_CLEAR", "${personLabel(attendance.personId)} 금액을 원래대로")
        }
        return board(session)
    }

    @Transactional(readOnly = true)
    fun events(club: Club, sessionId: Long): List<EventDto> {
        val session = find(club, sessionId)
        return eventLogs.findBySessionIdOrderByIdDesc(session.id, PageRequest.of(0, MAX_EVENTS))
            .map { EventDto(Kst.iso(it.createdAt), it.actorName, it.type, it.detail) }
    }

    // ── 임원: 사람 목록과 내보내기 ────────────────────────────────────────

    @Transactional(readOnly = true)
    fun peopleWithStats(club: Club, query: String?): List<AdminPersonDto> {
        val stats = attendances.personStats(club.id).associateBy { it.personId }
        val book = feeBooks.of(club)
        val today = LocalDate.now(clock)
        val found = personService.searchForAdmin(club, query)
        val payers = people.findAllById(found.mapNotNull { it.payerId }.toSet()).associateBy { it.id }
        return found.map { person ->
            val stat = stats[person.id]
            AdminPersonDto(
                person.id,
                person.name,
                person.note,
                person.active,
                stat?.attendCount ?: 0,
                stat?.lastAttendedOn?.toString(),
                book.memberState(person.id, today),
                book.memberUntil(person.id)?.toString(),
                book.exceptionOn(person.id, today)?.amount,
                person.payerId,
                person.payerId?.let { payers[it]?.name },
            )
        }
    }

    /** 기간 안의 회차를 열로, 한 번이라도 온 사람을 줄로 하는 표. 기간을 안 주면 이번 달이다. */
    @Transactional(readOnly = true)
    fun export(club: Club, from: String?, to: String?): ExportResponse {
        val month = YearMonth.from(LocalDate.now(clock))
        val start = from?.let(::parseDate) ?: month.atDay(1)
        val end = to?.let(::parseDate) ?: month.atEndOfMonth()
        if (end.isBefore(start)) throw BadRequestException("기간을 다시 골라 주세요.")
        val now = now()
        val inRange = sessions.findByClubIdAndPlayDateBetweenOrderByPlayDateAscStartTimeAsc(club.id, start, end)
        val rows = attendances.findBySessionIdInAndActiveKey(inRange.map { it.id }, Attendance.ACTIVE)
        val counts = rows.groupBy { it.sessionId }.mapValues { (_, list) -> list.sumOf { it.headcount() } }
        val persons = people.findAllById(rows.map { it.personId }.toSet())
        return ExportResponse(
            sessions = inRange.map { dto(it, now, counts[it.id] ?: 0) },
            rows = persons.sortedWith(compareBy<Person> { it.name }.thenBy { it.id }).map { person ->
                ExportRowDto(
                    person.id,
                    person.name,
                    person.note,
                    rows.filter { it.personId == person.id }.associate { it.sessionId to it.headcount() },
                )
            },
        )
    }

    // ── 안쪽 ──────────────────────────────────────────────────────────────

    fun state(session: RinkSession, now: LocalDateTime): SessionState = when {
        session.closedAt != null -> SessionState.CLOSED
        session.openedAt != null -> SessionState.OPEN
        now.isBefore(session.startsAt().minus(OPEN_BEFORE)) -> SessionState.SCHEDULED
        now.isAfter(session.startsAt().plus(OPEN_AFTER)) -> SessionState.ENDED
        else -> SessionState.OPEN
    }

    /**
     * 참석자에게 보여줄 회차 하나를 고른다.
     * 열린 회차 → 오늘 회차(끝났어도 내 체크인을 볼 수 있게) → 가장 가까운 예정 회차 순이다.
     */
    private fun pickCurrent(all: List<RinkSession>, now: LocalDateTime): RinkSession? {
        fun distance(session: RinkSession) = Duration.between(session.startsAt(), now).abs()
        all.filter { state(it, now) == SessionState.OPEN }.minByOrNull(::distance)?.let { return it }
        all.filter { it.playDate == now.toLocalDate() }.minByOrNull(::distance)?.let { return it }
        return all.filter { state(it, now) == SessionState.SCHEDULED }.minByOrNull { it.startsAt() }
    }

    private fun changeState(club: Club, sessionId: Long, type: String, detail: String, change: (RinkSession) -> Unit): SessionDto {
        val session = lock(club, sessionId)
        change(session)
        touch(session)
        events.admin(club.id, session.id, type, detail)
        return dto(session, now(), headcountOf(session.id))
    }

    private fun board(session: RinkSession): BoardResponse {
        val rows = attendances.findBySessionIdAndActiveKeyOrderByCreatedAtAscIdAsc(session.id, Attendance.ACTIVE)
        val byId = people.findAllById(rows.map { it.personId }).associateBy { it.id }
        val book = feeBooks.of(session.clubId)
        val charges = rows.associate { it.id to book.charge(it, session.playDate) }
        return BoardResponse(
            session = dto(session, now(), rows.sumOf { it.headcount() }),
            version = session.boardVersion,
            attendances = rows.map {
                val person = byId[it.personId]
                val charge = charges.getValue(it.id)
                AttendanceDto(
                    it.id, it.personId, person?.name ?: "알 수 없음", person?.note, it.companions, it.source, Kst.iso(it.createdAt),
                    charge.amount, charge.kind, it.overrideReason,
                )
            },
            expectedTotal = charges.values.sumOf { it.amount },
        )
    }

    private fun dto(session: RinkSession, now: LocalDateTime, headcount: Int) = SessionDto(
        id = session.id,
        date = session.playDate.toString(),
        startTime = Kst.hourMinute(session.startTime),
        place = session.place,
        state = state(session, now),
        openedByOfficer = session.closedAt == null && session.openedAt != null,
        headcount = headcount,
    )

    private fun headcounts(sessionIds: Collection<Long>): Map<Long, Int> =
        if (sessionIds.isEmpty()) emptyMap()
        else attendances.headcounts(sessionIds).associate { it.sessionId to (it.people + it.companions).toInt() }

    private fun headcountOf(sessionId: Long): Int = headcounts(listOf(sessionId))[sessionId] ?: 0

    private fun find(club: Club, sessionId: Long): RinkSession =
        sessions.findById(sessionId).orElse(null)?.takeIf { it.clubId == club.id } ?: throw notFound()

    private fun lock(club: Club, sessionId: Long): RinkSession =
        sessions.lockById(sessionId)?.takeIf { it.clubId == club.id } ?: throw notFound()

    private fun notFound() = NotFoundException("회차를 찾을 수 없어요.", "SESSION_NOT_FOUND")

    private fun touch(session: RinkSession) {
        session.boardVersion += 1
    }

    private fun requireOpen(session: RinkSession) {
        when (state(session, now())) {
            SessionState.OPEN -> Unit
            SessionState.SCHEDULED -> throw ConflictException(
                "아직 체크인 시간이 아니에요. 시작 1시간 전부터 할 수 있어요.",
                "SESSION_NOT_OPEN",
            )
            else -> throw ConflictException("체크인이 끝났어요. 임원에게 말해 주세요.", "SESSION_NOT_OPEN")
        }
    }

    private fun requireFree(club: Club, date: LocalDate, time: LocalTime) {
        if (sessions.existsByClubIdAndPlayDateAndStartTime(club.id, date, time)) {
            throw ConflictException("같은 날짜와 시각의 회차가 이미 있어요.", "SESSION_EXISTS")
        }
    }

    private fun activeAttendance(session: RinkSession, attendanceId: Long): Attendance =
        attendances.findById(attendanceId).orElse(null)
            ?.takeIf { it.sessionId == session.id && it.activeKey == Attendance.ACTIVE }
            ?: throw NotFoundException("이미 지워진 출석이에요. 화면을 새로 고쳐 주세요.", "ATTENDANCE_NOT_FOUND")

    private fun personLabel(personId: Long): String =
        people.findById(personId).map(PersonService::label).orElse("알 수 없음")

    private fun companionText(companions: Int): String = if (companions > 0) " (동반 ${companions}명)" else ""

    private fun validCompanions(companions: Int): Int {
        if (companions !in 0..MAX_COMPANIONS) throw BadRequestException("동반 인원은 0~${MAX_COMPANIONS}명으로 적어 주세요.")
        return companions
    }

    private fun validPlace(raw: String?): String? {
        val place = raw.orEmpty().trim()
        if (place.length > MAX_PLACE) throw BadRequestException("장소는 ${MAX_PLACE}자까지 적을 수 있어요.")
        return place.ifEmpty { null }
    }

    private fun parseDate(raw: String?): LocalDate = try {
        LocalDate.parse(raw.orEmpty().trim())
    } catch (e: DateTimeParseException) {
        throw BadRequestException("날짜를 다시 골라 주세요.")
    }

    private fun parseTime(raw: String?): LocalTime = try {
        LocalTime.parse(raw.orEmpty().trim()).withSecond(0).withNano(0)
    } catch (e: DateTimeParseException) {
        throw BadRequestException("시작 시각을 다시 골라 주세요.")
    }

    private fun now(): LocalDateTime = LocalDateTime.now(clock)

    companion object {
        /** 시작 1시간 전부터 3시간 뒤까지 체크인을 받는다. */
        private val OPEN_BEFORE: Duration = Duration.ofMinutes(60)
        private val OPEN_AFTER: Duration = Duration.ofMinutes(180)
        private const val MAX_COMPANIONS = 9
        private const val MAX_PLACE = 60
        private const val MAX_EVENTS = 100
    }
}
