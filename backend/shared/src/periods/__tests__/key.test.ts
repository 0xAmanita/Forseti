import { describe, it, expect } from "vitest"
import {
  buildPeriodPK,
  toPeriodCode,
  isMonthCode,
  isQuarterCode,
  expandPeriodCode,
  normalizePeriodCode,
  describeMonth,
  monthRange,
} from "../key"

describe("buildPeriodPK", () => {
  it("prefixes the period code", () => {
    expect(buildPeriodPK("2026-01")).toBe("PERIOD#2026-01")
  })
})

describe("toPeriodCode", () => {
  it("truncates a YYYY-MM-DD date", () => {
    expect(toPeriodCode("2026-03-17")).toBe("2026-03")
  })

  it("truncates a full ISO 8601 timestamp", () => {
    expect(toPeriodCode("2026-03-17T08:30:00.000Z")).toBe("2026-03")
  })

  it("throws RangeError on an invalid month", () => {
    expect(() => toPeriodCode("2026-13-01")).toThrow(RangeError)
  })

  it("throws RangeError on a non-ISO format", () => {
    expect(() => toPeriodCode("17/03/2026")).toThrow(RangeError)
  })

  it("throws RangeError on an empty string", () => {
    expect(() => toPeriodCode("")).toThrow(RangeError)
  })
})

describe("isQuarterCode", () => {
  it("accepts uppercase and lowercase Q", () => {
    expect(isQuarterCode("2026-Q3")).toBe(true)
    expect(isQuarterCode("2026-q3")).toBe(true)
  })

  it("rejects an out-of-range quarter", () => {
    expect(isQuarterCode("2026-Q5")).toBe(false)
  })
})

describe("isMonthCode", () => {
  it("accepts a month code", () => {
    expect(isMonthCode("2026-01")).toBe(true)
  })

  it("rejects a quarter code", () => {
    expect(isMonthCode("2026-Q1")).toBe(false)
  })
})

describe("expandPeriodCode", () => {
  it("expands a quarter into its three months", () => {
    expect(expandPeriodCode("2026-Q2")).toEqual([
      "2026-04",
      "2026-05",
      "2026-06",
    ])
  })

  it("returns a single-element array for a month code", () => {
    expect(expandPeriodCode("2026-11")).toEqual(["2026-11"])
  })

  it("throws RangeError on a bare year", () => {
    expect(() => expandPeriodCode("2026")).toThrow(RangeError)
  })
})

describe("normalizePeriodCode", () => {
  it("uppercases a lowercase quarter code", () => {
    expect(normalizePeriodCode("2026-q4")).toBe("2026-Q4")
  })

  it("leaves a month code unchanged", () => {
    expect(normalizePeriodCode("2026-01")).toBe("2026-01")
  })
})

describe("describeMonth", () => {
  it("computes the leap-year February end date", () => {
    expect(describeMonth("2024-02").periodEnd).toBe("2024-02-29")
  })

  it("computes the non-leap-year February end date", () => {
    expect(describeMonth("2026-02").periodEnd).toBe("2026-02-28")
  })

  it("computes the full shape for December", () => {
    expect(describeMonth("2026-12")).toEqual({
      year: 2026,
      month: 12,
      quarter: 4,
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
    })
  })

  it("derives the quarter from the month", () => {
    expect(describeMonth("2026-07").quarter).toBe(3)
  })
})

describe("monthRange", () => {
  it("crosses a year boundary", () => {
    expect(monthRange("2025-11", "2026-02")).toEqual([
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ])
  })

  it("returns a single month when from equals to", () => {
    expect(monthRange("2026-05", "2026-05")).toEqual(["2026-05"])
  })

  it("returns an empty array for an inverted range, never throws", () => {
    expect(monthRange("2026-05", "2026-01")).toEqual([])
  })
})
