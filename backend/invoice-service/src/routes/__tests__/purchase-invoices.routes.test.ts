import { describe, it, expect, vi, beforeEach } from "vitest"
import { PeriodLockedError } from "@ph-tax/shared"

const mockVerify = vi.hoisted(() => vi.fn())
vi.mock("aws-jwt-verify", () => ({
  CognitoJwtVerifier: {
    create: vi.fn(() => ({ verify: mockVerify })),
  },
}))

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
    isDevelopment: () => true,
  },
}))

vi.mock("../../utils/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
  },
}))

vi.mock("../../services/purchase-invoice.service", () => ({
  PurchaseInvoiceService: {
    create: vi.fn(),
    getById: vi.fn(),
    update: vi.fn(),
    search: vi.fn(),
    computeEwt: vi.fn(),
    validateVat: vi.fn(),
  },
}))

vi.mock("../../services/audit.service", () => ({
  AuditService: {
    logEvent: vi.fn(),
  },
}))

const { default: app } = await import("../../app")
const { PurchaseInvoiceService } =
  await import("../../services/purchase-invoice.service")

function authAs(role: string) {
  mockVerify.mockResolvedValue({
    sub: "user-1",
    email: "accountant@example.com",
    "cognito:groups": [role],
  })
}

const mockPurchaseInvoice = {
  purchaseInvoiceId: "pi-123",
  supplierId: "supp-001",
  supplierInvoiceNumber: "INV-2026-001",
  supplierName: "Acme Supplies Corp",
  supplierTin: "123456789000",
  status: "DRAFT",
  invoiceDate: "2026-08-01",
  dueDate: "2026-08-31",
  lineItems: [
    {
      description: "Office Paper",
      quantity: 10,
      unitPrice: 100,
      amount: 1000,
      vatType: "VATABLE",
      vatAmount: 120,
    },
  ],
  subtotal: 1000,
  taxableSales: 1000,
  zeroRatedSales: 0,
  vatExemptSales: 0,
  totalVatAmount: 120,
  totalWithholdingTax: 0,
  totalAmountDue: 1120,
  version: 1,
  createdBy: "user-1",
  createdAt: "2026-08-01T00:00:00.000Z",
}

describe("Purchase Invoices Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authAs("Accountant")
  })

  describe("POST /purchase-invoices", () => {
    it("creates a draft purchase invoice", async () => {
      vi.mocked(PurchaseInvoiceService.create).mockResolvedValue(
        mockPurchaseInvoice as any
      )

      const res = await app.request("/purchase-invoices", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          supplierId: "supp-001",
          supplierInvoiceNumber: "INV-2026-001",
          supplierName: "Acme Supplies Corp",
          supplierTin: "123456789000",
          invoiceDate: "2026-08-01",
          dueDate: "2026-08-31",
          lineItems: [
            {
              description: "Office Paper",
              quantity: 10,
              unitPrice: 100,
              vatType: "VATABLE",
            },
          ],
        }),
      })

      expect(res.status).toBe(201)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.purchaseInvoiceId).toBe("pi-123")
    })

    it("rejects creation if required fields are missing", async () => {
      const res = await app.request("/purchase-invoices", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          supplierId: "supp-001",
        }),
      })

      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.success).toBe(false)
      expect(body.code).toBe("INVALID_INPUT")
    })

    it("returns 423 when the invoice's period is locked", async () => {
      vi.mocked(PurchaseInvoiceService.create).mockRejectedValue(
        new PeriodLockedError({
          period: "2026-08",
          attemptedDate: "2026-08-01",
          action: "create purchase invoice",
        })
      )

      const res = await app.request("/purchase-invoices", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          supplierId: "supp-001",
          supplierInvoiceNumber: "INV-2026-001",
          supplierTin: "123456789000",
          invoiceDate: "2026-08-01",
          dueDate: "2026-08-31",
          lineItems: [
            {
              description: "Office Paper",
              quantity: 10,
              unitPrice: 100,
              vatType: "VATABLE",
            },
          ],
        }),
      })

      expect(res.status).toBe(423)
      const body = await res.json()
      expect(body.code).toBe("PERIOD_LOCKED")
      expect(body.details.period).toBe("2026-08")
    })
  })

  describe("GET /purchase-invoices", () => {
    it("lists/searches purchase invoices", async () => {
      vi.mocked(PurchaseInvoiceService.search).mockResolvedValue({
        items: [mockPurchaseInvoice as any],
        count: 1,
      })

      const res = await app.request("/purchase-invoices?supplierId=supp-001", {
        method: "GET",
        headers: { Authorization: "Bearer valid-token" },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.count).toBe(1)
    })
  })

  describe("GET /purchase-invoices/:id", () => {
    it("returns purchase invoice by ID", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        mockPurchaseInvoice as any
      )

      const res = await app.request("/purchase-invoices/pi-123", {
        method: "GET",
        headers: { Authorization: "Bearer valid-token" },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.purchaseInvoiceId).toBe("pi-123")
    })

    it("returns 404 if purchase invoice not found", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(null)

      const res = await app.request("/purchase-invoices/non-existent", {
        method: "GET",
        headers: { Authorization: "Bearer valid-token" },
      })

      expect(res.status).toBe(404)
      const body = await res.json()
      expect(body.success).toBe(false)
      expect(body.code).toBe("NOT_FOUND")
    })
  })

  describe("PATCH /purchase-invoices/:id", () => {
    it("updates draft purchase invoice", async () => {
      const updated = { ...mockPurchaseInvoice, notes: "Updated notes" }
      vi.mocked(PurchaseInvoiceService.update).mockResolvedValue(updated as any)

      const res = await app.request("/purchase-invoices/pi-123", {
        method: "PATCH",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ notes: "Updated notes" }),
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.notes).toBe("Updated notes")
    })

    it("returns 400 IMMUTABLE_RECORD error when attempting to update posted purchase invoice", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(PurchaseInvoiceService.update).mockRejectedValue(
        new AppError(
          400,
          ErrorCode.IMMUTABLE_RECORD,
          "Posted purchase invoices cannot be modified"
        )
      )

      const res = await app.request("/purchase-invoices/pi-posted", {
        method: "PATCH",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ notes: "Try to edit posted" }),
      })

      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.success).toBe(false)
      expect(body.code).toBe("IMMUTABLE_RECORD")
    })

    it("returns 423 when the invoice's period is locked", async () => {
      vi.mocked(PurchaseInvoiceService.update).mockRejectedValue(
        new PeriodLockedError({
          period: "2026-08",
          attemptedDate: "2026-08-01",
          action: "update purchase invoice",
        })
      )

      const res = await app.request("/purchase-invoices/pi-123", {
        method: "PATCH",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ notes: "Updated notes" }),
      })

      expect(res.status).toBe(423)
      const body = await res.json()
      expect(body.code).toBe("PERIOD_LOCKED")
      expect(body.details.period).toBe("2026-08")
    })
  })

  describe("POST /purchase-invoices/:id/compute-ewt", () => {
    it("computes and returns EWT for a purchase invoice", async () => {
      const mockComputation = {
        purchaseInvoiceId: "pi-123",
        supplierId: "supp-001",
        atcCode: "WC160",
        atcSource: "SUPPLIER_DEFAULT",
        ewtApplicable: true,
        ewtRate: 0.01,
        taxBase: 100000,
        withholdingAmount: 1000,
        supplierNetPayable: 111000,
        ewtComputedAt: "2026-08-06T00:00:00.000Z",
        ewtComputedBy: "user-1",
      }
      vi.mocked(PurchaseInvoiceService.computeEwt).mockResolvedValue(
        mockComputation as any
      )

      const res = await app.request("/purchase-invoices/pi-123/compute-ewt", {
        method: "POST",
        headers: { Authorization: "Bearer valid-token" },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.atcCode).toBe("WC160")
      expect(body.data.atcSource).toBe("SUPPLIER_DEFAULT")
      expect(body.data.withholdingAmount).toBe(1000)
      expect(body.data.supplierNetPayable).toBe(111000)
    })

    it("returns 404 if purchase invoice is not found", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(PurchaseInvoiceService.computeEwt).mockRejectedValue(
        new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
      )

      const res = await app.request(
        "/purchase-invoices/non-existent/compute-ewt",
        {
          method: "POST",
          headers: { Authorization: "Bearer valid-token" },
        }
      )

      expect(res.status).toBe(404)
      const body = await res.json()
      expect(body.success).toBe(false)
      expect(body.code).toBe("NOT_FOUND")
    })

    it("returns 422 when the ATC has no configured EWT rate", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(PurchaseInvoiceService.computeEwt).mockRejectedValue(
        new AppError(
          422,
          ErrorCode.TAX_RATE_NOT_CONFIGURED,
          "EWT rate for ATC 'WC999' is not configured as of 2026-08-01"
        )
      )

      const res = await app.request("/purchase-invoices/pi-123/compute-ewt", {
        method: "POST",
        headers: { Authorization: "Bearer valid-token" },
      })

      expect(res.status).toBe(422)
      const body = await res.json()
      expect(body.success).toBe(false)
      expect(body.code).toBe("TAX_RATE_NOT_CONFIGURED")
    })

    it("returns 423 when the invoice's period is locked", async () => {
      vi.mocked(PurchaseInvoiceService.computeEwt).mockRejectedValue(
        new PeriodLockedError({
          period: "2026-08",
          attemptedDate: "2026-08-01",
          action: "compute EWT",
        })
      )

      const res = await app.request("/purchase-invoices/pi-123/compute-ewt", {
        method: "POST",
        headers: { Authorization: "Bearer valid-token" },
      })

      expect(res.status).toBe(423)
      const body = await res.json()
      expect(body.code).toBe("PERIOD_LOCKED")
      expect(body.details.period).toBe("2026-08")
    })
  })

  describe("POST /purchase-invoices/:id/validate-vat", () => {
    it("successfully validates input VAT for a purchase invoice", async () => {
      const mockResult = {
        purchaseInvoiceId: "pi-123",
        supplierId: "supp-001",
        supplierTin: "123456789000",
        supplierVatRegistered: true,
        appliedVatRate: 0.12,
        totalBilledVat: 120,
        totalClaimableInputVat: 120,
        totalNonClaimableInputVat: 0,
        isValid: true,
        discrepancies: [],
        lineItemsValidation: [
          {
            lineIndex: 0,
            description: "Office Paper",
            quantity: 10,
            unitPrice: 100,
            amount: 1000,
            vatType: "VATABLE",
            billedVatAmount: 120,
            computedVatAmount: 120,
            claimableInputVat: 120,
            nonClaimableInputVat: 0,
            isVatValid: true,
          },
        ],
        validatedAt: "2026-08-01T00:00:00.000Z",
      }

      vi.mocked(PurchaseInvoiceService.validateVat).mockResolvedValue(
        mockResult as any
      )

      const res = await app.request("/purchase-invoices/pi-123/validate-vat", {
        method: "POST",
        headers: { Authorization: "Bearer valid-token" },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.isValid).toBe(true)
      expect(body.data.totalClaimableInputVat).toBe(120)
    })

    it("returns 404 when validating non-existent purchase invoice", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(PurchaseInvoiceService.validateVat).mockRejectedValue(
        new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
      )

      const res = await app.request(
        "/purchase-invoices/non-existent/validate-vat",
        {
          method: "POST",
          headers: { Authorization: "Bearer valid-token" },
        }
      )

      expect(res.status).toBe(404)
      const body = await res.json()
      expect(body.success).toBe(false)
      expect(body.code).toBe("NOT_FOUND")
    })

    it("returns 423 when the invoice's period is locked", async () => {
      vi.mocked(PurchaseInvoiceService.validateVat).mockRejectedValue(
        new PeriodLockedError({
          period: "2026-08",
          attemptedDate: "2026-08-01",
          action: "validate input VAT",
        })
      )

      const res = await app.request("/purchase-invoices/pi-123/validate-vat", {
        method: "POST",
        headers: { Authorization: "Bearer valid-token" },
      })

      expect(res.status).toBe(423)
      const body = await res.json()
      expect(body.code).toBe("PERIOD_LOCKED")
      expect(body.details.period).toBe("2026-08")
    })
  })
})
