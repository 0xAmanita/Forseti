import {
  isMonthCode,
  isQuarterCode,
  expandPeriodCode,
  normalizePeriodCode,
  describeMonth,
} from "@ph-tax/shared"
import { AppError, ErrorCode, PeriodScope, WithholdingFormType } from "../types"

const MIN_PERIOD_YEAR = 2000
const MAX_PERIOD_YEAR = 2100

export function getCurrentDateInTimeZone(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date())
}

export function getCurrentTimestamp(): string {
  return new Date().toISOString()
}

export function parsePeriodParam(raw: string): {
  requestCode: string
  scope: PeriodScope
  months: string[]
  year: number
  quarter: number
} {
  const isMonth = typeof raw === "string" && isMonthCode(raw)
  const isQuarter = typeof raw === "string" && isQuarterCode(raw)

  if (!isMonth && !isQuarter) {
    throw new AppError(
      400,
      ErrorCode.INVALID_PERIOD_FORMAT,
      `Invalid period format: "${raw}"`,
      { field: "period", value: raw, allowedFormats: ["YYYY-MM", "YYYY-Qn"] }
    )
  }

  const requestCode = normalizePeriodCode(raw)
  const year = Number(requestCode.slice(0, 4))

  if (year < MIN_PERIOD_YEAR || year > MAX_PERIOD_YEAR) {
    throw new AppError(
      400,
      ErrorCode.INVALID_PERIOD_FORMAT,
      `Period year must be between ${MIN_PERIOD_YEAR} and ${MAX_PERIOD_YEAR}: "${raw}"`,
      { field: "period", value: raw }
    )
  }

  const months = expandPeriodCode(requestCode)
  const firstMonthDesc = describeMonth(months[0])
  const quarter = firstMonthDesc.quarter

  return {
    requestCode,
    scope: isMonth ? "MONTH" : "QUARTER",
    months,
    year,
    quarter,
  }
}

export function resolveFormType(
  scope: PeriodScope,
  requested?: WithholdingFormType
): WithholdingFormType {
  if (requested) {
    return requested
  }
  return scope === "MONTH" ? "0619E" : "1601EQ"
}

export function assertPeriodEligibleForForm(
  formType: WithholdingFormType,
  requestCode: string
): void {
  // V3: formType must match period scope
  const isMonth = isMonthCode(requestCode)
  const isQuarter = isQuarterCode(requestCode)

  if (formType === "0619E" && !isMonth) {
    throw new AppError(
      422,
      ErrorCode.FORM_PERIOD_MISMATCH,
      `BIR Form 0619-E requires a monthly period (YYYY-MM), not a quarterly period`,
      {
        period: requestCode,
        periodScope: "QUARTER",
        requestedFormType: formType,
        expectedFormType: "1601EQ",
      }
    )
  }

  if (formType === "1601EQ" && !isQuarter) {
    throw new AppError(
      422,
      ErrorCode.FORM_PERIOD_MISMATCH,
      `BIR Form 1601-EQ requires a quarterly period (YYYY-Qn), not a monthly period`,
      {
        period: requestCode,
        periodScope: "MONTH",
        requestedFormType: formType,
        expectedFormType: "0619E",
      }
    )
  }

  // V4: 0619-E is only allowed for months 1 and 2 of a quarter
  if (formType === "0619E" && isMonth) {
    const monthDesc = describeMonth(requestCode)
    const monthOfQuarter = ((monthDesc.month - 1) % 3) + 1

    if (monthOfQuarter === 3) {
      const quarterCode = `${requestCode.slice(0, 4)}-Q${monthDesc.quarter}`
      throw new AppError(
        422,
        ErrorCode.FORM_PERIOD_MISMATCH,
        `BIR Form 0619-E covers only the first two months of a quarter; ${requestCode} is the third month of ${quarterCode} and is remitted on BIR Form 1601-EQ`,
        {
          period: requestCode,
          monthOfQuarter: 3,
          useFormType: "1601EQ",
          usePeriod: quarterCode,
        }
      )
    }
  }
}

export function assertPeriodHasEnded(
  periodEnd: string,
  today: string,
  requestCode: string
): void {
  if (periodEnd > today) {
    throw new AppError(
      422,
      ErrorCode.PERIOD_NOT_YET_ENDED,
      `Period ${requestCode} has not yet ended. Period end date is ${periodEnd}, but today is ${today}`,
      { period: requestCode, periodEnd, today }
    )
  }
}

export function normalizeNotes(raw: unknown): string | undefined {
  const trimmed = typeof raw === "string" ? raw.trim() : ""
  const normalized = trimmed.length > 0 ? trimmed : undefined

  if (!normalized) {
    return undefined
  }

  if (normalized.length > 500) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Notes must not exceed 500 characters",
      { field: "notes", maxLength: 500, actualLength: normalized.length }
    )
  }

  return normalized
}
