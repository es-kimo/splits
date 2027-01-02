package kr.splits.ledger.session

import kr.splits.ledger.money.MemberState
import kr.splits.ledger.money.RateKind
import kr.splits.ledger.person.PersonDto

data class SessionDto(
    val id: Long,
    /** 2027-01-03 */
    val date: String,
    /** 10:30 */
    val startTime: String,
    val place: String?,
    val state: SessionState,
    /** 임원이 직접 열어 두었다. 시간과 상관없이 마감할 때까지 열려 있다. */
    val openedByOfficer: Boolean,
    /** 동반 인원을 더한 수. */
    val headcount: Int,
)

data class MyAttendanceDto(val id: Long, val companions: Int, val checkedInAt: String)

/** 체크인 화면에 보여줄 요금. 미납이나 잔액은 여기에 넣지 않는다(이름만 고르면 남의 것을 볼 수 있다). */
data class TodayFeeDto(
    val memberPrice: Int,
    val guestPrice: Int,
    /** 내 한 사람 몫. 동반 인원은 한 명당 비회원가를 더한다. */
    val rate: Int?,
    val rateKind: RateKind?,
    /** 체크인했으면 그 출석에 매겨진 금액. */
    val amount: Int?,
)

data class TodayResponse(
    /** 열린 회차, 없으면 오늘 회차, 그것도 없으면 가장 가까운 예정 회차. */
    val session: SessionDto?,
    val me: PersonDto?,
    val attendance: MyAttendanceDto?,
    val fee: TodayFeeDto,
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
    /** 이 출석에 매겨진 금액. 동반 인원을 포함한다. */
    val amount: Int,
    val rateKind: RateKind,
    val overrideReason: String?,
)

data class BoardResponse(
    val session: SessionDto,
    val version: Long,
    val attendances: List<AttendanceDto>,
    /** 이 회차에 받아야 할 합계. */
    val expectedTotal: Int,
)

data class HistoryItemDto(
    val sessionId: Long,
    val date: String,
    val startTime: String,
    val place: String?,
    val companions: Int,
    val amount: Int,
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
    val memberState: MemberState,
    val memberUntil: String?,
    /** 오늘 걸려 있는 예외 금액. */
    val exceptionAmount: Int?,
    val payerId: Long?,
    val payerName: String?,
)

data class OverrideRequest(val amount: Int? = null, val reason: String? = null)

data class ExportRowDto(
    val personId: Long,
    val name: String,
    val note: String?,
    /** 회차 번호 → 동반 포함 인원. 오지 않은 회차는 없다. */
    val marks: Map<Long, Int>,
)

data class ExportResponse(val sessions: List<SessionDto>, val rows: List<ExportRowDto>)

data class MergeRequest(val intoId: Long)
