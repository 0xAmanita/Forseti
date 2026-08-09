/**
 * Validation Utilities
 */

import {
  isMonthCode,
  isQuarterCode,
  expandPeriodCode,
  normalizePeriodCode,
} from "@ph-tax/shared"
import { AppError, ErrorCode, LockScope } from "../types"

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MIN_PERIOD_YEAR = 2000
const MAX_PERIOD_YEAR = 2100

/**
 * Validate an ISO date string (YYYY-MM-DD), rejecting calendar-invalid
 * dates (e.g. Feb 30) that the regex alone would let through.
 */
export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) {
    return false
  }

  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/**
 * "Today" as an ISO date (YYYY-MM-DD) in the given IANA time zone.
 */
export function getCurrentDateInTimeZone(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date())
}

/**
 * Get current ISO timestamp
 */
export function getCurrentTimestamp(): string {
  return new Date().toISOString()
}

/**
 * Validate + normalise the {period} path param. Delegates the grammar to
 * @ph-tax/shared and adds the HTTP-layer error translation plus the
 * 2000-2100 year-range guard (catches regex-valid typos like "0226-01").
 */
export function parsePeriodParam(raw: string): {
  requestCode: string
  scope: LockScope
  months: string[]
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

  return {
    requestCode,
    scope: isMonth ? "MONTH" : "QUARTER",
    months: expandPeriodCode(requestCode),
  }
}

/**
 * Trim + length-bound a reason string.
 */
export function normalizeReason(
  raw: unknown,
  field: string,
  opts: { required: boolean; min?: number; max?: number }
): string | undefined {
  const min = opts.min ?? 3
  const max = opts.max ?? 500

  const trimmed = typeof raw === "string" ? raw.trim() : ""
  const normalized = trimmed.length > 0 ? trimmed : undefined

  if (!normalized) {
    if (opts.required) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, `${field} is required`, {
        field,
        minLength: min,
      })
    }
    return undefined
  }

  if (normalized.length < min) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      `${field} must be at least ${min} characters`,
      { field, minLength: min }
    )
  }

  if (normalized.length > max) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      `${field} must be at most ${max} characters`,
      { field, maxLength: max }
    )
  }

  return normalized
}
