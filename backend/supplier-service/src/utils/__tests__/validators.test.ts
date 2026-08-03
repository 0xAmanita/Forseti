import { describe, it, expect } from "vitest"
import {
  validateAndNormalizeTin,
  validateAtcCode,
  validateVatType,
  validateTaxpayerClassification,
} from "../validators"

describe("Supplier Validators", () => {
  describe("validateAndNormalizeTin", () => {
    it("validates and normalizes a valid 9-digit TIN", () => {
      const result = validateAndNormalizeTin("123-456-789")
      expect(result).toEqual({
        normalizedTin: "123456789",
        missingTin: false,
      })
    })

    it("validates and normalizes a valid 12-digit TIN with branch code", () => {
      const result = validateAndNormalizeTin("123-456-789-000")
      expect(result).toEqual({
        normalizedTin: "123456789000",
        missingTin: false,
      })
    })

    it("returns missingTin: true when TIN is omitted or empty", () => {
      expect(validateAndNormalizeTin(undefined)).toEqual({
        normalizedTin: null,
        missingTin: true,
      })

      expect(validateAndNormalizeTin("")).toEqual({
        normalizedTin: null,
        missingTin: true,
      })

      expect(validateAndNormalizeTin("   ")).toEqual({
        normalizedTin: null,
        missingTin: true,
      })
    })

    it("throws 400 AppError for invalid TIN format", () => {
      expect(() => validateAndNormalizeTin("ABC-123")).toThrowError(
        "TIN must contain digits only."
      )

      expect(() => validateAndNormalizeTin("000-000-000-000")).toThrowError(
        "TIN cannot contain all zeros."
      )
    })
  })

  describe("validateAtcCode", () => {
    it("accepts valid BIR EWT ATC codes", () => {
      expect(validateAtcCode("WC160")).toBe("WC160")
      expect(validateAtcCode("wi160")).toBe("WI160")
      expect(validateAtcCode("WC100")).toBe("WC100")
    })

    it("returns undefined when ATC code is empty or omitted", () => {
      expect(validateAtcCode(undefined)).toBeUndefined()
      expect(validateAtcCode("")).toBeUndefined()
    })

    it("throws 400 AppError for malformed or invalid ATC code", () => {
      expect(() => validateAtcCode("INVALID_ATC_123")).toThrowError(
        "Invalid ATC code"
      )
      expect(() => validateAtcCode("123")).toThrowError("Invalid ATC code")
    })
  })

  describe("validateVatType", () => {
    it("accepts valid VAT types", () => {
      expect(validateVatType("VAT_REGISTERED")).toBe("VAT_REGISTERED")
      expect(validateVatType("NON_VAT")).toBe("NON_VAT")
      expect(validateVatType("EXEMPT")).toBe("EXEMPT")
    })

    it("defaults to VAT_REGISTERED when omitted", () => {
      expect(validateVatType(undefined)).toBe("VAT_REGISTERED")
    })

    it("throws 400 AppError for invalid vatType", () => {
      expect(() => validateVatType("BOGUS")).toThrowError("Invalid vatType")
    })
  })

  describe("validateTaxpayerClassification", () => {
    it("accepts valid classifications", () => {
      expect(validateTaxpayerClassification("INDIVIDUAL")).toBe("INDIVIDUAL")
      expect(validateTaxpayerClassification("CORPORATION")).toBe("CORPORATION")
    })

    it("defaults to CORPORATION when omitted", () => {
      expect(validateTaxpayerClassification(undefined)).toBe("CORPORATION")
    })

    it("throws 400 AppError for invalid classification", () => {
      expect(() => validateTaxpayerClassification("BOGUS")).toThrowError(
        "Invalid taxpayerClassification"
      )
    })
  })
})
