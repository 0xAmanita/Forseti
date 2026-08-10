import { describe, it, expect, vi, beforeEach } from "vitest"
import { PeriodLockedError } from "@ph-tax/shared"
import app from "../../app"
import { SupplierPaymentService } from "../../services/supplier-payment.service"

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

// Mock SupplierPaymentService
vi.mock("../../services/supplier-payment.service", () => ({
  SupplierPaymentService: {
    recordPayment: vi.fn(),
    listPaymentsForPurchaseInvoice: vi.fn(),
  },
}))

describe("Purchase Invoice Payment API Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("POST /purchase-invoices/:id/payments", () => {
    it("returns 401 Unauthorized when missing Authorization header", async () => {
      const res = await app.request("/purchase-invoices/pi-100/payments", {
        method: "POST",
      })
      expect(res.status).toBe(401)
    })

    it("allows authenticated user to record a supplier payment", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-100",
        email: "accountant@example.com",
        "cognito:groups": ["Accountant"],
      })

      const mockPayment = {
        paymentId: "pay-100",
        purchaseInvoiceId: "pi-100",
        amount: 4000,
        ewtAmount: 100,
        totalPaid: 4100,
        paymentMethod: "BANK_TRANSFER",
      }
      vi.mocked(SupplierPaymentService.recordPayment).mockResolvedValueOnce(
        mockPayment as any
      )

      const res = await app.request("/purchase-invoices/pi-100/payments", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          paymentDate: "2026-08-06",
          amount: 4000,
          ewtAmount: 100,
          paymentMethod: "BANK_TRANSFER",
        }),
      })

      expect(res.status).toBe(201)
      const body = await res.json()
      expect(body).toEqual({
        success: true,
        data: mockPayment,
      })
    })

    it("returns 423 when the purchase invoice's period is locked", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-100",
        email: "accountant@example.com",
        "cognito:groups": ["Accountant"],
      })

      vi.mocked(SupplierPaymentService.recordPayment).mockRejectedValueOnce(
        new PeriodLockedError({
          period: "2026-08",
          attemptedDate: "2026-08-06",
          action: "record supplier payment",
        })
      )

      const res = await app.request("/purchase-invoices/pi-100/payments", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          paymentDate: "2026-08-06",
          amount: 4000,
          paymentMethod: "BANK_TRANSFER",
        }),
      })

      expect(res.status).toBe(423)
      const body = await res.json()
      expect(body.code).toBe("PERIOD_LOCKED")
      expect(body.details.period).toBe("2026-08")
    })
  })

  describe("GET /purchase-invoices/:id/payments", () => {
    it("returns list of payments for purchase invoice", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-100",
        email: "accountant@example.com",
        "cognito:groups": ["Accountant"],
      })

      const mockPayments = [{ paymentId: "pay-100", amount: 4000 }]
      vi.mocked(
        SupplierPaymentService.listPaymentsForPurchaseInvoice
      ).mockResolvedValueOnce(mockPayments as any)

      const res = await app.request("/purchase-invoices/pi-100/payments", {
        headers: {
          Authorization: "Bearer valid-token",
        },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({
        success: true,
        data: mockPayments,
      })
    })
  })
})
