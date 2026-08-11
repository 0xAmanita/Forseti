import { describe, it, expect } from "vitest"
import {
  UNCLASSIFIED_ATC,
  normalizeAtcCode,
  resolveAtcForInvoice,
  ATC_NATURE_OF_PAYMENT,
  resolveNatureOfPayment,
  toRate6,
  ratePercent,
} from "../atc"

describe("atc.ts", () => {
  describe("normalizeAtcCode", () => {
    it("should trim and uppercase", () => {
      expect(normalizeAtcCode("  wc160  ")).toBe("WC160")
      expect(normalizeAtcCode("wi157")).toBe("WI157")
    })

    it("should return undefined for empty string", () => {
      expect(normalizeAtcCode("")).toBeUndefined()
      expect(normalizeAtcCode("   ")).toBeUndefined()
      expect(normalizeAtcCode(undefined)).toBeUndefined()
    })
  })

  describe("resolveAtcForInvoice", () => {
    it("should prioritize ewtAtcCode", () => {
      const inv = { ewtAtcCode: "WC160", atcCode: "WI157" }
      const supplier = { defaultAtcCode: "WC100" }
      const result = resolveAtcForInvoice(inv, supplier)
      expect(result.atcCode).toBe("WC160")
      expect(result.atcSource).toBe("INVOICE_EWT")
    })

    it("should fall back to atcCode when ewtAtcCode is absent", () => {
      const inv = { atcCode: "WI157" }
      const supplier = { defaultAtcCode: "WC100" }
      const result = resolveAtcForInvoice(inv, supplier)
      expect(result.atcCode).toBe("WI157")
      expect(result.atcSource).toBe("INVOICE_OVERRIDE")
    })

    it("should fall back to supplier.defaultAtcCode", () => {
      const inv = {}
      const supplier = { defaultAtcCode: "WC100" }
      const result = resolveAtcForInvoice(inv, supplier)
      expect(result.atcCode).toBe("WC100")
      expect(result.atcSource).toBe("SUPPLIER_DEFAULT")
    })

    it("should return UNCLASSIFIED when no ATC is found", () => {
      const inv = {}
      const result = resolveAtcForInvoice(inv, {})
      expect(result.atcCode).toBe(UNCLASSIFIED_ATC)
      expect(result.atcSource).toBe("NONE")
    })

    it("should never return WC160 as a fallback", () => {
      const inv = {}
      const result = resolveAtcForInvoice(inv, {})
      expect(result.atcCode).not.toBe("WC160")
    })
  })

  describe("ATC_NATURE_OF_PAYMENT", () => {
    it("should contain the required mappings", () => {
      expect(ATC_NATURE_OF_PAYMENT.WC160).toBe("PROFESSIONAL FEES")
      expect(ATC_NATURE_OF_PAYMENT.WI160).toBe("PROFESSIONAL FEES")
      expect(ATC_NATURE_OF_PAYMENT.WC157).toBe("RENTAL - REAL PROPERTY")
      expect(ATC_NATURE_OF_PAYMENT.WI157).toBe("RENTAL - REAL PROPERTY")
      expect(ATC_NATURE_OF_PAYMENT.WC100).toBe("PAYMENTS TO CONTRACTORS")
      expect(ATC_NATURE_OF_PAYMENT.WI100).toBe("PAYMENTS TO CONTRACTORS")
      expect(ATC_NATURE_OF_PAYMENT.WC120).toBe(
        "INCOME PAYMENTS TO CERTAIN CONTRACTORS"
      )
      expect(ATC_NATURE_OF_PAYMENT.WI120).toBe(
        "INCOME PAYMENTS TO CERTAIN CONTRACTORS"
      )
    })
  })

  describe("resolveNatureOfPayment", () => {
    it("should prefer taxRateDescription when provided", () => {
      const result = resolveNatureOfPayment("WC160", "CONSULTING SERVICES")
      expect(result).toBe("CONSULTING SERVICES")
    })

    it("should fall back to ATC_NATURE_OF_PAYMENT", () => {
      const result = resolveNatureOfPayment("WC160")
      expect(result).toBe("PROFESSIONAL FEES")
    })

    it("should use final fallback when ATC is unknown", () => {
      const result = resolveNatureOfPayment("UNKNOWN_ATC")
      expect(result).toBe("OTHER INCOME PAYMENTS")
    })

    it("should uppercase the description", () => {
      const result = resolveNatureOfPayment("WC160", "consulting services")
      expect(result).toBe("CONSULTING SERVICES")
    })
  })

  describe("toRate6", () => {
    it("should round to 6 decimal places", () => {
      expect(toRate6(0.020000004)).toBe(0.02)
      expect(toRate6(0.02)).toBe(0.02)
      expect(toRate6(0.123456789)).toBe(0.123457)
    })
  })

  describe("ratePercent", () => {
    it("should convert rate to percentage with 4 dp", () => {
      expect(ratePercent(0.02)).toBe(2)
      expect(ratePercent(0.05)).toBe(5)
      expect(ratePercent(0.0225)).toBe(2.25)
    })
  })
})
