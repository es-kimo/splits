package kr.splits.ledger.person

import kr.splits.ledger.club.Club
import kr.splits.ledger.common.BadRequestException
import kr.splits.ledger.common.ConflictException
import kr.splits.ledger.common.NotFoundException
import kr.splits.ledger.common.TooManyRequestsException
import kr.splits.ledger.log.EventLogger
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Pageable
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime

data class PersonDto(val id: Long, val name: String, val note: String?) {
    companion object {
        fun of(person: Person) = PersonDto(person.id, person.name, person.note)
    }
}

data class PersonRequest(val name: String? = null, val note: String? = null, val active: Boolean? = null)

data class BulkRequest(val names: List<String> = emptyList())

data class BulkResponse(val created: Int, val skipped: List<String>)

@Service
class PersonService(
    private val people: PersonRepository,
    private val events: EventLogger,
    private val clock: Clock,
) {
    /**
     * 참석자가 자기 이름을 찾는다. 두 글자 이상 쳐야 결과를 준다.
     * 링크만 가진 사람이 명단 전체를 훑지 못하게 하는 장치다.
     */
    @Transactional(readOnly = true)
    fun searchForParticipant(club: Club, query: String?): List<PersonDto> {
        val key = searchKey(query)
        if (key.length < MIN_QUERY) {
            throw BadRequestException("이름을 두 글자 이상 적어 주세요.", "QUERY_TOO_SHORT")
        }
        return people.search(club.id, key, activeOnly = true, PageRequest.of(0, MAX_RESULTS)).map(PersonDto::of)
    }

    /** 임원용. 검색어가 없으면 전체, 쓰지 않는 사람도 함께 준다. */
    @Transactional(readOnly = true)
    fun searchForAdmin(club: Club, query: String?): List<Person> =
        people.search(club.id, searchKey(query), activeOnly = false, Pageable.unpaged())

    /** 참석자가 "처음 왔어요"로 자기를 등록한다. */
    @Transactional
    fun registerSelf(club: Club, request: PersonRequest): PersonDto {
        val startOfDay = LocalDate.now(clock).atStartOfDay()
        if (people.countByClubIdAndCreatedByAndCreatedAtGreaterThanEqual(club.id, Source.SELF, startOfDay) >= DAILY_SELF_LIMIT) {
            throw TooManyRequestsException("오늘은 새 이름을 더 등록할 수 없어요. 임원에게 말해 주세요.", "REGISTER_LIMIT")
        }
        val person = create(club, request.name, request.note, Source.SELF)
        events.person(person, null, "PERSON_REGISTER", "${label(person)} 등록")
        return PersonDto.of(person)
    }

    @Transactional
    fun registerByAdmin(club: Club, request: PersonRequest): PersonDto {
        val person = create(club, request.name, request.note, Source.OFFICER)
        events.admin(club.id, null, "PERSON_ADD", "${label(person)} 추가")
        return PersonDto.of(person)
    }

    /**
     * 임원이 현황 화면에서 이름을 쳐서 넣을 때 쓴다.
     * 이름과 메모가 같은 사람이 있으면 그 사람을 쓰고(쓰지 않는 사람이면 다시 살린다), 없으면 만든다.
     */
    @Transactional
    fun findOrCreateByAdmin(club: Club, rawName: String?, rawNote: String?): Person {
        val name = normalizeName(rawName)
        val note = normalizeNote(rawNote)
        val existing = sameNameAndNote(club, name, note)
        if (existing != null) {
            if (!existing.active) existing.active = true
            return existing
        }
        return people.save(newPerson(club, name, note, Source.OFFICER))
    }

    /** 한 줄에 이름 하나. 이미 있는 이름(메모 없는 사람)과 같은 줄이 또 나오면 건너뛴다. */
    @Transactional
    fun bulkAdd(club: Club, request: BulkRequest): BulkResponse {
        if (request.names.size > MAX_BULK) throw BadRequestException("한 번에 ${MAX_BULK}명까지 넣을 수 있어요.")
        val skipped = mutableListOf<String>()
        val seen = mutableSetOf<String>()
        var created = 0
        for (raw in request.names) {
            if (raw.isBlank()) continue
            val name = try {
                normalizeName(raw)
            } catch (e: BadRequestException) {
                skipped.add(raw.trim().take(MAX_NAME))
                continue
            }
            val key = nameKey(name)
            if (!seen.add(key) || people.findByClubIdAndNameKeyAndMergedIntoIdIsNull(club.id, key).isNotEmpty()) {
                skipped.add(name)
                continue
            }
            people.save(newPerson(club, name, null, Source.OFFICER))
            created++
        }
        if (created > 0) events.admin(club.id, null, "PERSON_BULK", "${created}명을 한꺼번에 추가")
        return BulkResponse(created, skipped)
    }

    @Transactional
    fun update(club: Club, personId: Long, request: PersonRequest): PersonDto {
        val person = get(club, personId)
        val before = label(person)
        val name = request.name?.let(::normalizeName) ?: person.name
        // 메모는 빈 글을 보내면 지운다. 보내지 않으면 그대로 둔다.
        val note = if (request.note != null) normalizeNote(request.note) else person.note
        if (name != person.name || note != person.note) {
            val clash = sameNameAndNote(club, name, note)
            if (clash != null && clash.id != person.id) throw existsException()
            person.name = name
            person.nameKey = nameKey(name)
            person.note = note
        }
        request.active?.let { person.active = it }
        events.admin(club.id, null, "PERSON_UPDATE", "$before → ${label(person)}${if (person.active) "" else " (쓰지 않음)"}")
        return PersonDto.of(person)
    }

    fun get(club: Club, personId: Long): Person {
        val person = people.findById(personId).orElse(null)
        if (person == null || person.clubId != club.id || person.mergedIntoId != null) {
            throw NotFoundException("사람을 찾을 수 없어요.", "PERSON_NOT_FOUND")
        }
        return person
    }

    private fun create(club: Club, rawName: String?, rawNote: String?, by: String): Person {
        val name = normalizeName(rawName)
        val note = normalizeNote(rawNote)
        if (sameNameAndNote(club, name, note) != null) throw existsException()
        return people.save(newPerson(club, name, note, by))
    }

    private fun newPerson(club: Club, name: String, note: String?, by: String) = Person(
        clubId = club.id,
        name = name,
        nameKey = nameKey(name),
        note = note,
        createdBy = by,
        createdAt = LocalDateTime.now(clock),
    )

    private fun sameNameAndNote(club: Club, name: String, note: String?): Person? =
        people.findByClubIdAndNameKeyAndMergedIntoIdIsNull(club.id, nameKey(name))
            .firstOrNull { noteKey(it.note) == noteKey(note) }

    private fun existsException() = ConflictException(
        "같은 이름이 이미 있어요. 본인이면 목록에서 골라 주세요. 다른 분이면 소속이나 별명을 함께 적어 주세요.",
        "PERSON_EXISTS",
    )

    companion object {
        private const val MIN_QUERY = 2
        private const val MAX_RESULTS = 20
        private const val MAX_NAME = 40
        private const val MAX_NOTE = 60
        private const val MAX_BULK = 500
        private const val DAILY_SELF_LIMIT = 100
        private val SPACES = Regex("\\s+")
        private val LIKE_WILDCARDS = Regex("[%_\\\\]")

        fun label(person: Person): String = person.note?.let { "${person.name}($it)" } ?: person.name

        fun normalizeName(raw: String?): String {
            val name = raw.orEmpty().trim().replace(SPACES, " ")
            if (name.isEmpty() || name.length > MAX_NAME) throw BadRequestException("이름은 1~${MAX_NAME}자로 적어 주세요.")
            return name
        }

        fun normalizeNote(raw: String?): String? {
            val note = raw.orEmpty().trim().replace(SPACES, " ")
            if (note.length > MAX_NOTE) throw BadRequestException("메모는 ${MAX_NOTE}자까지 적을 수 있어요.")
            return note.ifEmpty { null }
        }

        fun nameKey(name: String): String = name.replace(SPACES, "").lowercase()

        private fun noteKey(note: String?): String = note.orEmpty().replace(SPACES, "").lowercase()

        /** LIKE에 그대로 들어가므로 와일드카드 글자는 뺀다. */
        private fun searchKey(query: String?): String = nameKey(query.orEmpty()).replace(LIKE_WILDCARDS, "")
    }
}
