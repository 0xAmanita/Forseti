/**
 * Validation Utilities
 */

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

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
 * "Today" as an ISO date (YYYY-MM-DD) in the given IANA time zone. Used to
 * default GET /tax-rates's asOfDate when the caller omits it.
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
