import { describe, it, expect, vi, beforeEach } from "vitest"
import { TaxRegisterService } from "../tax-register.service"
import { SalesReportService } from "../sales-report.service"
import { PurchaseReportService } from "../purchase-report.service"

vi.mock("../sales-report.service")
vi.mock("../purchase-report.service")

describe("TaxRegisterService", () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it("should generate tax register report aggregating sales and purchase tax data", async () => {
    vi.mocked(SalesReportService.generate).mockResolvedValue({
      dateFrom: "2026-08-01",
      dateTo: "2026-08-31",
      generatedAt: new Date().toISOString(),
      filters: {},
      summary: {
        totalSales: 112000,
        taxableSales: 100000,
        vatableSales: 100000,
        zeroRatedSales: 0,
        vatExemptSales: 0,
        outputVat: 12000,
        transactionCount: 1,
      },
      transactions: [
        {
          invoiceId: "inv-001",
          invoiceNumber: "SI-0001",
          invoiceDate: "2026-08-10",
          customerName: "Acme Corp",
          status: "ISSUED",
          totalSales: 112000,
          taxableSales: 100000,
          vatableSales: 100000,
          zeroRatedSales: 0,
          vatExemptSales: 0,
          outputVat: 12000,
        },
      ],
    })

    vi.mocked(PurchaseReportService.generate).mockResolvedValue({
      dateFrom: "2026-08-01",
      dateTo: "2026-08-31",
      generatedAt: new Date().toISOString(),
      filters: {},
      summary: {
        totalPurchases: 56000,
        taxablePurchases: 50000,
        vatablePurchases: 50000,
        zeroRatedPurchases: 0,
        vatExemptPurchases: 0,
        inputVat: 6000,
        claimableInputVat: 6000,
        expandedWithholdingTax: 1000,
        netPayable: 55000,
        transactionCount: 1,
      },
      transactions: [
        {
          purchaseInvoiceId: "pur-001",
          invoiceNumber: "SUPP-100",
          invoiceDate: "2026-08-12",
          supplierId: "sup-1",
          supplierName: "Global Supplies",
          status: "POSTED",
          totalPurchases: 56000,
          taxablePurchases: 50000,
          vatablePurchases: 50000,
          zeroRatedPurchases: 0,
          vatExemptPurchases: 0,
          inputVat: 6000,
          claimableInputVat: 6000,
          expandedWithholdingTax: 1000,
          netPayable: 55000,
        },
      ],
    })

    const report = await TaxRegisterService.generate({
      dateFrom: "2026-08-01",
      dateTo: "2026-08-31",
    })

    expect(report.summary.outputVat).toBe(12000)
    expect(report.summary.inputVat).toBe(6000)
    expect(report.summary.netVatPayable).toBe(6000)
    expect(report.summary.totalEwt).toBe(1000)
    expect(report.items.length).toBe(3) // 1 Output VAT, 1 Input VAT, 1 EWT
  })

  it("should filter items when taxType filter is supplied", async () => {
    vi.mocked(SalesReportService.generate).mockResolvedValue({
      dateFrom: "2026-08-01",
      dateTo: "2026-08-31",
      generatedAt: new Date().toISOString(),
      filters: {},
      summary: {
        totalSales: 112000,
        taxableSales: 100000,
        vatableSales: 100000,
        zeroRatedSales: 0,
        vatExemptSales: 0,
        outputVat: 12000,
        transactionCount: 1,
      },
      transactions: [
        {
          invoiceId: "inv-001",
          invoiceNumber: "SI-0001",
          invoiceDate: "2026-08-10",
          customerName: "Acme Corp",
          status: "ISSUED",
          totalSales: 112000,
          taxableSales: 100000,
          vatableSales: 100000,
          zeroRatedSales: 0,
          vatExemptSales: 0,
          outputVat: 12000,
        },
      ],
    })

    vi.mocked(PurchaseReportService.generate).mockResolvedValue({
      dateFrom: "2026-08-01",
      dateTo: "2026-08-31",
      generatedAt: new Date().toISOString(),
      filters: {},
      summary: {
        totalPurchases: 56000,
        taxablePurchases: 50000,
        vatablePurchases: 50000,
        zeroRatedPurchases: 0,
        vatExemptPurchases: 0,
        inputVat: 6000,
        claimableInputVat: 6000,
        expandedWithholdingTax: 1000,
        netPayable: 55000,
        transactionCount: 1,
      },
      transactions: [],
    })

    const report = await TaxRegisterService.generate({
      dateFrom: "2026-08-01",
      dateTo: "2026-08-31",
      taxType: "OUTPUT_VAT",
    })

    expect(report.items.length).toBe(1)
    expect(report.items[0].taxType).toBe("OUTPUT_VAT")
  })
})
