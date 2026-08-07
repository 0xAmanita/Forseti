import { describe, it, expect, vi, beforeEach } from "vitest"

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
      if (key === "ATTACHMENTS_TABLE") return "ph-tax-attachments"
      if (key === "ATTACHMENTS_BUCKET") return "ph-tax-bucket"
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

vi.mock("../../services/purchase-invoice-attachment.service", () => ({
  PurchaseInvoiceAttachmentService: {
    initiateUpload: vi.fn(),
    list: vi.fn(),
    archive: vi.fn(),
  },
}))

vi.mock("../../services/purchase-invoice.service", () => ({
  PurchaseInvoiceService: { getById: vi.fn() },
}))

vi.mock("../../services/audit.service", () => ({
  AuditService: { log: vi.fn() },
}))

const { default: app } = await import("../../app")
const { PurchaseInvoiceAttachmentService } =
  await import("../../services/purchase-invoice-attachment.service")

function authAs(role: string) {
  mockVerify.mockResolvedValue({
    sub: "user-1",
    email: "accountant@example.com",
    "cognito:groups": [role],
  })
}

const validBody = {
  fileName: "supplier-invoice.pdf",
  contentType: "application/pdf",
  fileSizeBytes: 1024,
}

describe("Purchase Invoice Attachment Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authAs("Accountant")
  })

  describe("POST /purchase-invoices/:id/attachments", () => {
    it("returns a pre-signed upload URL for an active draft invoice", async () => {
      vi.mocked(
        PurchaseInvoiceAttachmentService.initiateUpload
      ).mockResolvedValue({
        attachmentId: "att-1",
        uploadUrl: "https://s3/put-url",
        expiresIn: 300,
      })

      const res = await app.request("/purchase-invoices/pi-123/attachments", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(validBody),
      })

      expect(res.status).toBe(201)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.attachmentId).toBe("att-1")
      expect(body.data.uploadUrl).toBe("https://s3/put-url")
      expect(body.data.expiresIn).toBe(300)
    })

    it("returns 404 when the invoice does not exist", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(
        PurchaseInvoiceAttachmentService.initiateUpload
      ).mockRejectedValue(
        new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
      )

      const res = await app.request("/purchase-invoices/nope/attachments", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(validBody),
      })

      expect(res.status).toBe(404)
      const body = await res.json()
      expect(body.code).toBe("NOT_FOUND")
    })

    it("returns 409 PURCHASE_INVOICE_LOCKED for a posted invoice", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(
        PurchaseInvoiceAttachmentService.initiateUpload
      ).mockRejectedValue(
        new AppError(
          409,
          ErrorCode.PURCHASE_INVOICE_LOCKED,
          "Purchase invoice is locked"
        )
      )

      const res = await app.request(
        "/purchase-invoices/pi-posted/attachments",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer valid-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(validBody),
        }
      )

      expect(res.status).toBe(409)
      const body = await res.json()
      expect(body.code).toBe("PURCHASE_INVOICE_LOCKED")
    })

    it("returns 400 for an unsupported content type", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(
        PurchaseInvoiceAttachmentService.initiateUpload
      ).mockRejectedValue(
        new AppError(400, ErrorCode.INVALID_INPUT, "Unsupported content type")
      )

      const res = await app.request("/purchase-invoices/pi-123/attachments", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...validBody, contentType: "image/gif" }),
      })

      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.code).toBe("INVALID_INPUT")
    })

    it("returns 400 for an oversized file", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(
        PurchaseInvoiceAttachmentService.initiateUpload
      ).mockRejectedValue(
        new AppError(400, ErrorCode.INVALID_INPUT, "File exceeds maximum size")
      )

      const res = await app.request("/purchase-invoices/pi-123/attachments", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...validBody,
          fileSizeBytes: 50 * 1024 * 1024,
        }),
      })

      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.code).toBe("INVALID_INPUT")
    })
  })

  describe("GET /purchase-invoices/:id/attachments", () => {
    it("lists active attachments with presigned GET URLs", async () => {
      vi.mocked(PurchaseInvoiceAttachmentService.list).mockResolvedValue([
        {
          attachmentId: "att-1",
          fileName: "supplier-invoice.pdf",
          contentType: "application/pdf",
          fileSizeBytes: 1024,
          status: "CONFIRMED",
          uploadedByEmail: "accountant@example.com",
          createdAt: "2026-08-02T00:00:00.000Z",
          url: "https://s3/get-url",
          expiresIn: 300,
        },
      ])

      const res = await app.request("/purchase-invoices/pi-123/attachments", {
        method: "GET",
        headers: { Authorization: "Bearer valid-token" },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.attachments).toHaveLength(1)
      expect(body.data.attachments[0].url).toBe("https://s3/get-url")
      expect(PurchaseInvoiceAttachmentService.list).toHaveBeenCalledWith(
        "pi-123",
        false,
        expect.any(Object)
      )
    })

    it("forwards includeArchived=true for retained records (DS-01)", async () => {
      vi.mocked(PurchaseInvoiceAttachmentService.list).mockResolvedValue([])

      await app.request(
        "/purchase-invoices/pi-123/attachments?includeArchived=true",
        { method: "GET", headers: { Authorization: "Bearer valid-token" } }
      )

      expect(PurchaseInvoiceAttachmentService.list).toHaveBeenCalledWith(
        "pi-123",
        true,
        expect.any(Object)
      )
    })

    it("returns 404 when the invoice does not exist", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(PurchaseInvoiceAttachmentService.list).mockRejectedValue(
        new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
      )

      const res = await app.request("/purchase-invoices/nope/attachments", {
        method: "GET",
        headers: { Authorization: "Bearer valid-token" },
      })

      expect(res.status).toBe(404)
    })
  })

  describe("DELETE /purchase-invoices/:id/attachments/:attachmentId", () => {
    it("soft-deletes (archives) an attachment", async () => {
      vi.mocked(PurchaseInvoiceAttachmentService.archive).mockResolvedValue(
        true
      )

      const res = await app.request(
        "/purchase-invoices/pi-123/attachments/att-1",
        { method: "DELETE", headers: { Authorization: "Bearer valid-token" } }
      )

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
    })

    it("returns 409 ATTACHMENT_DELETE_NOT_ALLOWED_AFTER_POSTING for posted invoices", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(PurchaseInvoiceAttachmentService.archive).mockRejectedValue(
        new AppError(
          409,
          ErrorCode.ATTACHMENT_DELETE_NOT_ALLOWED_AFTER_POSTING,
          "Cannot delete after posting"
        )
      )

      const res = await app.request(
        "/purchase-invoices/pi-posted/attachments/att-1",
        { method: "DELETE", headers: { Authorization: "Bearer valid-token" } }
      )

      expect(res.status).toBe(409)
      const body = await res.json()
      expect(body.code).toBe("ATTACHMENT_DELETE_NOT_ALLOWED_AFTER_POSTING")
    })

    it("returns 404 when the attachment does not belong to the invoice", async () => {
      const { AppError, ErrorCode } = await import("../../types")
      vi.mocked(PurchaseInvoiceAttachmentService.archive).mockRejectedValue(
        new AppError(404, ErrorCode.NOT_FOUND, "Attachment not found")
      )

      const res = await app.request(
        "/purchase-invoices/pi-123/attachments/att-x",
        { method: "DELETE", headers: { Authorization: "Bearer valid-token" } }
      )

      expect(res.status).toBe(404)
    })

    it("is idempotent - double archive still succeeds", async () => {
      vi.mocked(PurchaseInvoiceAttachmentService.archive).mockResolvedValue(
        true
      )

      const first = await app.request(
        "/purchase-invoices/pi-123/attachments/att-1",
        { method: "DELETE", headers: { Authorization: "Bearer valid-token" } }
      )
      const second = await app.request(
        "/purchase-invoices/pi-123/attachments/att-1",
        { method: "DELETE", headers: { Authorization: "Bearer valid-token" } }
      )

      expect(first.status).toBe(200)
      expect(second.status).toBe(200)
      expect(PurchaseInvoiceAttachmentService.archive).toHaveBeenCalledTimes(2)
    })
  })
})
