import { describe, it, expect, vi, beforeEach } from "vitest"

const mockSend = vi.hoisted(() => vi.fn())
vi.mock("@aws-sdk/lib-dynamodb", () => ({
  DynamoDBDocumentClient: {
    from: vi.fn(() => ({
      send: mockSend,
    })),
  },
  GetCommand: vi.fn(),
  PutCommand: vi.fn(),
  ScanCommand: vi.fn(),
}))

import {
  Vat2550QService,
  getQuarterDateRange,
  format2550QPeriod,
  parsePeriodString,
} from "../vat2550q.service"
import { SalesReportService } from "../sales-report.service"
import { PurchaseReportService } from "../purchase-report.service"
import { ContextUser } from "../../types"

vi.mock("../sales-report.service", () => ({
  SalesReportService: {
    generate: vi.fn(),
  },
}))

vi.mock("../purchase-report.service", () => ({
  PurchaseReportService: {
    generate: vi.fn(),
  },
}))

vi.mock("@ph-tax/shared", async () => {
  const actual = await vi.importActual("@ph-tax/shared")
  return {
    ...actual,
    assertPeriodOpen: vi.fn().mockResolvedValue(undefined),
  }
})

describe("Vat2550QService (BIR Form 2550Q)", () => {
  const mockUser: ContextUser = {
    userId: "user-123",
    email: "accountant@example.com",
    role: "Accountant",
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockSend.mockResolvedValue({})
  })

  describe("Quarter Utilities", () => {
    it("correctly derives start and end dates for each quarter", () => {
      expect(getQuarterDateRange(2026, 1)).toEqual({
        periodFrom: "2026-01-01",
        periodTo: "2026-03-31",
      })
      expect(getQuarterDateRange(2026, 2)).toEqual({
        periodFrom: "2026-04-01",
        periodTo: "2026-06-30",
      })
      expect(getQuarterDateRange(2026, 3)).toEqual({
        periodFrom: "2026-07-01",
        periodTo: "2026-09-30",
      })
      expect(getQuarterDateRange(2026, 4)).toEqual({
        periodFrom: "2026-10-01",
        periodTo: "2026-12-31",
      })
    })

    it("throws error for invalid quarter", () => {
      expect(() => getQuarterDateRange(2026, 5)).toThrow()
    })

    it("formats and parses period strings accurately", () => {
      expect(format2550QPeriod(2026, 3)).toBe("2026-Q3")
      expect(parsePeriodString("2026-Q3")).toEqual({ year: 2026, quarter: 3 })
      expect(parsePeriodString("2026Q3")).toEqual({ year: 2026, quarter: 3 })
      expect(parsePeriodString("2026-3")).toEqual({ year: 2026, quarter: 3 })
    })
  })

  describe("generateWorksheet", () => {
    it("computes Output VAT, Input VAT, and Net VAT Payable correctly", async () => {
      vi.mocked(SalesReportService.generate).mockResolvedValue({
        dateFrom: "2026-07-01",
        dateTo: "2026-09-30",
        generatedAt: new Date().toISOString(),
        filters: {},
        summary: {
          totalSales: 112000,
          taxableSales: 100000,
          vatableSales: 100000,
          zeroRatedSales: 0,
          vatExemptSales: 0,
          outputVat: 12000,
          transactionCount: 2,
        },
        transactions: [],
      })

      vi.mocked(PurchaseReportService.generate).mockResolvedValue({
        dateFrom: "2026-07-01",
        dateTo: "2026-09-30",
        generatedAt: new Date().toISOString(),
        filters: {},
        summary: {
          totalPurchases: 56000,
          taxablePurchases: 50000,
          inputVat: 6000,
          claimableInputVat: 6000,
          expandedWithholdingTax: 1000,
          netPayable: 55000,
          transactionCount: 1,
        },
        transactions: [],
      })

      const worksheet = await Vat2550QService.generateWorksheet(
        { year: 2026, quarter: 3 },
        mockUser
      )

      expect(worksheet.period).toBe("2026-Q3")
      expect(worksheet.salesSummary.outputVat).toBe(12000)
      expect(worksheet.purchaseSummary.claimableInputVat).toBe(6000)
      expect(worksheet.netVatPayable).toBe(6000)
      expect(worksheet.excessInputVat).toBe(0)
      expect(worksheet.status).toBe("GENERATED")
    })

    it("computes excess input VAT when Claimable Input VAT exceeds Output VAT", async () => {
      vi.mocked(SalesReportService.generate).mockResolvedValue({
        dateFrom: "2026-07-01",
        dateTo: "2026-09-30",
        generatedAt: new Date().toISOString(),
        filters: {},
        summary: {
          totalSales: 56000,
          taxableSales: 50000,
          vatableSales: 50000,
          zeroRatedSales: 0,
          vatExemptSales: 0,
          outputVat: 6000,
          transactionCount: 1,
        },
        transactions: [],
      })

      vi.mocked(PurchaseReportService.generate).mockResolvedValue({
        dateFrom: "2026-07-01",
        dateTo: "2026-09-30",
        generatedAt: new Date().toISOString(),
        filters: {},
        summary: {
          totalPurchases: 112000,
          taxablePurchases: 100000,
          inputVat: 12000,
          claimableInputVat: 12000,
          expandedWithholdingTax: 2000,
          netPayable: 110000,
          transactionCount: 2,
        },
        transactions: [],
      })

      const worksheet = await Vat2550QService.generateWorksheet(
        { year: 2026, quarter: 3 },
        mockUser
      )

      expect(worksheet.salesSummary.outputVat).toBe(6000)
      expect(worksheet.purchaseSummary.claimableInputVat).toBe(12000)
      expect(worksheet.netVatPayable).toBe(0)
      expect(worksheet.excessInputVat).toBe(6000)
    })
  })
})
