import { describe, it, expect } from "vitest"
import { round2, multiply, sum } from "../decimal"

describe("round2", () => {
  it("rounds half up at the second decimal place (BIR rule)", () => {
    expect(round2(1.005)).toBe(1.01) // Math.round(1.005*100)/100 gives 1 due to float representation
    expect(round2(100.005)).toBe(100.01)
    expect(round2(0.125)).toBe(0.13)
  })

  it("avoids raw floating-point summation drift", () => {
    expect(round2(0.1 + 0.2)).toBe(0.3) // 0.1 + 0.2 === 0.30000000000000004 in plain JS
  })

  it("normalizes negative zero to zero", () => {
    expect(round2(-0)).toBe(0)
    expect(Object.is(round2(-0), -0)).toBe(false)
  })

  it("truncates trailing precision beyond 2dp without rounding up unnecessarily", () => {
    expect(round2(10.001)).toBe(10)
    expect(round2(10.004)).toBe(10)
  })
})

describe("multiply", () => {
  it("multiplies two values with decimal precision", () => {
    expect(multiply(1.1, 3).toNumber()).toBe(3.3) // 1.1 * 3 === 3.3000000000000003 in plain JS
  })

  it("returns a Decimal that can be rounded via round2", () => {
    expect(round2(multiply(100, 0.12))).toBe(12)
  })
})

describe("sum", () => {
  it("sums a list of values with decimal precision", () => {
    const twentyTenths = Array(20).fill(0.1)
    expect(sum(twentyTenths).toNumber()).toBe(2) // naive float reduce drifts to 1.9999999999999998
  })

  it("returns zero for an empty list", () => {
    expect(sum([]).toNumber()).toBe(0)
  })
})
