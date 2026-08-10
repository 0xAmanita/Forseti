/**
 * Period Service
 * DynamoDB access for accounting-period lock/unlock/list, stored in the
 * shared single-table ph-tax-table. Pure service layer - no Hono types.
 */

import {
  DynamoDBClient,
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  UpdateCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb"
import {
  PeriodLockRepository,
  buildPeriodPK,
  describeMonth,
  monthRange,
  isMonthCode,
  PERIOD_SK,
  PERIOD_GSI1PK,
  PERIOD_ENTITY_TYPE,
} from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  getCurrentDateInTimeZone,
  getCurrentTimestamp,
} from "../utils/validators"
import { AuditService } from "./audit.service"
import {
  AppError,
  ErrorCode,
  AccountingPeriodRecord,
  LockScope,
  PeriodView,
  QuarterRollup,
  ListPeriodsQuery,
  ListPeriodsResult,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})
const APP_TABLE = config.get("APP_TABLE")

const MAX_LIST_MONTHS = 120

export interface LockPeriodInput {
  requestCode: string
  scope: LockScope
  months: string[]
  reason?: string
  actor: { userId: string; email: string; role: string }
}

export interface UnlockPeriodInput {
  requestCode: string
  scope: LockScope
  months: string[]
  reason: string
  actor: { userId: string; email: string; role: string }
}

/** Strip the storage-only PK/SK/GSI1PK/GSI1SK/entityType fields before returning to callers. */
function toPeriodView(record: AccountingPeriodRecord): PeriodView {
  return {
    period: record.period,
    year: record.year,
    month: record.month,
    quarter: record.quarter,
    periodStart: record.periodStart,
    periodEnd: record.periodEnd,
    status: record.status,
    version: record.version,
    ...(record.lockedAt ? { lockedAt: record.lockedAt } : {}),
    ...(record.lockedBy ? { lockedBy: record.lockedBy } : {}),
    ...(record.lockedByEmail ? { lockedByEmail: record.lockedByEmail } : {}),
    ...(record.lockReason ? { lockReason: record.lockReason } : {}),
    ...(record.lockScope ? { lockScope: record.lockScope } : {}),
    ...(record.lockRequestCode
      ? { lockRequestCode: record.lockRequestCode }
      : {}),
    ...(record.unlockedAt ? { unlockedAt: record.unlockedAt } : {}),
    ...(record.unlockedBy ? { unlockedBy: record.unlockedBy } : {}),
    ...(record.unlockedByEmail
      ? { unlockedByEmail: record.unlockedByEmail }
      : {}),
    ...(record.unlockReason ? { unlockReason: record.unlockReason } : {}),
    lockCount: record.lockCount,
    unlockCount: record.unlockCount,
    ...(record.createdAt ? { createdAt: record.createdAt } : {}),
    ...(record.updatedAt ? { updatedAt: record.updatedAt } : {}),
  }
}

/** AD-5: absence of an item means OPEN. */
function synthesizeOpenView(monthCode: string): PeriodView {
  const described = describeMonth(monthCode)
  return {
    period: monthCode,
    ...described,
    status: "OPEN",
    version: 0,
    lockCount: 0,
    unlockCount: 0,
  }
}

function sortByPeriod(views: PeriodView[]): PeriodView[] {
  return [...views].sort((a, b) => a.period.localeCompare(b.period))
}

function pluralIsAre(count: number): string {
  return count === 1 ? "is" : "are"
}

/** Month index arithmetic shared with @ph-tax/shared's monthRange. */
function addMonths(monthCode: string, delta: number): string {
  const year = Number(monthCode.slice(0, 4))
  const month = Number(monthCode.slice(5, 7))
  const index = year * 12 + (month - 1) + delta
  const newYear = Math.floor(index / 12)
  const newMonth = (index % 12) + 1
  return `${newYear}-${String(newMonth).padStart(2, "0")}`
}

function extractConflictingPeriods(
  error: TransactionCanceledException,
  months: string[]
): string[] {
  return (error.CancellationReasons || [])
    .map((reason, index) =>
      reason?.Code === "ConditionalCheckFailed" ? months[index] : null
    )
    .filter((code): code is string => code !== null)
}

/**
 * Build the per-month lock Update. Reserved-word attributes (status, year,
 * month, period, version) are always aliased. A supplied reason is SET; an
 * absent one is REMOVEd so a stale reason from a previous lock cycle can
 * never silently attach to a new, reasonless lock.
 */
function buildLockUpdate(
  monthCode: string,
  input: LockPeriodInput,
  now: string
) {
  const described = describeMonth(monthCode)
  const hasReason = !!input.reason

  const updateExpression =
    "SET #status = :locked, GSI1PK = :gsi1pk, GSI1SK = :gsi1sk, " +
    "entityType = :entityType, #period = :period, #year = :year, " +
    "#month = :month, #quarter = :quarter, periodStart = :periodStart, " +
    "periodEnd = :periodEnd, lockedAt = :now, lockedBy = :actorId, " +
    "lockedByEmail = :actorEmail, lockScope = :scope, " +
    "lockRequestCode = :requestCode, updatedAt = :now, " +
    "createdAt = if_not_exists(createdAt, :now), " +
    "#version = if_not_exists(#version, :zero) + :one, " +
    "lockCount = if_not_exists(lockCount, :zero) + :one, " +
    "unlockCount = if_not_exists(unlockCount, :zero)" +
    (hasReason ? ", lockReason = :lockReason" : " REMOVE lockReason")

  return {
    TableName: APP_TABLE,
    Key: { PK: buildPeriodPK(monthCode), SK: PERIOD_SK },
    UpdateExpression: updateExpression,
    ConditionExpression: "attribute_not_exists(PK) OR #status = :open",
    ExpressionAttributeNames: {
      "#status": "status",
      "#period": "period",
      "#year": "year",
      "#month": "month",
      "#quarter": "quarter",
      "#version": "version",
    },
    ExpressionAttributeValues: {
      ":locked": "LOCKED",
      ":open": "OPEN",
      ":gsi1pk": PERIOD_GSI1PK,
      ":gsi1sk": monthCode,
      ":entityType": PERIOD_ENTITY_TYPE,
      ":period": monthCode,
      ":year": described.year,
      ":month": described.month,
      ":quarter": described.quarter,
      ":periodStart": described.periodStart,
      ":periodEnd": described.periodEnd,
      ":now": now,
      ":actorId": input.actor.userId,
      ":actorEmail": input.actor.email,
      ":scope": input.scope,
      ":requestCode": input.requestCode,
      ":zero": 0,
      ":one": 1,
      ...(hasReason ? { ":lockReason": input.reason } : {}),
    },
  }
}

/** Per-month unlock Update. lockedAt/lockedBy/lockReason are left intact. */
function buildUnlockUpdate(
  monthCode: string,
  input: UnlockPeriodInput,
  now: string
) {
  return {
    TableName: APP_TABLE,
    Key: { PK: buildPeriodPK(monthCode), SK: PERIOD_SK },
    UpdateExpression:
      "SET #status = :open, unlockedAt = :now, unlockedBy = :actorId, " +
      "unlockedByEmail = :actorEmail, unlockReason = :reason, " +
      "updatedAt = :now, #version = #version + :one, " +
      "unlockCount = unlockCount + :one",
    ConditionExpression: "attribute_exists(PK) AND #status = :locked",
    ExpressionAttributeNames: {
      "#status": "status",
      "#version": "version",
    },
    ExpressionAttributeValues: {
      ":open": "OPEN",
      ":locked": "LOCKED",
      ":now": now,
      ":actorId": input.actor.userId,
      ":actorEmail": input.actor.email,
      ":reason": input.reason,
      ":one": 1,
    },
  }
}

export class PeriodService {
  static async lock(input: LockPeriodInput): Promise<PeriodView[]> {
    const today = getCurrentDateInTimeZone(config.get("TZ"))
    const lastMonth = input.months[input.months.length - 1]
    const { periodEnd } = describeMonth(lastMonth)

    if (periodEnd > today) {
      throw new AppError(
        422,
        ErrorCode.PERIOD_NOT_YET_ENDED,
        `Period ${input.requestCode} ends on ${periodEnd} and cannot be locked before it closes`,
        { period: input.requestCode, periodEnd, today }
      )
    }

    const now = getCurrentTimestamp()
    const updates = input.months.map((monthCode) =>
      buildLockUpdate(monthCode, input, now)
    )

    let records: AccountingPeriodRecord[]

    if (input.months.length === 1) {
      try {
        const result = await docClient.send(
          new UpdateCommand({ ...updates[0], ReturnValues: "ALL_NEW" })
        )
        records = [result.Attributes as AccountingPeriodRecord]
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) {
          const existing = await PeriodLockRepository.getByCode(input.months[0])
          throw new AppError(
            409,
            ErrorCode.PERIOD_ALREADY_LOCKED,
            `Period ${input.months[0]} is already locked`,
            {
              period: input.months[0],
              lockedAt: existing?.lockedAt,
              lockedBy: existing?.lockedBy,
            }
          )
        }
        throw error
      }
    } else {
      try {
        await docClient.send(
          new TransactWriteCommand({
            TransactItems: updates.map((update) => ({ Update: update })),
          })
        )
      } catch (error) {
        if (error instanceof TransactionCanceledException) {
          const conflictingPeriods = extractConflictingPeriods(
            error,
            input.months
          )
          throw new AppError(
            409,
            ErrorCode.PERIOD_ALREADY_LOCKED,
            `Quarter ${input.requestCode} cannot be locked: ${conflictingPeriods.join(", ")} ${pluralIsAre(conflictingPeriods.length)} already locked`,
            { period: input.requestCode, conflictingPeriods }
          )
        }
        throw error
      }

      const recordsMap = await PeriodLockRepository.getManyByCode(input.months)
      records = input.months.map(
        (monthCode) => recordsMap.get(monthCode) as AccountingPeriodRecord
      )
    }

    await Promise.all(
      records.map((record) =>
        AuditService.logPeriodLocked({
          period: record.period,
          requestCode: input.requestCode,
          scope: input.scope,
          monthsInRequest: input.months,
          reason: input.reason,
          before: { status: "OPEN", version: record.version - 1 },
          after: toPeriodView(record),
          actor: input.actor,
        }).catch((error) => {
          logger.error("Failed to write period lock audit entry", error, {
            period: record.period,
          })
        })
      )
    )

    return sortByPeriod(records.map(toPeriodView))
  }

  static async unlock(input: UnlockPeriodInput): Promise<PeriodView[]> {
    if (!input.reason || input.reason.trim().length === 0) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "reason is required", {
        field: "reason",
        minLength: 3,
      })
    }

    const now = getCurrentTimestamp()
    const updates = input.months.map((monthCode) =>
      buildUnlockUpdate(monthCode, input, now)
    )

    let records: AccountingPeriodRecord[]

    if (input.months.length === 1) {
      try {
        const result = await docClient.send(
          new UpdateCommand({ ...updates[0], ReturnValues: "ALL_NEW" })
        )
        records = [result.Attributes as AccountingPeriodRecord]
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) {
          const existing = await PeriodLockRepository.getByCode(input.months[0])
          throw new AppError(
            409,
            ErrorCode.PERIOD_NOT_LOCKED,
            `Period ${input.months[0]} is not locked`,
            {
              period: input.months[0],
              status: "OPEN",
              exists: existing !== null,
            }
          )
        }
        throw error
      }
    } else {
      try {
        await docClient.send(
          new TransactWriteCommand({
            TransactItems: updates.map((update) => ({ Update: update })),
          })
        )
      } catch (error) {
        if (error instanceof TransactionCanceledException) {
          const conflictingPeriods = extractConflictingPeriods(
            error,
            input.months
          )
          throw new AppError(
            409,
            ErrorCode.PERIOD_NOT_LOCKED,
            `Quarter ${input.requestCode} cannot be unlocked: ${conflictingPeriods.join(", ")} ${pluralIsAre(conflictingPeriods.length)} not locked`,
            { period: input.requestCode, conflictingPeriods }
          )
        }
        throw error
      }

      const recordsMap = await PeriodLockRepository.getManyByCode(input.months)
      records = input.months.map(
        (monthCode) => recordsMap.get(monthCode) as AccountingPeriodRecord
      )
    }

    await Promise.all(
      records.map((record) =>
        AuditService.logPeriodUnlocked({
          period: record.period,
          requestCode: input.requestCode,
          scope: input.scope,
          monthsInRequest: input.months,
          reason: input.reason,
          before: {
            status: "LOCKED",
            version: record.version - 1,
            lockedAt: record.lockedAt,
            lockedBy: record.lockedBy,
          },
          after: toPeriodView(record),
          actor: input.actor,
        }).catch((error) => {
          logger.error("Failed to write period unlock audit entry", error, {
            period: record.period,
          })
        })
      )
    )

    return sortByPeriod(records.map(toPeriodView))
  }

  static async list(query: ListPeriodsQuery): Promise<ListPeriodsResult> {
    const { from, to } = this.resolveWindow(query)

    const records = await PeriodLockRepository.listByRange(from, to)
    const recordsByCode = new Map(
      records.map((record) => [record.period, record])
    )

    const allMonths = monthRange(from, to)
    const allPeriods: PeriodView[] = allMonths.map((monthCode) => {
      const record = recordsByCode.get(monthCode)
      return record ? toPeriodView(record) : synthesizeOpenView(monthCode)
    })

    const quarters = this.buildQuarterRollups(allPeriods)

    const periods = query.status
      ? allPeriods.filter((period) => period.status === query.status)
      : allPeriods

    return {
      periods,
      quarters,
      range: { from, to },
      count: periods.length,
    }
  }

  static async getByCode(monthCode: string): Promise<PeriodView> {
    const record = await PeriodLockRepository.getByCode(monthCode)
    return record ? toPeriodView(record) : synthesizeOpenView(monthCode)
  }

  private static resolveWindow(query: ListPeriodsQuery): {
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
      from = query.from
      to = addMonths(query.from, 11)
    } else if (query.to) {
      to = query.to
      from = addMonths(query.to, -11)
    } else {
      const currentYear = getCurrentDateInTimeZone(config.get("TZ")).slice(0, 4)
      from = `${currentYear}-01`
      to = `${currentYear}-12`
    }

    const span = monthRange(from, to).length
    if (span > MAX_LIST_MONTHS) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        `Requested range spans ${span} months; maximum is ${MAX_LIST_MONTHS}`,
        { field: "from", maxMonths: MAX_LIST_MONTHS }
      )
    }

    return { from, to }
  }

  /** Roll up the (unfiltered) window's months into per-quarter status. */
  private static buildQuarterRollups(periods: PeriodView[]): QuarterRollup[] {
    const groups = new Map<string, PeriodView[]>()

    for (const period of periods) {
      const quarterKey = `${period.year}-Q${period.quarter}`
      const group = groups.get(quarterKey) ?? []
      group.push(period)
      groups.set(quarterKey, group)
    }

    const rollups: QuarterRollup[] = Array.from(groups.entries()).map(
      ([quarterKey, monthsInGroup]) => {
        const sorted = sortByPeriod(monthsInGroup)
        const lockedMonths = sorted
          .filter((month) => month.status === "LOCKED")
          .map((month) => month.period)

        let status: QuarterRollup["status"]
        if (lockedMonths.length === 0) {
          status = "OPEN"
        } else if (lockedMonths.length === sorted.length) {
          status = "LOCKED"
        } else {
          status = "PARTIALLY_LOCKED"
        }

        return {
          quarter: quarterKey,
          year: sorted[0].year,
          status,
          months: sorted.map((month) => month.period),
          lockedMonths,
        }
      }
    )

    return rollups.sort((a, b) => a.quarter.localeCompare(b.quarter))
  }
}
