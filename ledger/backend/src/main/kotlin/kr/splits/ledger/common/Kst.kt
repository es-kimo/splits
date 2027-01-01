package kr.splits.ledger.common

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import java.time.Clock
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** 대관 날짜와 시각은 모두 한국 시간 기준이다. 서버 시간대 설정에 기대지 않는다. */
object Kst {
    val ZONE: ZoneId = ZoneId.of("Asia/Seoul")

    private val HOUR_MINUTE: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    private val WEEKDAYS = mapOf(
        DayOfWeek.MONDAY to "월",
        DayOfWeek.TUESDAY to "화",
        DayOfWeek.WEDNESDAY to "수",
        DayOfWeek.THURSDAY to "목",
        DayOfWeek.FRIDAY to "금",
        DayOfWeek.SATURDAY to "토",
        DayOfWeek.SUNDAY to "일",
    )

    fun iso(dateTime: LocalDateTime): String =
        dateTime.atZone(ZONE).toOffsetDateTime().format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)

    fun hourMinute(time: LocalTime): String = time.format(HOUR_MINUTE)

    /** 장부에 쓰는 날짜 표기. 예: 1월 3일 (일) */
    fun dayLabel(date: LocalDate): String =
        "${date.monthValue}월 ${date.dayOfMonth}일 (${WEEKDAYS.getValue(date.dayOfWeek)})"

    /** 기록에 남길 때 쓰는 짧은 표기. 예: 1/3(일) 10:30 */
    fun sessionLabel(date: LocalDate, time: LocalTime): String =
        "${date.monthValue}/${date.dayOfMonth}(${WEEKDAYS.getValue(date.dayOfWeek)}) ${hourMinute(time)}"
}

@Configuration
class TimeConfig {
    @Bean
    fun clock(): Clock = Clock.system(Kst.ZONE)
}
