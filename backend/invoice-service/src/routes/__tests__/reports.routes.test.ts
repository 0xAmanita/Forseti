import { describe, it, expect, vi, beforeEach } from "vitest"
import app from "../../app"
import { ArAgingService } from "../../services/ar-aging.service"
import { ApAgingService } from "../../services/ap-aging.service"
import { SalesReportService } from "../../services/sales-report.service"
import { PurchaseReportService } from "../../services/purchase-report.service"
import { DashboardService } from "../../services/dashboard.service"

// Mock Cognito Jwt Verifier
const mockVerify = vi.hoisted(() => vi.fn())
vi.mock("aws-jwt-verify", () => ({
  CognitoJwtVerifier: {
    create: vi.fn(() => ({
      verify: mockVerify,
    })),
  },
}))

// Mock config
vi.mock("../../utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "APP_TABLE") return "ph-tax-table"
      if (key === "USER_POOL_ID") return "mock-pool-id"
      if (key === "CLIENT_ID") return "mock-client-id"
      if (key === "TZ") return "Asia/Manila"
      return ""
    }),
    isDevelopment: vi.fn(() => true),
  },
}))

// Mock logger
vi.mock("../../utils/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
  },
}))

// Mock Services
vi.mock("../../services/ar-aging.service", () => ({
  ArAgingService: {
    generateReport: vi.fn(),
  },
}))

vi.mock("../../services/ap-aging.service", () => ({
  ApAgingService: {
    generateApAgingReport: vi.fn(),
  },
}))

vi.mock("../../services/sales-report.service", () => ({
  SalesReportService: {
    generate: vi.fn(),
  },
}))

vi.mock("../../services/purchase-report.service", () => ({
  PurchaseReportService: {
    generate: vi.fn(),
  },
}))

vi.mock("../../services/dashboard.service", () => ({
  DashboardService: {
    generate: vi.fn(),
  },
}))

function authAs(role: string) {
  mockVerify.mockImplementation(async () => ({
    sub: "user-1",
    email: "user@example.com",
    "cognito:groups": [role],
  }))
}

const baseArReport = {
  asOfDate: "2026-08-06",
  generatedAt: "2026-08-06T00:00:00.000Z",
  totalOutstanding: 112,
  totalInvoiceCount: 1,
  buckets: [
    { key: "current", label: "Current", count: 1, totalOutstanding: 112 },
    { key: "days1To30", label: "1-30 Days", count: 0, totalOutstanding: 0 },
    { key: "days31To60", label: "31-60 Days", count: 0, totalOutstanding: 0 },
    { key: "days61To90", label: "61-90 Days", count: 0, totalOutstanding: 0 },
    { key: "over90", label: "Over 90 Days", count: 0, totalOutstanding: 0 },
  ],
  invoices: [
    {
      invoiceId: "invoice-1",
      invoiceNumber: "INV-260101-AAAA",
      customerName: "Acme Corp",
      customerTin: "123456789",
      invoiceDate: "2026-08-01",
      dueDate: "2026-08-15",
      grandTotal: 112,
      outstandingBalance: 112,
      daysPastDue: -9,
      bucket: "current",
    },
  ],
}

describe("Reports API Routes", () => {
  beforeEach(() => {
    mockVerify.mockReset()
    mockVerify.mockImplementation(async () => ({
      sub: "user-1",
      email: "user@example.com",
      "cognito:groups": ["Accountant"],
    }))
    vi.mocked(ArAgingService.generateReport).mockReset()
    vi.mocked(ApAgingService.generateApAgingReport).mockReset()
    vi.mocked(SalesReportService.generate).mockReset()
    vi.mocked(PurchaseReportService.generate).mockReset()
    vi.mocked(DashboardService.generate).mockReset()
  })

  describe("GET /reports/ar-aging", () => {
    it("returns 200 with the full report envelope on success", async () => {
      authAs("Accountant")
      vi.mocked(ArAgingService.generateReport).mockResolvedValue(baseArReport)

      const res = await app.request("/reports/ar-aging", {
        headers: { Authorization: "Bearer token" },
      })

      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.data).toEqual(baseArReport)
      expect(ArAgingService.generateReport).toHaveBeenCalledWith({
        asOf: undefined,
      })
    })

    it("passes the asOf query param through to the service", async () => {
      authAs("Accountant")
      vi.mocked(ArAgingService.generateReport).mockResolvedValue({
        ...baseArReport,
        asOfDate: "2026-06-01",
      })

      const res = await app.request("/reports/ar-aging?asOf=2026-06-01", {
        headers: { Authorization: "Bearer token" },
      })

      expect(res.status).toBe(200)
      expect(ArAgingService.generateReport).toHaveBeenCalledWith({
        asOf: "2026-06-01",
      })
    })

    it("returns 401 with no Authorization header", async () => {
      mockVerify.mockRejectedValueOnce(new Error("Missing header"))
      const res = await app.request("/reports/ar-aging")
      expect(res.status).toBe(401)
      expect(ArAgingService.generateReport).not.toHaveBeenCalled()
    })
  })

  describe("GET /reports/ap-aging", () => {
    it("returns 401 Unauthorized when missing Authorization header", async () => {
      mockVerify.mockRejectedValueOnce(new Error("Missing header"))
      const res = await app.request("/reports/ap-aging")
      expect(res.status).toBe(401)
    })

    it("returns AP aging report for authenticated user", async () => {
      authAs("Accountant")

      const mockApReport = {
        asOfDate: "2026-08-06",
        generatedAt: "2026-08-06T00:00:00.000Z",
        summaryTotals: {
          totalCurrent: 10000,
          totalDays1To30: 5000,
          totalDays31To60: 0,
          totalDays61To90: 0,
          totalDays90Plus: 0,
          grandTotalOutstanding: 15000,
          totalUnpaidInvoices: 2,
        },
        bySupplier: [],
      }
      vi.mocked(ApAgingService.generateApAgingReport).mockResolvedValueOnce(
        mockApReport as any
      )

      const res = await app.request("/reports/ap-aging?asOfDate=2026-08-06", {
        headers: {
          Authorization: "Bearer valid-token",
        },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({
        success: true,
        data: mockApReport,
      })
    })
  })

  describe("GET /reports/sales", () => {
    const baseSalesReport = {
      dateFrom: "2026-08-01",
      dateTo: "2026-08-31",
      generatedAt: "2026-08-31T00:00:00.000Z",
      filters: {},
      summary: {
        totalSales: 112,
        taxableSales: 100,
        vatableSales: 100,
        zeroRatedSales: 0,
        vatExemptSales: 0,
        outputVat: 12,
        transactionCount: 1,
      },
      transactions: [
        {
          invoiceId: "invoice-1",
          invoiceNumber: "INV-260801-AAAA",
          invoiceDate: "2026-08-01",
          customerName: "Acme Corp",
          status: "ISSUED",
          totalSales: 112,
          taxableSales: 100,
          vatableSales: 100,
          zeroRatedSales: 0,
          vatExemptSales: 0,
          outputVat: 12,
        },
      ],
    }

    it("returns the report envelope and forwards query filters", async () => {
      authAs("Accountant")
      vi.mocked(SalesReportService.generate).mockResolvedValue(baseSalesReport)

      const res = await app.request(
        "/reports/sales?dateFrom=2026-08-01&dateTo=2026-08-31&customerName=Acme&status=ISSUED",
        { headers: { Authorization: "Bearer token" } }
      )

      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.data).toEqual(baseSalesReport)
      expect(SalesReportService.generate).toHaveBeenCalledWith({
        dateFrom: "2026-08-01",
        dateTo: "2026-08-31",
        customerName: "Acme",
        status: "ISSUED",
      })
    })

    it("returns 400 when dateFrom is after dateTo", async () => {
      authAs("Accountant")
      const res = await app.request(
        "/reports/sales?dateFrom=2026-08-31&dateTo=2026-08-01",
        { headers: { Authorization: "Bearer token" } }
      )
      expect(res.status).toBe(400)
      expect(SalesReportService.generate).not.toHaveBeenCalled()
    })

    it("returns 400 for an invalid status filter", async () => {
      authAs("Accountant")
      const res = await app.request("/reports/sales?status=PAID", {
        headers: { Authorization: "Bearer token" },
      })
      expect(res.status).toBe(400)
      expect(SalesReportService.generate).not.toHaveBeenCalled()
    })
  })

  describe("GET /reports/purchases", () => {
    const basePurchaseReport = {
      dateFrom: "2026-08-01",
      dateTo: "2026-08-31",
      generatedAt: "2026-08-31T00:00:00.000Z",
      filters: {},
      summary: {
        totalPurchases: 112,
        taxablePurchases: 100,
        inputVat: 12,
        claimableInputVat: 12,
        expandedWithholdingTax: 2,
        netPayable: 110,
        transactionCount: 1,
      },
      transactions: [
        {
          purchaseInvoiceId: "purchase-1",
          invoiceNumber: "PI-260801-AAAA",
          invoiceDate: "2026-08-01",
          supplierId: "supp-001",
          supplierName: "Acme Suppliers",
          status: "POSTED",
          totalPurchases: 112,
          taxablePurchases: 100,
          inputVat: 12,
          claimableInputVat: 12,
          expandedWithholdingTax: 2,
          netPayable: 110,
        },
      ],
    }

    it("returns the report envelope and forwards query filters", async () => {
      authAs("Accountant")
      vi.mocked(PurchaseReportService.generate).mockResolvedValue(
        basePurchaseReport as any
      )

      const res = await app.request(
        "/reports/purchases?dateFrom=2026-08-01&dateTo=2026-08-31&supplierId=supp-001&status=POSTED",
        { headers: { Authorization: "Bearer token" } }
      )

      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.data).toEqual(basePurchaseReport)
      expect(PurchaseReportService.generate).toHaveBeenCalledWith({
        dateFrom: "2026-08-01",
        dateTo: "2026-08-31",
        supplierId: "supp-001",
        status: "POSTED",
      })
    })

    it("returns 400 when dateFrom is after dateTo", async () => {
      authAs("Accountant")
      const res = await app.request(
        "/reports/purchases?dateFrom=2026-08-31&dateTo=2026-08-01",
        { headers: { Authorization: "Bearer token" } }
      )
      expect(res.status).toBe(400)
      expect(PurchaseReportService.generate).not.toHaveBeenCalled()
    })

    it("returns 400 for an invalid purchase invoice status filter", async () => {
      authAs("Accountant")
      const res = await app.request("/reports/purchases?status=VOID", {
        headers: { Authorization: "Bearer token" },
      })
      expect(res.status).toBe(400)
      expect(PurchaseReportService.generate).not.toHaveBeenCalled()
    })
  })

  describe("GET /reports/dashboard", () => {
    const mockDashboardSummary = {
      dateFrom: "2026-08-01",
      dateTo: "2026-08-31",
      generatedAt: "2026-08-31T00:00:00.000Z",
      totalSales: 1120,
      totalPurchases: 560,
      outputVat: 120,
      inputVat: 60,
      netVatPayable: 60,
      totalWithholdingTax: 25,
      accountsReceivableBalance: 1120,
      accountsPayableBalance: 475,
      taxBreakdown: {
        taxableSales: 1000,
        zeroRatedSales: 0,
        vatExemptSales: 0,
      },
      arAgingSummary: [],
      apAgingSummary: {
        current: 475,
        days1To30: 0,
        days31To60: 0,
        days61To90: 0,
        over90: 0,
      },
    }

    it("returns dashboard summary envelope on success", async () => {
      authAs("Accountant")
      vi.mocked(DashboardService.generate).mockResolvedValue(
        mockDashboardSummary as any
      )

      const res = await app.request(
        "/reports/dashboard?dateFrom=2026-08-01&dateTo=2026-08-31",
        { headers: { Authorization: "Bearer token" } }
      )

      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.data).toEqual(mockDashboardSummary)
      expect(DashboardService.generate).toHaveBeenCalledWith({
        dateFrom: "2026-08-01",
        dateTo: "2026-08-31",
      })
    })

    it("returns 400 when dateFrom is after dateTo", async () => {
      authAs("Accountant")
      const res = await app.request(
        "/reports/dashboard?dateFrom=2026-08-31&dateTo=2026-08-01",
        { headers: { Authorization: "Bearer token" } }
      )
      expect(res.status).toBe(400)
      expect(DashboardService.generate).not.toHaveBeenCalled()
    })
  })
})
