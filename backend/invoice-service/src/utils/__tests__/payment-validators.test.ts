import { describe, it, expect } from "vitest"
import {
  validateRecordSupplierPaymentInput,
  evaluatePaymentStatus,
  calculateApAgingCategory,
} from "../payment-validators"
import { AppError } from "../../types"

describe("Payment Validators & AP Aging Math", () => {
  describe("validateRecordSupplierPaymentInput", () => {
    it("validates valid payment input successfully", () => {
      const result = validateRecordSupplierPaymentInput({
        paymentDate: "2026-08-06",
        amount: 5000.0,
        ewtAmount: 100.0,
        paymentMethod: "BANK_TRANSFER",
        referenceNumber: "REF-12345",
      })

      expect(result.amount).toBe(5000.0)
      expect(result.ewtAmount).toBe(100.0)
      expect(result.totalSettlementAmount).toBe(5100.0)
    })

    it("throws 400 AppError for invalid paymentDate", () => {
      expect(() =>
        validateRecordSupplierPaymentInput({
          paymentDate: "invalid-date",
          amount: 5000.0,
          paymentMethod: "CASH",
        })
      ).toThrowError("paymentDate is required")
    })

    it("throws 400 AppError when amount is <= 0", () => {
      expect(() =>
        validateRecordSupplierPaymentInput({
          paymentDate: "2026-08-06",
          amount: 0,
          paymentMethod: "CASH",
        })
      ).toThrowError("amount must be a positive number")
    })

    it("throws 400 AppError for invalid paymentMethod", () => {
      expect(() =>
        validateRecordSupplierPaymentInput({
          paymentDate: "2026-08-06",
          amount: 100,
          paymentMethod: "INVALID_METHOD" as any,
        })
      ).toThrowError("Invalid paymentMethod")
    })
  })

  describe("evaluatePaymentStatus", () => {
    it("returns UNPAID when 0 amount is paid", () => {
      const result = evaluatePaymentStatus(10000, 0)
      expect(result.outstandingBalance).toBe(10000)
      expect(result.paymentStatus).toBe("UNPAID")
    })

    it("returns PARTIALLY_PAID when partial payment is settled", () => {
      const result = evaluatePaymentStatus(10000, 4000)
      expect(result.outstandingBalance).toBe(6000)
      expect(result.paymentStatus).toBe("PARTIALLY_PAID")
    })

    it("returns PAID when full amount is settled", () => {
      const result = evaluatePaymentStatus(10000, 10000)
      expect(result.outstandingBalance).toBe(0)
      expect(result.paymentStatus).toBe("PAID")
    })
  })

  describe("calculateApAgingCategory", () => {
    it("categorizes current (not past due) invoices", () => {
      expect(calculateApAgingCategory("2026-08-10", "2026-08-06")).toBe(
        "current"
      )
      expect(calculateApAgingCategory("2026-08-06", "2026-08-06")).toBe(
        "current"
      )
    })

    it("categorizes 1-30 days past due invoices", () => {
      expect(calculateApAgingCategory("2026-07-20", "2026-08-06")).toBe(
        "days1To30"
      )
    })

    it("categorizes 31-60 days past due invoices", () => {
      expect(calculateApAgingCategory("2026-06-25", "2026-08-06")).toBe(
        "days31To60"
      )
    })

    it("categorizes 61-90 days past due invoices", () => {
      expect(calculateApAgingCategory("2026-05-25", "2026-08-06")).toBe(
        "days61To90"
      )
    })

    it("categorizes 90+ days past due invoices", () => {
      expect(calculateApAgingCategory("2026-03-01", "2026-08-06")).toBe(
        "days90Plus"
      )
    })
  })
})
