package kr.splits.ledger.money

import com.fasterxml.jackson.databind.JsonNode
import kr.splits.ledger.club.AccessResolver
import kr.splits.ledger.common.BadRequestException
import org.springframework.http.HttpStatus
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
import org.springframework.web.multipart.MultipartFile

/**
 * 돈에 관한 경로. 보는 것은 임원 모두, 바꾸는 것은 총무만 한다.
 * 손으로 찍는 입금 확인만 예외로 임원 모두가 한다(통장 파일은 계좌 주인만 뽑을 수 있어서다).
 */
@RestController
@RequestMapping("/api/v1/admin")
class MoneyController(
    private val access: AccessResolver,
    private val money: MoneyService,
    private val ledger: LedgerService,
    private val bank: BankService,
) {
    // ── 한 사람의 돈 설정 ─────────────────────────────────────────────────

    @GetMapping("/people/{personId}/money")
    fun personMoney(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable personId: Long,
    ): PersonMoneyResponse = money.personMoney(access.admin(clubToken, adminToken), personId)

    @PostMapping("/people/{personId}/memberships")
    fun addMembership(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable personId: Long,
        @RequestBody request: MembershipRequest,
    ): PersonMoneyResponse = money.addMembership(access.admin(clubToken, adminToken, treasurer = true), personId, request)

    @PatchMapping("/memberships/{membershipId}")
    fun updateMembership(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable membershipId: Long,
        @RequestBody request: MembershipRequest,
    ): PersonMoneyResponse = money.updateMembership(access.admin(clubToken, adminToken, treasurer = true), membershipId, request)

    @PostMapping("/memberships/{membershipId}/close")
    fun closeMembership(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable membershipId: Long,
    ): PersonMoneyResponse = money.closeMembership(access.admin(clubToken, adminToken, treasurer = true), membershipId)

    @DeleteMapping("/memberships/{membershipId}")
    fun deleteMembership(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable membershipId: Long,
    ): PersonMoneyResponse = money.deleteMembership(access.admin(clubToken, adminToken, treasurer = true), membershipId)

    @PostMapping("/people/{personId}/exceptions")
    fun addException(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable personId: Long,
        @RequestBody body: JsonNode,
    ): PersonMoneyResponse = money.addException(access.admin(clubToken, adminToken, treasurer = true), personId, body)

    @PatchMapping("/exceptions/{exceptionId}")
    fun updateException(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable exceptionId: Long,
        @RequestBody body: JsonNode,
    ): PersonMoneyResponse = money.updateException(access.admin(clubToken, adminToken, treasurer = true), exceptionId, body)

    @DeleteMapping("/exceptions/{exceptionId}")
    fun deleteException(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable exceptionId: Long,
    ): PersonMoneyResponse = money.deleteException(access.admin(clubToken, adminToken, treasurer = true), exceptionId)

    @PutMapping("/people/{personId}/payer")
    fun setPayer(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable personId: Long,
        @RequestBody request: PayerRequest,
    ): PersonMoneyResponse = money.setPayer(access.admin(clubToken, adminToken, treasurer = true), personId, request)

    // ── 장부 ──────────────────────────────────────────────────────────────

    @GetMapping("/ledger/accounts")
    fun accounts(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestParam(required = false) filter: String?,
    ): LedgerAccountsResponse = ledger.accounts(access.admin(clubToken, adminToken), filter)

    @GetMapping("/ledger/accounts/{personId}")
    fun statement(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable personId: Long,
    ): LedgerStatementResponse = ledger.statement(access.admin(clubToken, adminToken), personId)

    @PostMapping("/people/{personId}/adjustments")
    fun addAdjustment(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable personId: Long,
        @RequestBody request: AdjustmentRequest,
    ): LedgerStatementResponse = money.addAdjustment(access.admin(clubToken, adminToken, treasurer = true), personId, request)

    @DeleteMapping("/adjustments/{adjustmentId}")
    fun deleteAdjustment(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable adjustmentId: Long,
    ): LedgerStatementResponse = money.deleteAdjustment(access.admin(clubToken, adminToken, treasurer = true), adjustmentId)

    // ── 통장 ──────────────────────────────────────────────────────────────

    @PostMapping("/bank/import")
    fun importBank(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestParam("file", required = false) file: MultipartFile?,
    ): BankImportResponse {
        val club = access.admin(clubToken, adminToken, treasurer = true)
        if (file == null || file.isEmpty) throw BadRequestException("파일을 골라 주세요.", "BANK_FILE_INVALID")
        return bank.import(club, file.bytes)
    }

    @GetMapping("/bank/tx")
    fun bankTxs(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestParam(required = false) status: String?,
        @RequestParam(required = false) month: String?,
    ): List<BankTxDto> = bank.list(access.admin(clubToken, adminToken, treasurer = true), status, month)

    @PatchMapping("/bank/tx/{txId}")
    fun resolveTx(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable txId: Long,
        @RequestBody body: JsonNode,
    ): BankTxDto = bank.resolve(access.admin(clubToken, adminToken, treasurer = true), txId, body)

    @PostMapping("/bank/manual")
    @ResponseStatus(HttpStatus.CREATED)
    fun addManual(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestBody request: ManualRequest,
    ): BankTxDto = bank.addManual(access.admin(clubToken, adminToken), request)

    @DeleteMapping("/bank/tx/{txId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun deleteManual(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @PathVariable txId: Long,
    ) = bank.deleteManual(access.admin(clubToken, adminToken), txId)

    @GetMapping("/bank/summary")
    fun bankSummary(
        @RequestHeader(AccessResolver.CLUB_TOKEN, required = false) clubToken: String?,
        @RequestHeader(AccessResolver.ADMIN_TOKEN, required = false) adminToken: String?,
        @RequestParam(required = false) month: String?,
    ): BankSummaryResponse = bank.summary(access.admin(clubToken, adminToken, treasurer = true), month)
}
