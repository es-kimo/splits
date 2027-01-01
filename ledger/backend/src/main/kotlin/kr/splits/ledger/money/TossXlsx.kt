package kr.splits.ledger.money

import kr.splits.ledger.common.BadRequestException
import org.w3c.dom.Element
import org.w3c.dom.Node
import java.io.ByteArrayInputStream
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.zip.ZipInputStream
import javax.xml.XMLConstants
import javax.xml.parsers.DocumentBuilderFactory

/** 통장 파일의 거래 한 줄. */
data class BankRow(
    val at: LocalDateTime,
    val summary: String,
    /** 입금은 양수, 출금은 음수. */
    val amount: Int,
    val balanceAfter: Long?,
    val bank: String?,
    val memo: String?,
)

/**
 * 토스뱅크 "거래내역" 엑셀을 읽는다.
 *
 * xlsx는 XML 몇 개를 zip으로 묶은 것이다. 필요한 것은 첫 시트의 칸 값뿐이라 엑셀 라이브러리를 들이지 않고 직접 읽는다.
 * 머리줄("거래 일시", "적요", "거래 금액" …)을 찾아 그 아래 줄을 거래로 본다. 열 순서는 머리줄의 이름으로 정한다.
 */
object TossXlsx {
    private const val MAX_ENTRY_BYTES = 8 * 1024 * 1024
    private const val MAX_ROWS = 20_000
    private val TIME_FORMATS = listOf(
        DateTimeFormatter.ofPattern("yyyy.MM.dd HH:mm:ss"),
        DateTimeFormatter.ofPattern("yyyy.MM.dd HH:mm"),
        DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"),
        DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"),
    )

    fun parse(bytes: ByteArray): List<BankRow> {
        val parts = try {
            unzip(bytes)
        } catch (e: Exception) {
            throw invalid("엑셀 파일(.xlsx)이 아니에요.")
        }
        val sheetName = parts.keys.filter { it.startsWith("xl/worksheets/sheet") && it.endsWith(".xml") }.minOrNull()
            ?: throw invalid("엑셀 파일에서 시트를 찾지 못했어요.")
        val strings = parts["xl/sharedStrings.xml"]?.let(::sharedStrings).orEmpty()
        val rows = sheetRows(parts.getValue(sheetName), strings)

        val headerIndex = rows.indexOfFirst { row -> row.values.any { it.key() == "거래일시" } && row.values.any { it.key() == "거래금액" } }
        if (headerIndex < 0) throw invalid("토스뱅크 거래내역 파일이 아닌 것 같아요. \"거래 일시\"와 \"거래 금액\" 칸을 찾지 못했어요.")
        val columns = rows[headerIndex].entries.associate { it.value.key() to it.key }
        fun cell(row: Map<Int, String>, name: String): String? = columns[name]?.let { row[it] }?.trim()?.ifEmpty { null }

        return rows.drop(headerIndex + 1).mapNotNull { row ->
            val time = cell(row, "거래일시") ?: return@mapNotNull null
            val amount = cell(row, "거래금액")?.let(::number) ?: throw invalid("거래 금액을 읽지 못한 줄이 있어요. ($time)")
            if (amount !in Int.MIN_VALUE..Int.MAX_VALUE) throw invalid("거래 금액이 너무 커요. ($time)")
            // 파일에 따라 금액에 부호가 없을 수 있다. 그때는 "거래 유형"을 따른다.
            val signed = if (cell(row, "거래유형") == "출금" && amount > 0) -amount else amount
            BankRow(
                at = parseTime(time),
                summary = cell(row, "적요").orEmpty(),
                amount = signed.toInt(),
                balanceAfter = cell(row, "거래후잔액")?.let(::number),
                bank = cell(row, "거래기관"),
                memo = cell(row, "메모"),
            )
        }
    }

    private fun String.key(): String = replace(Regex("\\s+"), "")

    private fun number(raw: String): Long? = raw.replace(",", "").replace("원", "").trim().toBigDecimalOrNull()?.toLong()

    private fun parseTime(raw: String): LocalDateTime {
        for (format in TIME_FORMATS) {
            try {
                return LocalDateTime.parse(raw, format)
            } catch (e: DateTimeParseException) {
                // 다음 형식을 본다.
            }
        }
        throw invalid("거래 일시를 읽지 못했어요. ($raw)")
    }

    private fun unzip(bytes: ByteArray): Map<String, ByteArray> {
        val parts = mutableMapOf<String, ByteArray>()
        ZipInputStream(ByteArrayInputStream(bytes)).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                val wanted = entry.name == "xl/sharedStrings.xml" || entry.name.startsWith("xl/worksheets/sheet")
                if (!wanted) continue
                // 압축을 풀면 터무니없이 커지는 파일을 막는다.
                val data = zip.readNBytes(MAX_ENTRY_BYTES + 1)
                if (data.size > MAX_ENTRY_BYTES) throw IllegalArgumentException("too large")
                parts[entry.name] = data
            }
        }
        if (parts.isEmpty()) throw IllegalArgumentException("not xlsx")
        return parts
    }

    private fun document(bytes: ByteArray) = DocumentBuilderFactory.newInstance().apply {
        // 파일 안에서 바깥 자원을 끌어오지 못하게 한다.
        setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
        setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true)
        isXIncludeAware = false
        isExpandEntityReferences = false
    }.newDocumentBuilder().parse(ByteArrayInputStream(bytes))

    private fun sharedStrings(bytes: ByteArray): List<String> {
        val items = document(bytes).documentElement.getElementsByTagName("si")
        return (0 until items.length).map { text(items.item(it) as Element) }
    }

    /** 칸 하나의 글. 서식이 섞인 글은 조각(`<t>`)이 여럿이라 이어 붙인다. 읽는 법 표기(`<rPh>`)는 뺀다. */
    private fun text(element: Element): String {
        val out = StringBuilder()
        fun walk(node: Node) {
            if (node is Element && node.tagName == "rPh") return
            if (node is Element && node.tagName == "t") out.append(node.textContent)
            var child = node.firstChild
            while (child != null) {
                walk(child)
                child = child.nextSibling
            }
        }
        walk(element)
        return out.toString()
    }

    /** 줄마다 열 번호(0부터) → 글. */
    private fun sheetRows(bytes: ByteArray, strings: List<String>): List<Map<Int, String>> {
        val rows = document(bytes).documentElement.getElementsByTagName("row")
        if (rows.length > MAX_ROWS) throw invalid("거래가 너무 많아요. 기간을 나눠서 올려 주세요.")
        return (0 until rows.length).map { index ->
            val cells = (rows.item(index) as Element).getElementsByTagName("c")
            val row = mutableMapOf<Int, String>()
            for (i in 0 until cells.length) {
                val cell = cells.item(i) as Element
                val value = when (cell.getAttribute("t")) {
                    "s" -> cell.firstChildText("v")?.toIntOrNull()?.let(strings::getOrNull)
                    "inlineStr" -> (cell.getElementsByTagName("is").item(0) as? Element)?.let(::text)
                    else -> cell.firstChildText("v")
                }
                if (!value.isNullOrEmpty()) row[column(cell.getAttribute("r"), i)] = value
            }
            row
        }
    }

    private fun Element.firstChildText(tag: String): String? = getElementsByTagName(tag).item(0)?.textContent

    /** "C12" → 2. 위치가 없으면 줄 안의 순서를 쓴다. */
    private fun column(reference: String, fallback: Int): Int {
        val letters = reference.takeWhile { it.isLetter() }
        if (letters.isEmpty()) return fallback
        return letters.fold(0) { acc, c -> acc * 26 + (c.uppercaseChar() - 'A' + 1) } - 1
    }

    private fun invalid(message: String) = BadRequestException(message, "BANK_FILE_INVALID")
}
