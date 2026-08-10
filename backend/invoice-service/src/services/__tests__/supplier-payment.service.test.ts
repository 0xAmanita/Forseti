import { describe, it, expect, vi, beforeEach } from "vitest"
import { SupplierPaymentService } from "../supplier-payment.service"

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

// Mock AuditService
vi.mock("../audit.service", () => ({
  AuditService: {
    logEvent: vi.fn().mockResolvedValue(undefined),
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

// Mock the period-lock guard (TX-05) as a no-op - covered separately in
// period-enforcement.test.ts. The real guard would issue a BatchGetItem
// this file's mockSend queue is not set up to answer.
vi.mock("@ph-tax/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@ph-tax/shared")>()
  return {
    ...actual,
    assertPeriodOpen: vi.fn().mockResolvedValue(undefined),
    assertPeriodsOpen: vi.fn().mockResolvedValue(undefined),
  }
})

describe("SupplierPaymentService (Accounts Payable Payments)", () => {
  const mockPostedInvoice = {
    PK: "PURCHASE_INVOICE#pi-100",
    SK: "METADATA#pi-100",
    purchaseInvoiceId: "pi-100",
    supplierInvoiceNumber: "SINV-9876",
    supplierId: "supp-001",
    supplierName: "Acme Supplies Inc",
    status: "POSTED",
    totalAmountDue: 10000,
    totalAmountPaid: 0,
    outstandingBalance: 10000,
    paymentStatus: "UNPAID",
  }

  const mockDraftInvoice = {
    ...mockPostedInvoice,
    purchaseInvoiceId: "pi-draft",
    status: "DRAFT",
  }

  beforeEach(() => {
    mockSend.mockReset()
  })

  describe("recordPayment", () => {
    it("successfully records a partial payment", async () => {
      mockSend
        .mockResolvedValueOnce({ Item: mockPostedInvoice }) // getPurchaseInvoice
        .mockResolvedValueOnce({ Items: [] }) // listPaymentsForPurchaseInvoice
        .mockResolvedValueOnce({}) // PutCommand (payment)
        .mockResolvedValueOnce({}) // UpdateCommand (invoice balances)

      const result = await SupplierPaymentService.recordPayment(
        "pi-100",
        {
          paymentDate: "2026-08-06",
          amount: 4000,
          ewtAmount: 100,
          paymentMethod: "BANK_TRANSFER",
          referenceNumber: "REF-1001",
        },
        "user-1",
        "user1@company.com",
        "Accountant"
      )

      expect(result.purchaseInvoiceId).toBe("pi-100")
      expect(result.amount).toBe(4000)
      expect(result.ewtAmount).toBe(100)
      expect(result.totalPaid).toBe(4100)
      expect(result.paymentMethod).toBe("BANK_TRANSFER")
    })

    it("successfully records a full payment setting status to PAID", async () => {
      mockSend
        .mockResolvedValueOnce({ Item: mockPostedInvoice })
        .mockResolvedValueOnce({ Items: [] })
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})

      const result = await SupplierPaymentService.recordPayment(
        "pi-100",
        {
          paymentDate: "2026-08-06",
          amount: 10000,
          paymentMethod: "CASH",
        },
        "user-1",
        "user1@company.com"
      )

      expect(result.amount).toBe(10000)
      expect(result.totalPaid).toBe(10000)
    })

    it("rejects payment recording when invoice status is DRAFT", async () => {
      mockSend.mockResolvedValueOnce({ Item: mockDraftInvoice })

      await expect(
        SupplierPaymentService.recordPayment(
          "pi-draft",
          {
            paymentDate: "2026-08-06",
            amount: 1000,
            paymentMethod: "CASH",
          },
          "user-1",
          "user1@company.com"
        )
      ).rejects.toThrowError(
        "Payments cannot be recorded against purchase invoices with status 'DRAFT'"
      )
    })

    it("rejects payment exceeding current outstanding balance", async () => {
      const existingPayment = {
        paymentId: "pay-1",
        amount: 8000,
        ewtAmount: 0,
      }

      mockSend
        .mockResolvedValueOnce({ Item: mockPostedInvoice })
        .mockResolvedValueOnce({ Items: [existingPayment] })

      // Total due is 10000, 8000 already paid, remaining is 2000.
      // Attempting to pay 3000 should fail overpayment guard.
      await expect(
        SupplierPaymentService.recordPayment(
          "pi-100",
          {
            paymentDate: "2026-08-06",
            amount: 3000,
            paymentMethod: "CASH",
          },
          "user-1",
          "user1@company.com"
        )
      ).rejects.toThrowError("exceeds current outstanding balance")
    })
  })

  describe("listPaymentsForPurchaseInvoice", () => {
    it("returns all payments for a purchase invoice", async () => {
      const mockPayments = [
        { paymentId: "pay-1", amount: 4000, paymentMethod: "BANK_TRANSFER" },
      ]
      mockSend.mockResolvedValueOnce({ Items: mockPayments })

      const payments =
        await SupplierPaymentService.listPaymentsForPurchaseInvoice("pi-100")
      expect(payments).toHaveLength(1)
      expect(payments).toEqual(mockPayments)
    })
  })
})
