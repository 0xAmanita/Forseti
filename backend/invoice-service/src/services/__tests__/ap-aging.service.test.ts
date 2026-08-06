import { describe, it, expect, vi, beforeEach } from "vitest"
import { ApAgingService } from "../ap-aging.service"

// Mock config
vi.mock("../../utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "APP_TABLE") return "ph-tax-table"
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

// Mock DynamoDB Client
const mockSend = vi.hoisted(() => vi.fn())
vi.mock("@aws-sdk/lib-dynamodb", async () => {
  const actual = await vi.importActual<Record<string, unknown>>(
    "@aws-sdk/lib-dynamodb"
  )
  return {
    ...actual,
    DynamoDBDocumentClient: {
      from: vi.fn(() => ({
        send: mockSend,
      })),
    },
  }
})

describe("ApAgingService (Accounts Payable Aging Report)", () => {
  beforeEach(() => {
    mockSend.mockReset()
  })

  it("generates AP Aging report categorizing invoices into aging buckets", async () => {
    const mockInvoices = [
      {
        entityType: "PURCHASE_INVOICE",
        purchaseInvoiceId: "pi-1",
        status: "POSTED",
        supplierId: "supp-001",
        supplierName: "Alpha Trading",
        supplierTin: "111222333000",
        dueDate: "2026-08-10", // Current (not overdue as of 2026-08-06)
        totalAmountDue: 10000,
        totalAmountPaid: 0,
        outstandingBalance: 10000,
      },
      {
        entityType: "PURCHASE_INVOICE",
        purchaseInvoiceId: "pi-2",
        status: "POSTED",
        supplierId: "supp-001",
        supplierName: "Alpha Trading",
        supplierTin: "111222333000",
        dueDate: "2026-07-20", // 17 days past due (1-30 days)
        totalAmountDue: 5000,
        totalAmountPaid: 0,
        outstandingBalance: 5000,
      },
      {
        entityType: "PURCHASE_INVOICE",
        purchaseInvoiceId: "pi-3",
        status: "POSTED",
        supplierId: "supp-002",
        supplierName: "Beta Corp",
        supplierTin: "444555666000",
        dueDate: "2026-06-01", // 66 days past due (61-90 days)
        totalAmountDue: 20000,
        totalAmountPaid: 0,
        outstandingBalance: 20000,
      },
    ]

    mockSend.mockResolvedValueOnce({ Items: mockInvoices })

    const report = await ApAgingService.generateApAgingReport("2026-08-06")

    expect(report.asOfDate).toBe("2026-08-06")
    expect(report.summaryTotals.totalUnpaidInvoices).toBe(3)
    expect(report.summaryTotals.grandTotalOutstanding).toBe(35000)
    expect(report.summaryTotals.totalCurrent).toBe(10000)
    expect(report.summaryTotals.totalDays1To30).toBe(5000)
    expect(report.summaryTotals.totalDays61To90).toBe(20000)

    expect(report.bySupplier).toHaveLength(2)
    const alphaGroup = report.bySupplier.find(
      (s) => s.supplierId === "supp-001"
    )
    expect(alphaGroup?.totalOutstanding).toBe(15000)
    expect(alphaGroup?.current).toBe(10000)
    expect(alphaGroup?.days1To30).toBe(5000)
  })
})
