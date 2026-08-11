/**
 * Withholding Service
 * Orchestration for TX-03: validate -> source transactions -> build ->
 * persist -> audit, plus the read paths (list / getByPeriod). Pure service
 * layer - no Hono types.
 */

import { v4 as uuidv4 } from "uuid"
import {
  PeriodLockRepository,
  describeMonth,
  isMonthCode,
} from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  getCurrentDateInTimeZone,
  parsePeriodParam,
  resolveFormType,
  assertPeriodEligibleForForm,
  assertPeriodHasEnded,
  normalizeNotes,
} from "../utils/validators"
import { FORM_META } from "../utils/form-meta"
import { WithholdingAgentService } from "./withholding-agent.service"
import { TransactionSourceService } from "./transaction-source.service"
import { Worksheet0619EService } from "./worksheet-0619e.service"
import { Worksheet1601EQService } from "./worksheet-1601eq.service"
import { WithholdingWorksheetRepository } from "./withholding-worksheet.repository"
import { AuditService } from "./audit.service"
import {
  AppError,
  ErrorCode,
  WithholdingBasis,
  WithholdingFormType,
  WithholdingWorksheet,
  WithholdingWorksheetItem,
  WithholdingWorksheetSummaryView,
  PeriodLockSnapshot,
  GenerateWorksheetRequest,
  ListWorksheetsQuery,
  ListWorksheetsResult,
  GetWorksheetResult,
} from "../types"

const MAX_LIST_LIMIT = 100
const DEFAULT_LIST_LIMIT = 50

/** Strip the storage-only PK/SK/GSI1PK/GSI1SK/entityType fields before returning to callers. */
function toWorksheetView(item: WithholdingWorksheetItem): WithholdingWorksheet {
  const {
    PK: _PK,
    SK: _SK,
    GSI1PK: _GSI1PK,
    GSI1SK: _GSI1SK,
    entityType: _entityType,
    ...worksheet
  } = item
  return worksheet
}

/** Trimmed projection for the list endpoint - never atcGroups/payeeSchedule/sourceTransactionIds. */
function toSummaryView(
  item: WithholdingWorksheetItem
): WithholdingWorksheetSummaryView {
  return {
    worksheetId: item.worksheetId,
    formType: item.formType,
    formName: item.formName,
    periodCode: item.periodCode,
    periodScope: item.periodScope,
    periodStart: item.periodStart,
    periodEnd: item.periodEnd,
    year: item.year,
    quarter: item.quarter,
    month: item.month,
    status: item.status,
    revision: item.revision,
    totalTaxBase: item.summary.totalTaxBase,
    totalTaxWithheld: item.summary.totalTaxWithheld,
    transactionCount: item.summary.transactionCount,
    atcCount: item.summary.atcCount,
    dataStability: item.dataStability,
    warningCount: item.warnings.length,
    generatedAt: item.generatedAt,
    generatedBy: item.generatedBy,
  }
}

/** Month-index arithmetic mirroring PeriodService's local helper. */
function addMonths(monthCode: string, delta: number): string {
  const year = Number(monthCode.slice(0, 4))
  const month = Number(monthCode.slice(5, 7))
  const index = year * 12 + (month - 1) + delta
  const newYear = Math.floor(index / 12)
  const newMonth = (index % 12) + 1
  return `${newYear}-${String(newMonth).padStart(2, "0")}`
}

export class WithholdingService {
  static async generate(input: {
    request: GenerateWorksheetRequest
    actor: { userId: string; email: string; role: string }
  }): Promise<WithholdingWorksheet> {
    const { request, actor } = input

    if (!request.period || typeof request.period !== "string") {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "period is required", {
        field: "period",
      })
    }

    // 1-2: V1/V2 format + range, then V3 formType-vs-scope match
    const { requestCode, scope, months } = parsePeriodParam(request.period)
    const formType = resolveFormType(scope, request.formType)

    // 3: V4 - 0619-E is only valid for months 1 and 2 of a quarter
    assertPeriodEligibleForForm(formType, requestCode)

    // 4: periodStart/periodEnd span the whole request (month or quarter)
    const periodStart = describeMonth(months[0]).periodStart
    const periodEnd = describeMonth(months[months.length - 1]).periodEnd

    // 5: V5 - the period must have already ended
    const today = getCurrentDateInTimeZone(config.get("TZ"))
    assertPeriodHasEnded(periodEnd, today, requestCode)

    // 6: V8 basis, V9 notes
    const basis: WithholdingBasis = request.basis ?? "ACCRUAL"
    if (basis !== "ACCRUAL") {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        'basis must be "ACCRUAL"',
        { field: "basis", value: request.basis }
      )
    }
    const notes = normalizeNotes(request.notes)

    // 7: V7 - an existing GENERATED worksheet blocks a non-regenerate request
    const previous = await WithholdingWorksheetRepository.getCurrent(
      formType,
      requestCode
    )
    if (previous && request.regenerate !== true) {
      throw new AppError(
        409,
        ErrorCode.WORKSHEET_ALREADY_EXISTS,
        `A ${formType} worksheet already exists for ${requestCode}`,
        {
          period: requestCode,
          formType,
          worksheetId: previous.worksheetId,
          revision: previous.revision,
          generatedAt: previous.generatedAt,
          hint: "resubmit with regenerate: true",
        }
      )
    }

    // 8: V6 - withholding agent must be configured (AD-8, no fallback)
    const agent = await WithholdingAgentService.get()

    // 9: source transactions for the whole request window
    const { transactions, warnings, sourceCriteria } =
      await TransactionSourceService.collect({
        dateFrom: periodStart,
        dateTo: periodEnd,
        quarterStartMonth: months[0],
      })

    // 10: period locks -> dataStability (AD-7: never assertPeriodOpen here)
    const locksByMonth = await PeriodLockRepository.getManyByCode(months)
    const sourcePeriodLocks: PeriodLockSnapshot[] = months.map((month) => ({
      period: month,
      status: locksByMonth.get(month)?.status ?? "OPEN",
      lockedAt: locksByMonth.get(month)?.lockedAt,
      lockedBy: locksByMonth.get(month)?.lockedBy,
    }))

    // 11: 1601-EQ only - the two monthly 0619-E worksheets, for the credit
    const month0619EWorksheets = new Map<string, WithholdingWorksheetItem>()
    if (formType === "1601EQ") {
      const [month1, month2] = months
      const [worksheet1, worksheet2] = await Promise.all([
        WithholdingWorksheetRepository.getCurrent("0619E", month1),
        WithholdingWorksheetRepository.getCurrent("0619E", month2),
      ])
      if (worksheet1) month0619EWorksheets.set(month1, worksheet1)
      if (worksheet2) month0619EWorksheets.set(month2, worksheet2)
    }

    // 12: build via the form-specific builder
    const built =
      formType === "0619E"
        ? Worksheet0619EService.build({
            periodCode: requestCode,
            transactions,
            warnings,
            agent,
            sourceCriteria,
            sourcePeriodLocks,
            actor: { userId: actor.userId, email: actor.email },
            basis,
          })
        : Worksheet1601EQService.build({
            periodCode: requestCode,
            transactions,
            warnings,
            agent,
            sourceCriteria,
            sourcePeriodLocks,
            monthCodes: months,
            month0619EWorksheets,
            actor: { userId: actor.userId, email: actor.email },
            basis,
          })

    // 13: worksheet identity is the (form, period) pair - a regeneration
    // reuses the previous worksheetId so the audit partition stays contiguous.
    const worksheetId = previous ? previous.worksheetId : uuidv4()

    // 14: persist (repository computes revision/version/createdAt/updatedAt)
    const saved = await WithholdingWorksheetRepository.save(
      { ...built, worksheetId, notes },
      previous
    )

    // 15: audit - awaited but never allowed to fail the request
    const worksheet = toWorksheetView(saved)
    if (previous) {
      await AuditService.logWorksheetRegenerated({
        worksheet,
        previous: toWorksheetView(previous),
        actor,
      }).catch((error) => {
        logger.error(
          "Failed to write worksheet regeneration audit entry",
          error,
          {
            worksheetId,
          }
        )
      })
    } else {
      await AuditService.logWorksheetGenerated({ worksheet, actor }).catch(
        (error) => {
          logger.error(
            "Failed to write worksheet generation audit entry",
            error,
            {
              worksheetId,
            }
          )
        }
      )
    }

    // 16
    logger.info("Withholding tax worksheet generated", {
      formType,
      periodCode: requestCode,
      revision: saved.revision,
      totalTaxWithheld: saved.summary.totalTaxWithheld,
      transactionCount: saved.summary.transactionCount,
      atcCount: saved.summary.atcCount,
      dataStability: saved.dataStability,
    })

    // 17: attach live transactions only when explicitly requested; never persisted
    if (request.includeTransactions === true) {
      worksheet.transactions = transactions
    }

    return worksheet
  }

  static async list(query: ListWorksheetsQuery): Promise<ListWorksheetsResult> {
    const { from, to } = this.resolveWindow(query)
    const limit = Math.min(query.limit ?? DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT)

    const fromDate = `${from}-01`
    const toDate = describeMonth(to).periodEnd

    const items = await WithholdingWorksheetRepository.listByRange(
      fromDate,
      toDate
    )

    let filtered = items
    if (query.formType) {
      filtered = filtered.filter((item) => item.formType === query.formType)
    }
    if (query.status) {
      filtered = filtered.filter((item) => item.status === query.status)
    }

    filtered.sort((a, b) => {
      if (a.periodStart !== b.periodStart) {
        return a.periodStart.localeCompare(b.periodStart)
      }
      return a.formType.localeCompare(b.formType)
    })

    const limited = filtered.slice(0, limit)

    return {
      worksheets: limited.map(toSummaryView),
      range: { from, to },
      count: limited.length,
    }
  }

  static async getByPeriod(input: {
    period: string
    formType?: WithholdingFormType
    revision?: number
    includeTransactions?: boolean
  }): Promise<GetWorksheetResult> {
    const { requestCode, scope, months } = parsePeriodParam(input.period)
    const formType = resolveFormType(scope, input.formType)

    // V3 only - a GET never enforces the month-3 rule for a formType the
    // caller didn't ask for; a never-generated period simply 404s below.
    if (input.formType) {
      assertPeriodEligibleForForm(input.formType, requestCode)
    }

    const item =
      input.revision !== undefined
        ? await WithholdingWorksheetRepository.getRevision(
            formType,
            requestCode,
            input.revision
          )
        : await WithholdingWorksheetRepository.getCurrent(formType, requestCode)

    if (!item) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `No ${FORM_META[formType].formName} worksheet has been generated for ${requestCode}`,
        {
          period: requestCode,
          formType,
          hint: "POST /tax/withholding/generate",
        }
      )
    }

    let worksheet = toWorksheetView(item)

    if (input.includeTransactions === true) {
      // Live re-read over the worksheet's persisted sourceCriteria, not a
      // freshly-derived range - this may differ from the stored aggregate
      // if transactions changed since generation. That difference is
      // diagnostic information, not a bug.
      const { transactions } = await TransactionSourceService.collect({
        dateFrom: item.sourceCriteria.dateFrom,
        dateTo: item.sourceCriteria.dateTo,
        quarterStartMonth: months[0],
      })
      worksheet = { ...worksheet, transactions }
    }

    let related: GetWorksheetResult["related"]
    if (scope === "QUARTER") {
      const [month1, month2] = months
      const [worksheet1, worksheet2] = await Promise.all([
        WithholdingWorksheetRepository.getCurrent("0619E", month1),
        WithholdingWorksheetRepository.getCurrent("0619E", month2),
      ])
      related = {
        monthlyRemittances: [worksheet1, worksheet2]
          .filter((w): w is WithholdingWorksheetItem => w !== null)
          .map(toSummaryView),
      }
    }

    return { worksheet, related }
  }

  /** Same precedence ladder as PeriodService.resolveWindow. */
  private static resolveWindow(query: ListWorksheetsQuery): {
    from: string
    to: string
  } {
    let from: string
    let to: string

    if (query.from && query.to) {
      if (!isMonthCode(query.from) || !isMonthCode(query.to)) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "from/to must be valid month codes (YYYY-MM)",
          { field: "from" }
        )
      }
      if (query.from > query.to) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "from must not be after to",
          { field: "from" }
        )
      }
      from = query.from
      to = query.to
    } else if (query.year) {
      from = `${query.year}-01`
      to = `${query.year}-12`
    } else if (query.from) {
      if (!isMonthCode(query.from)) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "from must be a valid month code (YYYY-MM)",
          { field: "from" }
        )
      }
      from = query.from
      to = addMonths(query.from, 11)
    } else if (query.to) {
      if (!isMonthCode(query.to)) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "to must be a valid month code (YYYY-MM)",
          { field: "to" }
        )
      }
      to = query.to
      from = addMonths(query.to, -11)
    } else {
      const currentYear = getCurrentDateInTimeZone(config.get("TZ")).slice(0, 4)
      from = `${currentYear}-01`
      to = `${currentYear}-12`
    }

    return { from, to }
  }
}
