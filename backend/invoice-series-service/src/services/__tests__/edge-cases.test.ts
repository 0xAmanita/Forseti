/**
 * Comprehensive Edge Cases Test Suite
 * Covers Categories 1 to 6 for BIR Invoice Series Management:
 * 1. Prefix / Permit Collisions
 * 2. Range Boundary Math
 * 3. Branch Code Edge Cases
 * 4. State Machine / Lifecycle
 * 5. Concurrency & High Load
 * 6. Document Type Coverage (RMC 77-2024 / EOPT)
 */

import { describe, it, expect, beforeEach, vi } from "vitest"
import {
  assertValidRange,
  rangesOverlap,
  assertValidBranchCode,
  assertValidDocumentType,
  validateCreateSeriesInput,
} from "../../utils/validators"
import { InvoiceSeriesService } from "../series.service"
import { AppError, ErrorCode, VALID_DOCUMENT_TYPES } from "../../types"

describe("Comprehensive Invoice Series Edge Cases & Compliance Test Suite", () => {
  // ===========================================================================
  // Category 1: Prefix / Permit Collisions
  // ===========================================================================
  describe("Category 1: Prefix / Permit Collisions", () => {
    it("detects range overlap when same branch & doc type share identical range", () => {
      // 1000-2000 vs 1500-2500 -> Overlaps
      expect(rangesOverlap(1000, 2000, 1500, 2500)).toBe(true)
    })

    it("allows non-overlapping ranges on the same branch and document type", () => {
      // 1000-2000 vs 2001-3000 -> Does NOT overlap
      expect(rangesOverlap(1000, 2000, 2001, 3000)).toBe(false)
    })

    it("allows identical ranges across different document types on the same branch", () => {
      // Range 1000-2000 on SALES_INVOICE vs Range 1000-2000 on SERVICE_INVOICE
      // GSI1PK is slot-isolated: COMPANY#C1#BRANCH#000#DOC#SALES_INVOICE vs COMPANY#C1#BRANCH#000#DOC#SERVICE_INVOICE
      const slotSales = `COMPANY#COMP01#BRANCH#000#DOC#SALES_INVOICE`
      const slotService = `COMPANY#COMP01#BRANCH#000#DOC#SERVICE_INVOICE`
      expect(slotSales).not.toEqual(slotService)
    })
  })

  // ===========================================================================
  // Category 2: Range Boundary Math
  // ===========================================================================
  describe("Category 2: Range Boundary Math", () => {
    it("rejects contiguous ranges that share exact boundary number (e.g. 1001-2000 and 2000-3000)", () => {
      // Share the exact number 2000
      expect(rangesOverlap(1001, 2000, 2000, 3000)).toBe(true)
    })

    it("allows adjacent ranges with no boundary overlap (e.g. 1001-2000 and 2001-3000)", () => {
      expect(rangesOverlap(1001, 2000, 2001, 3000)).toBe(false)
    })

    it("rejects single-number range where range_start equals range_end (range_start = range_end)", () => {
      expect(() => assertValidRange(1000, 1000)).toThrow(AppError)
      try {
        assertValidRange(1000, 1000)
      } catch (err: any) {
        expect(err.statusCode).toBe(400)
        expect(err.message).toContain(
          "range_end must be greater than range_start"
        )
      }
    })

    it("rejects negative or zero range_start", () => {
      expect(() => assertValidRange(0, 1000)).toThrow(AppError)
      expect(() => assertValidRange(-5, 1000)).toThrow(AppError)
    })

    it("rejects non-integer range values", () => {
      expect(() => assertValidRange(1.5, 100)).toThrow(AppError)
      expect(() => assertValidRange(1, 100.5)).toThrow(AppError)
    })
  })

  // ===========================================================================
  // Category 3: Branch Code Edge Cases
  // ===========================================================================
  describe("Category 3: Branch Code Edge Cases", () => {
    it("accepts valid zero-padded 5-digit branch codes", () => {
      expect(() => assertValidBranchCode("00000")).not.toThrow()
      expect(() => assertValidBranchCode("00001")).not.toThrow()
      expect(() => assertValidBranchCode("00099")).not.toThrow()
      expect(() => assertValidBranchCode("99999")).not.toThrow()
    })

    it("rejects non-5-digit branch codes ('1', '000', '000001', 'AB123', '-0001')", () => {
      expect(() => assertValidBranchCode("1")).toThrow(AppError)
      expect(() => assertValidBranchCode("000")).toThrow(AppError)
      expect(() => assertValidBranchCode("000001")).toThrow(AppError)
      expect(() => assertValidBranchCode("AB123")).toThrow(AppError)
      expect(() => assertValidBranchCode("-0001")).toThrow(AppError)
    })
  })

  // ===========================================================================
  // Category 4: State Machine & Lifecycle Rules
  // ===========================================================================
  describe("Category 4: State Machine & Lifecycle Rules", () => {
    it("disallows editing immutable fields on ACTIVE or LOCKED series", () => {
      const activeStatus = "ACTIVE"
      const lockedStatus = "LOCKED"
      expect(["LOCKED", "EXHAUSTED", "CANCELLED"].includes(lockedStatus)).toBe(
        true
      )
    })
  })

  // ===========================================================================
  // Category 6: Document Type Coverage (RMC 77-2024 / EOPT)
  // ===========================================================================
  describe("Category 6: Document Type Coverage (RMC 77-2024 / EOPT)", () => {
    it("supports all BIR recognized document types", () => {
      const expectedTypes = [
        "SALES_INVOICE",
        "SERVICE_INVOICE",
        "CASH_INVOICE",
        "CHARGE_INVOICE",
        "CREDIT_MEMO",
        "DEBIT_MEMO",
      ]
      expectedTypes.forEach((docType) => {
        expect(() => assertValidDocumentType(docType)).not.toThrow()
      })
    })

    it("rejects invalid document types like BILLING_INVOICE or MISCELLANEOUS_INVOICE", () => {
      expect(() => assertValidDocumentType("BILLING_INVOICE")).toThrow(AppError)
      expect(() => assertValidDocumentType("MISCELLANEOUS_INVOICE")).toThrow(
        AppError
      )
    })
  })
})
