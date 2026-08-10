import { describe, expect, it, vi, beforeEach } from "vitest"
import { DashboardService } from "../dashboard.service"
import { SalesReportService } from "../sales-report.service"
import { PurchaseReportService } from "../purchase-report.service"
import { ArAgingService } from "../ar-aging.service"
import { ApAgingService } from "../ap-aging.service"

vi.mock("../sales-report.service")
vi.mock("../purchase-report.service")
vi.mock("../ar-aging.service")
vi.mock("../ap-aging.service")

describe("DashboardService", () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it("calculates dashboard metrics correctly from sales, purchases, and aging services", async () => {
    vi.mocked(SalesReportService.generate).mockResolvedValue({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-31",
      generatedAt: "2026-01-31T00:00:00Z",
      filters: {},
      summary: {
        totalSales: 1120,
        vatableSales: 1000,
        zeroRatedSales: 0,
        vatExemptSales: 0,
        taxableSales: 1000,
        outputVat: 120,
      },
      transactions: [],
    })

    vi.mocked(PurchaseReportService.generate).mockResolvedValue({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-31",
      generatedAt: "2026-01-31T00:00:00Z",
      filters: {},
      summary: {
        totalPurchases: 560,
        taxablePurchases: 500,
        inputVat: 60,
        claimableInputVat: 60,
        expandedWithholdingTax: 25,
        netPayable: 475,
      },
      transactions: [],
    })

    vi.mocked(ArAgingService.generateReport).mockResolvedValue({
      asOf: "2026-01-31",
      generatedAt: "2026-01-31T00:00:00Z",
      totals: {
        totalGrandTotal: 1120,
        totalOutstanding: 1120,
      },
      buckets: [],
      invoices: [],
    })

    vi.mocked(ApAgingService.generateApAgingReport).mockResolvedValue({
      asOfDate: "2026-01-31",
      generatedAt: "2026-01-31T00:00:00Z",
      totals: {
        totalAmount: 560,
        totalOutstanding: 475,
        current: 475,
        days1To30: 0,
        days31To60: 0,
        days61To90: 0,
        over90: 0,
      },
      supplierGroups: [],
    })

    const summary = await DashboardService.generate({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-31",
    })

    expect(summary.totalSales).toBe(1120)
    expect(summary.totalPurchases).toBe(560)
    expect(summary.outputVat).toBe(120)
    expect(summary.inputVat).toBe(60)
    expect(summary.netVatPayable).toBe(60) // 120 - 60
    expect(summary.totalWithholdingTax).toBe(25)
    expect(summary.accountsReceivableBalance).toBe(1120)
    expect(summary.accountsPayableBalance).toBe(475)
  })

  it("handles zero transactions gracefully", async () => {
    vi.mocked(SalesReportService.generate).mockResolvedValue({
      dateFrom: "",
      dateTo: "9999-12-31",
      generatedAt: "",
      filters: {},
      summary: {
        totalSales: 0,
        vatableSales: 0,
        zeroRatedSales: 0,
        vatExemptSales: 0,
        taxableSales: 0,
        outputVat: 0,
      },
      transactions: [],
    })

    vi.mocked(PurchaseReportService.generate).mockResolvedValue({
      dateFrom: "",
      dateTo: "9999-12-31",
      generatedAt: "",
      filters: {},
      summary: {
        totalPurchases: 0,
        taxablePurchases: 0,
        inputVat: 0,
        claimableInputVat: 0,
        expandedWithholdingTax: 0,
        netPayable: 0,
      },
      transactions: [],
    })

    vi.mocked(ArAgingService.generateReport).mockResolvedValue({
      asOf: "",
      generatedAt: "",
      totals: { totalGrandTotal: 0, totalOutstanding: 0 },
      buckets: [],
      invoices: [],
    })

    vi.mocked(ApAgingService.generateApAgingReport).mockResolvedValue({
      asOfDate: "",
      generatedAt: "",
      totals: {
        totalAmount: 0,
        totalOutstanding: 0,
        current: 0,
        days1To30: 0,
        days31To60: 0,
        days61To90: 0,
        over90: 0,
      },
      supplierGroups: [],
    })

    const summary = await DashboardService.generate({})

    expect(summary.totalSales).toBe(0)
    expect(summary.totalPurchases).toBe(0)
    expect(summary.outputVat).toBe(0)
    expect(summary.inputVat).toBe(0)
    expect(summary.netVatPayable).toBe(0)
  })
})
