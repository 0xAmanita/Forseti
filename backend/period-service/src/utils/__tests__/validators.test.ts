import { describe, it, expect } from "vitest"
import {
  isValidIsoDate,
  getCurrentTimestamp,
  getCurrentDateInTimeZone,
  parsePeriodParam,
  normalizeReason,
} from "../validators"
import { AppError, ErrorCode } from "../../types"

describe("isValidIsoDate", () => {
  it("accepts a valid calendar date", () => {
    expect(isValidIsoDate("2026-01-15")).toBe(true)
  })

  it("rejects a calendar-invalid date (Feb 30)", () => {
    expect(isValidIsoDate("2026-02-30")).toBe(false)
  })

  it("rejects a non ISO-date string", () => {
    expect(isValidIsoDate("15/01/2026")).toBe(false)
  })
})

describe("getCurrentTimestamp", () => {
  it("returns a parseable ISO timestamp", () => {
    const timestamp = getCurrentTimestamp()
    expect(new Date(timestamp).toISOString()).toBe(timestamp)
  })
})

describe("getCurrentDateInTimeZone", () => {
  it("returns a YYYY-MM-DD date string", () => {
    expect(getCurrentDateInTimeZone("Asia/Manila")).toMatch(
      /^\d{4}-\d{2}-\d{2}$/
    )
  })
})

describe("parsePeriodParam", () => {
  it("parses a month code", () => {
    expect(parsePeriodParam("2026-01")).toEqual({
      requestCode: "2026-01",
      scope: "MONTH",
      months: ["2026-01"],
    })
  })

  it("parses an uppercase quarter code", () => {
    expect(parsePeriodParam("2026-Q1")).toEqual({
      requestCode: "2026-Q1",
      scope: "QUARTER",
      months: ["2026-01", "2026-02", "2026-03"],
    })
  })

  it("normalises a lowercase quarter code", () => {
    const result = parsePeriodParam("2026-q3")
    expect(result.requestCode).toBe("2026-Q3")
    expect(result.months).toEqual(["2026-07", "2026-08", "2026-09"])
  })

  it("rejects a bare year", () => {
    expect(() => parsePeriodParam("2026")).toThrow(AppError)
  })

  it("rejects an unpadded month", () => {
    expect(() => parsePeriodParam("2026-1")).toThrow(AppError)
  })

  it("rejects an out-of-range quarter", () => {
    expect(() => parsePeriodParam("2026-Q5")).toThrow(AppError)
  })

  it("throws INVALID_PERIOD_FORMAT with details.field on bad grammar", () => {
    try {
      parsePeriodParam("26-01")
      expect.fail("expected parsePeriodParam to throw")
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      const appError = error as AppError
      expect(appError.statusCode).toBe(400)
      expect(appError.code).toBe(ErrorCode.INVALID_PERIOD_FORMAT)
      expect(appError.details).toMatchObject({ field: "period" })
    }
  })

  it("rejects a year outside 2000-2100", () => {
    expect(() => parsePeriodParam("1999-01")).toThrow(AppError)
    expect(() => parsePeriodParam("2101-01")).toThrow(AppError)
  })
})

describe("normalizeReason", () => {
  it("returns undefined for an absent optional reason", () => {
    expect(
      normalizeReason(undefined, "reason", { required: false })
    ).toBeUndefined()
  })

  it("returns undefined for a whitespace-only optional reason", () => {
    expect(
      normalizeReason("   ", "reason", { required: false })
    ).toBeUndefined()
  })

  it("trims a valid reason", () => {
    expect(normalizeReason("  Q1 close  ", "reason", { required: false })).toBe(
      "Q1 close"
    )
  })

  it("throws INVALID_INPUT when required and absent", () => {
    expect(() =>
      normalizeReason(undefined, "reason", { required: true })
    ).toThrow(AppError)
  })

  it("throws when shorter than the minimum length", () => {
    expect(() => normalizeReason("ab", "reason", { required: true })).toThrow(
      AppError
    )
  })

  it("throws when longer than the maximum length", () => {
    const tooLong = "a".repeat(501)
    expect(() =>
      normalizeReason(tooLong, "reason", { required: false })
    ).toThrow(AppError)
  })

  it("coerces a non-string value to undefined", () => {
    expect(normalizeReason(42, "reason", { required: false })).toBeUndefined()
  })
})
