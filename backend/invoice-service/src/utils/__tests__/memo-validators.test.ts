import { describe, it, expect } from "vitest"
import { validateAndCalculateMemoInput, halfUpRound } from "../memo-validators"
import { AppError } from "../../types"

describe("Memo Validators & Financial Math", () => {
  describe("halfUpRound", () => {
    it("rounds numbers to 2 decimal places using half-up math", () => {
      expect(halfUpRound(10.555)).toBe(10.56)
      expect(halfUpRound(10.554)).toBe(10.55)
      expect(halfUpRound(100.00)).toBe(100.00)
    })
  })

  describe("validateAndCalculateMemoInput", () => {
    it("calculates 12% Output VAT automatically when adjustedVatAmount is omitted", () => {
      const result = validateAndCalculateMemoInput(
        "INV-100",
        1000.00,
        undefined,
        0.12,
        "SALES_RETURN",
        "Returned damaged goods"
      )

      expect(result.adjustedBaseAmount).toBe(1000.00)
      expect(result.adjustedVatAmount).toBe(120.00)
      expect(result.totalAdjustmentAmount).toBe(1120.00)
    })

    it("uses explicitly provided adjustedVatAmount when passed", () => {
      const result = validateAndCalculateMemoInput(
        "INV-100",
        1000.00,
        50.00,
        0.12,
        "PRICE_CORRECTION",
        "Special agreed price correction"
      )

      expect(result.adjustedBaseAmount).toBe(1000.00)
      expect(result.adjustedVatAmount).toBe(50.00)
      expect(result.totalAdjustmentAmount).toBe(1050.00)
    })

    it("throws 400 AppError when originalInvoiceId is missing or empty", () => {
      expect(() =>
        validateAndCalculateMemoInput(
          "",
          100.00,
          undefined,
          0.12,
          "SALES_RETURN",
          "Test"
        )
      ).toThrowError("originalInvoiceId is required")
    })

    it("throws 400 AppError when adjustedBaseAmount is <= 0", () => {
      expect(() =>
        validateAndCalculateMemoInput(
          "INV-100",
          0,
          undefined,
          0.12,
          "SALES_RETURN",
          "Test"
        )
      ).toThrowError("adjustedBaseAmount must be a positive number")

      expect(() =>
        validateAndCalculateMemoInput(
          "INV-100",
          -50,
          undefined,
          0.12,
          "SALES_RETURN",
          "Test"
        )
      ).toThrowError("adjustedBaseAmount must be a positive number")
    })

    it("throws 400 AppError for invalid BIR reason codes", () => {
      expect(() =>
        validateAndCalculateMemoInput(
          "INV-100",
          100.00,
          undefined,
          0.12,
          "INVALID_REASON",
          "Test"
        )
      ).toThrowError("Invalid reasonCode")
    })

    it("throws 400 AppError when reasonDescription is missing", () => {
      expect(() =>
        validateAndCalculateMemoInput(
          "INV-100",
          100.00,
          undefined,
          0.12,
          "SALES_RETURN",
          "  "
        )
      ).toThrowError("reasonDescription is required")
    })
  })
})
