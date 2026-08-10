import { toPeriodCode } from "./key"
import { PeriodLockRepository } from "./repository"
import { PeriodLockState } from "./types"

/**
 * Thrown when a write targets a locked period. Framework-free on purpose;
 * each service maps it onto its own AppError.
 */
export class PeriodLockedError extends Error {
  readonly period: string
  readonly lockedAt?: string
  readonly lockedBy?: string
  readonly lockReason?: string
  readonly attemptedDate: string
  readonly action: string

  constructor(params: {
    period: string
    attemptedDate: string
    action: string
    lockedAt?: string
    lockedBy?: string
    lockReason?: string
  }) {
    super(
      `Cannot ${params.action}: period ${params.period} is locked` +
        (params.lockedAt ? ` (locked at ${params.lockedAt})` : "")
    )
    this.name = "PeriodLockedError"
    this.period = params.period
    this.attemptedDate = params.attemptedDate
    this.action = params.action
    this.lockedAt = params.lockedAt
    this.lockedBy = params.lockedBy
    this.lockReason = params.lockReason
    Error.captureStackTrace?.(this, this.constructor)
  }
}

/**
 * Throws PeriodLockedError when `isoDate` falls in a LOCKED period.
 * `action` is a short verb phrase used in the error message and audit
 * metadata, e.g. "create sales invoice".
 */
export async function assertPeriodOpen(
  isoDate: string,
  action: string
): Promise<void> {
  const periodCode = toPeriodCode(isoDate)
  const record = await PeriodLockRepository.getByCode(periodCode)

  if (record && record.status === "LOCKED") {
    throw new PeriodLockedError({
      period: periodCode,
      attemptedDate: isoDate,
      action,
      lockedAt: record.lockedAt,
      lockedBy: record.lockedBy,
      lockReason: record.lockReason,
    })
  }
}

/**
 * Batched variant. Evaluates every date, then throws on the FIRST locked
 * period in the order supplied. One BatchGetItem instead of N GetItems.
 * Undefined/empty entries are skipped (an optional date is not a violation).
 */
export async function assertPeriodsOpen(
  dates: Array<string | undefined | null>,
  action: string
): Promise<void> {
  const entries = dates
    .filter((date): date is string => !!date)
    .map((date) => ({ date, periodCode: toPeriodCode(date) }))

  if (entries.length === 0) {
    return
  }

  const uniqueCodes = Array.from(
    new Set(entries.map((entry) => entry.periodCode))
  )
  const records = await PeriodLockRepository.getManyByCode(uniqueCodes)

  for (const entry of entries) {
    const record = records.get(entry.periodCode)
    if (record && record.status === "LOCKED") {
      throw new PeriodLockedError({
        period: entry.periodCode,
        attemptedDate: entry.date,
        action,
        lockedAt: record.lockedAt,
        lockedBy: record.lockedBy,
        lockReason: record.lockReason,
      })
    }
  }
}

/** Non-throwing lookup, for read endpoints that want to surface status. */
export async function getPeriodStatusForDate(
  isoDate: string
): Promise<PeriodLockState> {
  const periodCode = toPeriodCode(isoDate)
  const record = await PeriodLockRepository.getByCode(periodCode)

  if (!record) {
    return { period: periodCode, status: "OPEN" }
  }

  return {
    period: periodCode,
    status: record.status,
    lockedAt: record.lockedAt,
    lockedBy: record.lockedBy,
    lockReason: record.lockReason,
  }
}
