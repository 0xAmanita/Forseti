import { describe, it, expect, vi, beforeEach } from "vitest"
import { MemoService } from "../memo.service"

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
    log: vi.fn().mockResolvedValue(undefined),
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

describe("MemoService (Credit & Debit Memos - EOPT Act / BIR RR 7-2024)", () => {
  const mockIssuedInvoice = {
    PK: "INVOICE#inv-100",
    SK: "METADATA#inv-100",
    invoiceId: "inv-100",
    invoiceNumber: "INV-2026-0001",
    status: "ISSUED",
    customerTin: "123456789000",
    customerName: "Acme Trading Corp",
    vatRate: 0.12,
    subtotal: 10000,
    vatAmount: 1200,
    grandTotal: 11200,
  }

  const mockDraftInvoice = {
    ...mockIssuedInvoice,
    invoiceId: "inv-draft",
    status: "DRAFT",
  }

  beforeEach(() => {
    mockSend.mockReset()
  })

  describe("createCreditMemo", () => {
    it("successfully creates a Credit Memo for an ISSUED invoice", async () => {
      // GetCommand for invoice, QueryCommand for existing memos, PutCommand for new memo
      mockSend
        .mockResolvedValueOnce({ Item: mockIssuedInvoice }) // getInvoice
        .mockResolvedValueOnce({ Items: [] }) // listMemosForInvoice
        .mockResolvedValueOnce({}) // PutCommand
        .mockResolvedValueOnce({}) // UpdateCommand (invoice balance)

      const result = await MemoService.createCreditMemo(
        {
          originalInvoiceId: "inv-100",
          adjustedBaseAmount: 1000,
          reasonCode: "SALES_RETURN",
          reasonDescription: "Damaged item returned by customer",
        },
        "user-1",
        "user1@company.com",
        "Accountant"
      )

      expect(result.type).toBe("CREDIT")
      expect(result.originalInvoiceId).toBe("inv-100")
      expect(result.originalInvoiceNumber).toBe("INV-2026-0001")
      expect(result.adjustedBaseAmount).toBe(1000)
      expect(result.adjustedVatAmount).toBe(120) // 12% of 1000
      expect(result.totalAdjustmentAmount).toBe(1120)
      expect(result.memoNumber).toMatch(/^CM-/)
    })

    it("rejects Credit Memo creation when target invoice is in DRAFT status", async () => {
      mockSend.mockResolvedValueOnce({ Item: mockDraftInvoice })

      await expect(
        MemoService.createCreditMemo(
          {
            originalInvoiceId: "inv-draft",
            adjustedBaseAmount: 1000,
            reasonCode: "SALES_RETURN",
            reasonDescription: "Damaged item",
          },
          "user-1",
          "user1@company.com"
        )
      ).rejects.toThrowError(
        "Credit Memos can only be issued against invoices with 'ISSUED' status"
      )
    })

    it("rejects Credit Memo creation when total adjustment exceeds invoice balance (over-crediting protection)", async () => {
      const existingCreditMemo = {
        memoId: "cm-1",
        type: "CREDIT",
        adjustedBaseAmount: 9000,
        adjustedVatAmount: 1080,
        totalAdjustmentAmount: 10080, // Total invoice balance is 11200
      }

      mockSend
        .mockResolvedValueOnce({ Item: mockIssuedInvoice })
        .mockResolvedValueOnce({ Items: [existingCreditMemo] })

      // Attempting to add 2000 base + 240 VAT = 2240 total adjustment
      // Existing 10080 + 2240 = 12320 > 11200 invoice total
      await expect(
        MemoService.createCreditMemo(
          {
            originalInvoiceId: "inv-100",
            adjustedBaseAmount: 2000,
            reasonCode: "SALES_ALLOWANCE",
            reasonDescription: "Price concession",
          },
          "user-1",
          "user1@company.com"
        )
      ).rejects.toThrowError("exceeds remaining invoice balance")
    })
  })

  describe("createDebitMemo", () => {
    it("successfully creates a Debit Memo for an ISSUED invoice", async () => {
      mockSend
        .mockResolvedValueOnce({ Item: mockIssuedInvoice }) // getInvoice
        .mockResolvedValueOnce({}) // PutCommand (memo)
        .mockResolvedValueOnce({ Items: [] }) // listMemosForInvoice
        .mockResolvedValueOnce({}) // UpdateCommand (invoice balance)

      const result = await MemoService.createDebitMemo(
        {
          originalInvoiceId: "inv-100",
          adjustedBaseAmount: 500,
          reasonCode: "UNDERBILLING_CORRECTION",
          reasonDescription: "Underbilled freight charge",
        },
        "user-1",
        "user1@company.com",
        "Accountant"
      )

      expect(result.type).toBe("DEBIT")
      expect(result.originalInvoiceId).toBe("inv-100")
      expect(result.adjustedBaseAmount).toBe(500)
      expect(result.adjustedVatAmount).toBe(60) // 12% of 500
      expect(result.totalAdjustmentAmount).toBe(560)
      expect(result.memoNumber).toMatch(/^DM-/)
    })

    it("rejects Debit Memo creation when target invoice is in DRAFT status", async () => {
      mockSend.mockResolvedValueOnce({ Item: mockDraftInvoice })

      await expect(
        MemoService.createDebitMemo(
          {
            originalInvoiceId: "inv-draft",
            adjustedBaseAmount: 500,
            reasonCode: "UNDERBILLING_CORRECTION",
            reasonDescription: "Underbilled item",
          },
          "user-1",
          "user1@company.com"
        )
      ).rejects.toThrowError(
        "Debit Memos can only be issued against invoices with 'ISSUED' status"
      )
    })
  })

  describe("getMemo & listMemosForInvoice", () => {
    it("retrieves a memo by ID", async () => {
      const mockMemo = {
        PK: "MEMO#cm-100",
        SK: "METADATA#cm-100",
        memoId: "cm-100",
        memoNumber: "CM-123456",
        type: "CREDIT",
        totalAdjustmentAmount: 1120,
      }
      mockSend.mockResolvedValueOnce({ Item: mockMemo })

      const memo = await MemoService.getMemo("cm-100")
      expect(memo).toEqual(mockMemo)
    })

    it("lists all credit and debit memos linked to an invoice", async () => {
      const mockMemos = [
        { memoId: "cm-1", type: "CREDIT", totalAdjustmentAmount: 1120 },
        { memoId: "dm-1", type: "DEBIT", totalAdjustmentAmount: 560 },
      ]
      mockSend.mockResolvedValueOnce({ Items: mockMemos })

      const memos = await MemoService.listMemosForInvoice("inv-100")
      expect(memos).toHaveLength(2)
      expect(memos).toEqual(mockMemos)
    })
  })
})
