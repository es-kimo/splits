package kr.splits.ledger.session

import kr.splits.ledger.person.PersonDto

data class SessionDto(
    val id: Long,
    /** 2027-01-03 */
    val date: String,
    /** 10:30 */
    val startTime: String,
    val place: String?,
    val state: SessionState,
    /** 동반 인원을 더한 수. */
    val headcount: Int,
)

data class MyAttendanceDto(val id: Long, val companions: Int, val checkedInAt: String)

data class TodayResponse(
    /** 열린 회차, 없으면 오늘 회차, 그것도 없으면 가장 가까운 예정 회차. */
    val session: SessionDto?,
    val me: PersonDto?,
    val attendance: MyAttendanceDto?,
    val serverTime: String,
)

data class AttendanceDto(
    val id: Long,
    val personId: Long,
    val name: String,
    val note: String?,
    val companions: Int,
    val source: String,
    val checkedInAt: String,
)

data class BoardResponse(
    val session: SessionDto,
    val version: Long,
    val attendances: List<AttendanceDto>,
)

data class HistoryItemDto(
    val sessionId: Long,
    val date: String,
    val startTime: String,
    val place: String?,
    val companions: Int,
)

data class HistoryResponse(val me: PersonDto, val items: List<HistoryItemDto>)

data class CheckinRequest(val companions: Int? = null)

data class SessionRequest(val date: String? = null, val startTime: String? = null, val place: String? = null)

data class AttendanceRequest(
    val personId: Long? = null,
    val name: String? = null,
    val note: String? = null,
    val companions: Int? = null,
)

data class EventDto(val at: String, val actor: String, val type: String, val detail: String)

data class AdminPersonDto(
    val id: Long,
    val name: String,
    val note: String?,
    val active: Boolean,
    val attendCount: Long,
    val lastAttendedOn: String?,
)

data class ExportRowDto(
    val personId: Long,
    val name: String,
    val note: String?,
    /** 회차 번호 → 동반 포함 인원. 오지 않은 회차는 없다. */
    val marks: Map<Long, Int>,
)

data class ExportResponse(val sessions: List<SessionDto>, val rows: List<ExportRowDto>)

data class MergeRequest(val intoId: Long)
