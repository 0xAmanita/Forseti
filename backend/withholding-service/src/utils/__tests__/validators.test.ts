import { describe, it, expect } from "vitest"
import { ErrorCode, AppError } from "../../types"
import {
  parsePeriodParam,
  resolveFormType,
  assertPeriodEligibleForForm,
  assertPeriodHasEnded,
  normalizeNotes,
  getCurrentDateInTimeZone,
  getCurrentTimestamp,
} from "../validators"

describe("Validators", () => {
  describe("parsePeriodParam", () => {
    it("V1: accepts valid month code", () => {
      const result = parsePeriodParam("2026-01")
      expect(result.requestCode).toBe("2026-01")
      expect(result.scope).toBe("MONTH")
      expect(result.months).toEqual(["2026-01"])
      expect(result.year).toBe(2026)
      expect(result.quarter).toBe(1)
    })

    it("V1: accepts valid quarter code", () => {
      const result = parsePeriodParam("2026-Q1")
      expect(result.requestCode).toBe("2026-Q1")
      expect(result.scope).toBe("QUARTER")
      expect(result.months).toEqual(["2026-01", "2026-02", "2026-03"])
      expect(result.year).toBe(2026)
      expect(result.quarter).toBe(1)
    })

    it("V1: normalizes lowercase quarter code", () => {
      const result = parsePeriodParam("2026-q1")
      expect(result.requestCode).toBe("2026-Q1")
    })

    it("V1: rejects invalid period formats", () => {
      const invalid = ["2026-13", "26-01", "2026-Q5", "", "abc"]
      for (const value of invalid) {
        expect(() => parsePeriodParam(value)).toThrow()
        try {
          parsePeriodParam(value)
        } catch (e: unknown) {
          const err = e as AppError
          expect(err.code).toBe(ErrorCode.INVALID_PERIOD_FORMAT)
        }
      }
    })

    it("V2: rejects year before 2000", () => {
      expect(() => parsePeriodParam("1999-01")).toThrow()
      try {
        parsePeriodParam("1999-01")
      } catch (e: unknown) {
        const err = e as AppError
        expect(err.code).toBe(ErrorCode.INVALID_PERIOD_FORMAT)
      }
    })

    it("V2: rejects year after 2100", () => {
      expect(() => parsePeriodParam("2101-01")).toThrow()
      try {
        parsePeriodParam("2101-01")
      } catch (e: unknown) {
        const err = e as AppError
        expect(err.code).toBe(ErrorCode.INVALID_PERIOD_FORMAT)
      }
    })

    it("V2: rejects year typo like 0226-01", () => {
      expect(() => parsePeriodParam("0226-01")).toThrow()
    })
  })

  describe("resolveFormType", () => {
    it("V3: returns requested form type when supplied", () => {
      expect(resolveFormType("MONTH", "0619E")).toBe("0619E")
      expect(resolveFormType("QUARTER", "1601EQ")).toBe("1601EQ")
    })

    it("V3: infers 0619E for month when formType omitted", () => {
      expect(resolveFormType("MONTH")).toBe("0619E")
    })

    it("V3: infers 1601EQ for quarter when formType omitted", () => {
      expect(resolveFormType("QUARTER")).toBe("1601EQ")
    })
  })

  describe("assertPeriodEligibleForForm", () => {
    it("V3: accepts 0619E for month code", () => {
      expect(() =>
        assertPeriodEligibleForForm("0619E", "2026-01")
      ).not.toThrow()
    })

    it("V3: accepts 1601EQ for quarter code", () => {
      expect(() =>
        assertPeriodEligibleForForm("1601EQ", "2026-Q1", [
          "2026-01",
          "2026-02",
          "2026-03",
        ])
      ).not.toThrow()
    })

    it("V3: rejects 0619E for quarter code", () => {
      expect(() =>
        assertPeriodEligibleForForm("0619E", "2026-Q1", [
          "2026-01",
          "2026-02",
          "2026-03",
        ])
      ).toThrow()
      try {
        assertPeriodEligibleForForm("0619E", "2026-Q1", [
          "2026-01",
          "2026-02",
          "2026-03",
        ])
      } catch (e: unknown) {
        const err = e as AppError
        expect(err.code).toBe(ErrorCode.FORM_PERIOD_MISMATCH)
      }
    })

    it("V3: rejects 1601EQ for month code", () => {
      expect(() =>
        assertPeriodEligibleForForm("1601EQ", "2026-01", ["2026-01"])
      ).toThrow()
      try {
        assertPeriodEligibleForForm("1601EQ", "2026-01", ["2026-01"])
      } catch (e: unknown) {
        const err = e as AppError
        expect(err.code).toBe(ErrorCode.FORM_PERIOD_MISMATCH)
      }
    })

    it("V4: accepts months 1 and 2 for 0619E", () => {
      expect(() =>
        assertPeriodEligibleForForm("0619E", "2026-01")
      ).not.toThrow()
      expect(() =>
        assertPeriodEligibleForForm("0619E", "2026-02", ["2026-02"])
      ).not.toThrow()
      expect(() =>
        assertPeriodEligibleForForm("0619E", "2026-04", ["2026-04"])
      ).not.toThrow()
      expect(() =>
        assertPeriodEligibleForForm("0619E", "2026-05", ["2026-05"])
      ).not.toThrow()
    })

    it("V4: rejects month 3, 6, 9, 12 for 0619E", () => {
      const thirdMonths = ["2026-03", "2026-06", "2026-09", "2026-12"]
      for (const month of thirdMonths) {
        expect(() =>
          assertPeriodEligibleForForm("0619E", month, [month])
        ).toThrow()
        try {
          assertPeriodEligibleForForm("0619E", month, [month])
        } catch (e: unknown) {
          const err = e as AppError
          expect(err.code).toBe(ErrorCode.FORM_PERIOD_MISMATCH)
          expect(err.details?.monthOfQuarter).toBe(3)
          expect(err.details?.useFormType).toBe("1601EQ")
        }
      }
    })
  })

  describe("assertPeriodHasEnded", () => {
    it("V5: accepts period that has ended", () => {
      expect(() =>
        assertPeriodHasEnded("2026-01-31", "2026-02-01", "2026-01")
      ).not.toThrow()
    })

    it("V5: accepts period ending today", () => {
      expect(() =>
        assertPeriodHasEnded("2026-01-31", "2026-01-31", "2026-01")
      ).not.toThrow()
    })

    it("V5: rejects period ending in the future", () => {
      expect(() =>
        assertPeriodHasEnded("2026-02-01", "2026-01-31", "2026-01")
      ).toThrow()
      try {
        assertPeriodHasEnded("2026-02-01", "2026-01-31", "2026-01")
      } catch (e: unknown) {
        const err = e as AppError
        expect(err.code).toBe(ErrorCode.PERIOD_NOT_YET_ENDED)
      }
    })
  })

  describe("normalizeNotes", () => {
    it("returns undefined for empty/whitespace-only string", () => {
      expect(normalizeNotes("")).toBeUndefined()
      expect(normalizeNotes("   ")).toBeUndefined()
      expect(normalizeNotes(null)).toBeUndefined()
      expect(normalizeNotes(undefined)).toBeUndefined()
    })

    it("trims and returns valid notes", () => {
      expect(normalizeNotes("  Test notes  ")).toBe("Test notes")
    })

    it("V9: rejects notes over 500 characters", () => {
      const longNotes = "a".repeat(501)
      expect(() => normalizeNotes(longNotes)).toThrow()
      try {
        normalizeNotes(longNotes)
      } catch (e: unknown) {
        const err = e as AppError
        expect(err.code).toBe(ErrorCode.INVALID_INPUT)
      }
    })

    it("accepts notes at exactly 500 characters", () => {
      const maxNotes = "a".repeat(500)
      expect(normalizeNotes(maxNotes)).toBe(maxNotes)
    })
  })

  describe("getCurrentDateInTimeZone", () => {
    it("returns a date string in YYYY-MM-DD format", () => {
      const result = getCurrentDateInTimeZone("UTC")
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    })

    it("returns correct date for Asia/Manila timezone", () => {
      const result = getCurrentDateInTimeZone("Asia/Manila")
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    })
  })

  describe("getCurrentTimestamp", () => {
    it("returns an ISO 8601 timestamp", () => {
      const result = getCurrentTimestamp()
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
    })
  })
})
