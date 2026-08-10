export const PERIOD_PK_PREFIX = "PERIOD#"
export const PERIOD_SK = "PERIOD#METADATA"
export const PERIOD_GSI1PK = "PERIOD"
export const PERIOD_ENTITY_TYPE = "ACCOUNTING_PERIOD"

const MONTH_CODE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/
const QUARTER_CODE_PATTERN = /^\d{4}-[Qq][1-4]$/
const PERIOD_CODE_DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])/

const QUARTER_MONTHS: Record<string, string[]> = {
  "1": ["01", "02", "03"],
  "2": ["04", "05", "06"],
  "3": ["07", "08", "09"],
  "4": ["10", "11", "12"],
}

/** "2026-01" -> "PERIOD#2026-01" */
export function buildPeriodPK(periodCode: string): string {
  return `${PERIOD_PK_PREFIX}${periodCode}`
}

/** "2026-03-17" -> "2026-03". Throws on malformed input. */
export function toPeriodCode(isoDate: string): string {
  if (typeof isoDate !== "string" || !PERIOD_CODE_DATE_PATTERN.test(isoDate)) {
    throw new RangeError(`Invalid date for period code: "${isoDate}"`)
  }
  return isoDate.slice(0, 7)
}

/** "2026-01" -> true; "2026-Q1" -> false */
export function isMonthCode(value: string): boolean {
  return typeof value === "string" && MONTH_CODE_PATTERN.test(value)
}

/** "2026-Q1" | "2026-q1" -> true */
export function isQuarterCode(value: string): boolean {
  return typeof value === "string" && QUARTER_CODE_PATTERN.test(value)
}

/** "2026-Q1" -> ["2026-01","2026-02","2026-03"]; "2026-01" -> ["2026-01"] */
export function expandPeriodCode(value: string): string[] {
  if (isMonthCode(value)) {
    return [value]
  }
  if (isQuarterCode(value)) {
    const normalized = normalizePeriodCode(value)
    const year = normalized.slice(0, 4)
    const quarter = normalized.slice(6)
    return QUARTER_MONTHS[quarter].map((month) => `${year}-${month}`)
  }
  throw new RangeError(`Invalid period code: "${value}"`)
}

/** "2026-Q1" -> "2026-Q1"; "2026-q1" -> "2026-Q1"; "2026-01" -> "2026-01" */
export function normalizePeriodCode(value: string): string {
  if (isQuarterCode(value)) {
    return `${value.slice(0, 4)}-Q${value.slice(6)}`
  }
  return value
}

/** "2026-01" -> { year: 2026, month: 1, quarter: 1,
                   periodStart: "2026-01-01", periodEnd: "2026-01-31" } */
export function describeMonth(monthCode: string): {
  year: number
  month: number
  quarter: number
  periodStart: string
  periodEnd: string
} {
  if (!isMonthCode(monthCode)) {
    throw new RangeError(`Invalid month code: "${monthCode}"`)
  }

  const year = Number(monthCode.slice(0, 4))
  const month = Number(monthCode.slice(5, 7))
  const quarter = Math.ceil(month / 3)
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()

  return {
    year,
    month,
    quarter,
    periodStart: `${monthCode}-01`,
    periodEnd: `${monthCode}-${String(lastDay).padStart(2, "0")}`,
  }
}

/** Inclusive month codes between two month codes: ("2026-01","2026-03")
    -> ["2026-01","2026-02","2026-03"] */
export function monthRange(
  fromMonthCode: string,
  toMonthCode: string
): string[] {
  if (!isMonthCode(fromMonthCode) || !isMonthCode(toMonthCode)) {
    throw new RangeError(
      `monthRange requires valid month codes, got "${fromMonthCode}" and "${toMonthCode}"`
    )
  }

  const toIndex = (code: string): number => {
    const year = Number(code.slice(0, 4))
    const month = Number(code.slice(5, 7))
    return year * 12 + (month - 1)
  }

  const fromIndex = toIndex(fromMonthCode)
  const lastIndex = toIndex(toMonthCode)

  const result: string[] = []
  for (let index = fromIndex; index <= lastIndex; index++) {
    const year = Math.floor(index / 12)
    const month = (index % 12) + 1
    result.push(`${year}-${String(month).padStart(2, "0")}`)
  }
  return result
}
