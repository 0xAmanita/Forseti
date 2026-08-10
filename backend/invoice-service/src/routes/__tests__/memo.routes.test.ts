import { describe, it, expect, vi, beforeEach } from "vitest"
import { PeriodLockedError } from "@ph-tax/shared"
import app from "../../app"
import { MemoService } from "../../services/memo.service"
import { Memo } from "../../types"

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

// Mock MemoService
vi.mock("../../services/memo.service", () => ({
  MemoService: {
    createCreditMemo: vi.fn(),
    createDebitMemo: vi.fn(),
    getMemo: vi.fn(),
    listMemosForInvoice: vi.fn(),
  },
}))

describe("Memo API Routes (Credit & Debit Memos)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("POST /credit-memos", () => {
    it("returns 401 Unauthorized when missing Authorization header", async () => {
      const res = await app.request("/credit-memos", { method: "POST" })
      expect(res.status).toBe(401)
    })

    it("allows authenticated user to create a Credit Memo", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-100",
        email: "accountant@example.com",
        "cognito:groups": ["Accountant"],
      })

      const mockMemo = {
        memoId: "cm-100",
        memoNumber: "CM-123456",
        type: "CREDIT",
        originalInvoiceId: "inv-100",
        adjustedBaseAmount: 1000,
        adjustedVatAmount: 120,
        totalAdjustmentAmount: 1120,
      }
      vi.mocked(MemoService.createCreditMemo).mockResolvedValueOnce(
        mockMemo as unknown as Memo
      )

      const res = await app.request("/credit-memos", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          originalInvoiceId: "inv-100",
          adjustedBaseAmount: 1000,
          reasonCode: "SALES_RETURN",
          reasonDescription: "Damaged item returned",
        }),
      })

      expect(res.status).toBe(201)
      const body = await res.json()
      expect(body).toEqual({
        success: true,
        data: mockMemo,
      })
    })

    it("returns 423 when the invoice's period is locked", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-100",
        email: "accountant@example.com",
        "cognito:groups": ["Accountant"],
      })

      vi.mocked(MemoService.createCreditMemo).mockRejectedValueOnce(
        new PeriodLockedError({
          period: "2026-08",
          attemptedDate: "2026-08-01",
          action: "create credit memo",
        })
      )

      const res = await app.request("/credit-memos", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          originalInvoiceId: "inv-100",
          adjustedBaseAmount: 1000,
          reasonCode: "SALES_RETURN",
          reasonDescription: "Damaged item returned",
        }),
      })

      expect(res.status).toBe(423)
      const body = await res.json()
      expect(body.code).toBe("PERIOD_LOCKED")
      expect(body.details.period).toBe("2026-08")
    })
  })

  describe("POST /debit-memos", () => {
    it("allows authenticated user to create a Debit Memo", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-100",
        email: "accountant@example.com",
        "cognito:groups": ["Accountant"],
      })

      const mockMemo = {
        memoId: "dm-100",
        memoNumber: "DM-123456",
        type: "DEBIT",
        originalInvoiceId: "inv-100",
        adjustedBaseAmount: 500,
        adjustedVatAmount: 60,
        totalAdjustmentAmount: 560,
      }
      vi.mocked(MemoService.createDebitMemo).mockResolvedValueOnce(
        mockMemo as unknown as Memo
      )

      const res = await app.request("/debit-memos", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          originalInvoiceId: "inv-100",
          adjustedBaseAmount: 500,
          reasonCode: "UNDERBILLING_CORRECTION",
          reasonDescription: "Underbilled freight",
        }),
      })

      expect(res.status).toBe(201)
      const body = await res.json()
      expect(body).toEqual({
        success: true,
        data: mockMemo,
      })
    })

    it("returns 423 when the invoice's period is locked", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-100",
        email: "accountant@example.com",
        "cognito:groups": ["Accountant"],
      })

      vi.mocked(MemoService.createDebitMemo).mockRejectedValueOnce(
        new PeriodLockedError({
          period: "2026-08",
          attemptedDate: "2026-08-01",
          action: "create debit memo",
        })
      )

      const res = await app.request("/debit-memos", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          originalInvoiceId: "inv-100",
          adjustedBaseAmount: 500,
          reasonCode: "UNDERBILLING_CORRECTION",
          reasonDescription: "Underbilled freight",
        }),
      })

      expect(res.status).toBe(423)
      const body = await res.json()
      expect(body.code).toBe("PERIOD_LOCKED")
      expect(body.details.period).toBe("2026-08")
    })
  })

  describe("GET /credit-memos/:id", () => {
    it("returns 404 when Credit Memo does not exist or is not of type CREDIT", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-100",
        email: "accountant@example.com",
        "cognito:groups": ["Accountant"],
      })

      vi.mocked(MemoService.getMemo).mockResolvedValueOnce(null)

      const res = await app.request("/credit-memos/non-existent", {
        headers: {
          Authorization: "Bearer valid-token",
        },
      })

      expect(res.status).toBe(404)
    })
  })

  describe("GET /sales-invoices/:id/memos", () => {
    it("returns list of Memos linked to an invoice", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-100",
        email: "accountant@example.com",
        "cognito:groups": ["Accountant"],
      })

      const mockMemos = [
        { memoId: "cm-1", type: "CREDIT", totalAdjustmentAmount: 1120 },
      ]
      vi.mocked(MemoService.listMemosForInvoice).mockResolvedValueOnce(
        mockMemos as unknown as Memo[]
      )

      const res = await app.request("/sales-invoices/inv-100/memos", {
        headers: {
          Authorization: "Bearer valid-token",
        },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({
        success: true,
        data: mockMemos,
      })
    })
  })
})
