import { describe, it, expect, vi, beforeEach } from "vitest"
import { ErrorCode } from "../../types"

const mockInvoice = {
  purchaseInvoiceId: "pi-123",
  supplierId: "supp-001",
  supplierInvoiceNumber: "INV-2026-001",
  supplierName: "Acme Supplies Corp",
  supplierTin: "123456789000",
  status: "DRAFT",
  invoiceDate: "2026-08-01",
  dueDate: "2026-08-31",
  lineItems: [],
  version: 1,
  createdBy: "user-1",
  createdAt: "2026-08-01T00:00:00.000Z",
}

const mockUser = {
  userId: "user-1",
  email: "accountant@example.com",
  groups: ["Accountant"],
  role: "Accountant",
}

const mockCreatePending = vi.hoisted(() => vi.fn())
const mockGetById = vi.hoisted(() => vi.fn())
const mockListByEntityKey = vi.hoisted(() => vi.fn())
const mockArchiveById = vi.hoisted(() => vi.fn())

const mockPresignedUpload = vi.hoisted(() => vi.fn())
const mockPresignedGet = vi.hoisted(() => vi.fn())

vi.mock("@ph-tax/shared", () => ({
  buildPurchaseInvoiceAttachmentKey: (
    invoiceId: string,
    attachmentId: string
  ) => `attachments/purchase-invoices/${invoiceId}/${attachmentId}/invoice.pdf`,
  AttachmentRepository: {
    createPending: mockCreatePending,
    getById: mockGetById,
    listByEntityKey: mockListByEntityKey,
    archiveById: mockArchiveById,
  },
  AttachmentStorage: {
    createPresignedUploadUrl: mockPresignedUpload,
    createPresignedGetUrl: mockPresignedGet,
  },
}))

vi.mock("../../services/purchase-invoice.service", () => ({
  PurchaseInvoiceService: { getById: vi.fn() },
}))

vi.mock("../../services/audit.service", () => ({
  AuditService: { log: vi.fn() },
}))

vi.mock("../../utils/config", () => ({
  config: {
    get: (key: string) => {
      if (key === "ATTACHMENTS_BUCKET") return "bucket"
      if (key === "PURCHASE_INVOICE_ATTACHMENT_MAX_BYTES")
        return 10 * 1024 * 1024
      return ""
    },
  },
}))

const { PurchaseInvoiceService } =
  await import("../../services/purchase-invoice.service")
const { AuditService } = await import("../../services/audit.service")
const { PurchaseInvoiceAttachmentService } =
  await import("../../services/purchase-invoice-attachment.service")

function activeInvoice() {
  return { ...mockInvoice, status: "DRAFT" } as any
}

function postedInvoice() {
  return { ...mockInvoice, status: "POSTED" } as any
}

describe("PurchaseInvoiceAttachmentService", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(PurchaseInvoiceService.getById).mockReset()
    mockCreatePending.mockReset()
    mockGetById.mockReset()
    mockListByEntityKey.mockReset()
    mockArchiveById.mockReset()
    mockPresignedUpload.mockReset()
    mockPresignedGet.mockReset()
  })

  describe("initiateUpload", () => {
    it("writes a PENDING record, returns a pre-signed URL, and audits", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        activeInvoice()
      )
      mockPresignedUpload.mockResolvedValue({
        url: "https://s3/put",
        expiresIn: 300,
        expiresAt: "2026-08-01T00:05:00.000Z",
      })
      mockCreatePending.mockResolvedValue({})

      const result = await PurchaseInvoiceAttachmentService.initiateUpload(
        "pi-123",
        {
          fileName: "invoice.pdf",
          contentType: "application/pdf",
          fileSizeBytes: 1024,
          contentMD5: "AAAAAAAAAAAAAAAAAAAAAA==",
        },
        mockUser
      )

      expect(result.attachmentId).toBeTruthy()
      expect(result.uploadUrl).toBe("https://s3/put")
      expect(result.expiresIn).toBe(300)
      expect(mockCreatePending).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: "PURCHASE_INVOICE",
          entityId: "pi-123",
          entityKey: "PURCHASE_INVOICE#pi-123",
          fileName: "invoice.pdf",
        })
      )
      expect(AuditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: "ATTACHMENT_UPLOAD_INITIATED",
          resource: "PURCHASE_INVOICE",
          entityId: "pi-123",
        })
      )
    })

    it("returns 404 when the invoice does not exist", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(null)

      await expect(
        PurchaseInvoiceAttachmentService.initiateUpload(
          "pi-missing",
          {
            fileName: "a.pdf",
            contentType: "application/pdf",
            fileSizeBytes: 1,
            contentMD5: "AAAAAAAAAAAAAAAAAAAAAA==",
          },
          mockUser
        )
      ).rejects.toMatchObject({
        statusCode: 404,
        code: ErrorCode.NOT_FOUND,
      })
    })

    it("rejects with PURCHASE_INVOICE_LOCKED when the invoice is posted/finalized", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        postedInvoice()
      )

      await expect(
        PurchaseInvoiceAttachmentService.initiateUpload(
          "pi-123",
          {
            fileName: "a.pdf",
            contentType: "application/pdf",
            fileSizeBytes: 1,
            contentMD5: "AAAAAAAAAAAAAAAAAAAAAA==",
          },
          mockUser
        )
      ).rejects.toMatchObject({
        statusCode: 409,
        code: ErrorCode.PURCHASE_INVOICE_LOCKED,
      })
    })

    it("rejects an unsupported content type", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        activeInvoice()
      )

      await expect(
        PurchaseInvoiceAttachmentService.initiateUpload(
          "pi-123",
          { fileName: "clip.gif", contentType: "image/gif", fileSizeBytes: 1 },
          mockUser
        )
      ).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCode.INVALID_INPUT,
      })
    })

    it("rejects an oversized file", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        activeInvoice()
      )

      await expect(
        PurchaseInvoiceAttachmentService.initiateUpload(
          "pi-123",
          {
            fileName: "huge.pdf",
            contentType: "application/pdf",
            fileSizeBytes: 11 * 1024 * 1024,
            contentMD5: "AAAAAAAAAAAAAAAAAAAAAA==",
          },
          mockUser
        )
      ).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCode.INVALID_INPUT,
      })
    })

    it("rejects a missing or malformed contentMD5", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        activeInvoice()
      )

      await expect(
        PurchaseInvoiceAttachmentService.initiateUpload(
          "pi-123",
          {
            fileName: "a.pdf",
            contentType: "application/pdf",
            fileSizeBytes: 1,
            contentMD5: "not-base64",
          },
          mockUser
        )
      ).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCode.INVALID_INPUT,
      })
    })
  })

  describe("list", () => {
    it("returns only active attachments by default, each with a presigned GET URL", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        activeInvoice()
      )
      mockListByEntityKey.mockResolvedValue([
        {
          attachmentId: "att-1",
          entityType: "PURCHASE_INVOICE",
          entityId: "pi-123",
          fileName: "a.pdf",
          contentType: "application/pdf",
          fileSizeBytes: 10,
          status: "CONFIRMED",
          uploadedByEmail: "accountant@example.com",
          createdAt: "2026-08-02T00:00:00.000Z",
          s3Key: "attachments/purchase-invoices/pi-123/att-1/a.pdf",
        },
      ])
      mockPresignedGet.mockResolvedValue({
        url: "https://example.com/get",
        expiresIn: 300,
        expiresAt: "2026-08-02T00:05:00.000Z",
      })

      const items = await PurchaseInvoiceAttachmentService.list(
        "pi-123",
        false,
        mockUser
      )

      expect(mockListByEntityKey).toHaveBeenCalledWith({
        entityKey: "PURCHASE_INVOICE#pi-123",
        includeArchived: false,
      })
      expect(items).toHaveLength(1)
      expect(items[0].url).toBe("https://example.com/get")
    })

    it("returns 404 when the invoice does not exist", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(null)

      await expect(
        PurchaseInvoiceAttachmentService.list("missing", false, mockUser)
      ).rejects.toMatchObject({ statusCode: 404, code: ErrorCode.NOT_FOUND })
    })

    it("passes includeArchived=true through (DS-01 retention regression)", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        activeInvoice()
      )
      mockListByEntityKey.mockResolvedValue([
        {
          attachmentId: "att-arch",
          entityId: "pi-123",
          entityType: "PURCHASE_INVOICE",
          fileName: "old.pdf",
          contentType: "application/pdf",
          fileSizeBytes: 10,
          status: "ARCHIVED",
          uploadedByEmail: "accountant@example.com",
          createdAt: "2026-08-01T00:00:00.000Z",
          s3Key: "attachments/purchase-invoices/pi-123/att-arch/old.pdf",
        },
      ])
      mockPresignedGet.mockResolvedValue({
        url: "https://example.com/get",
        expiresIn: 300,
        expiresAt: "2026-08-01T00:05:00.000Z",
      })

      const items = await PurchaseInvoiceAttachmentService.list(
        "pi-123",
        true,
        mockUser
      )

      expect(mockListByEntityKey).toHaveBeenCalledWith({
        entityKey: "PURCHASE_INVOICE#pi-123",
        includeArchived: true,
      })
      expect(items[0].status).toBe("ARCHIVED")
    })
  })

  describe("archive", () => {
    it("soft-deletes an attachment and audits it", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        activeInvoice()
      )
      mockGetById.mockResolvedValue({
        attachmentId: "att-1",
        entityId: "pi-123",
        entityType: "PURCHASE_INVOICE",
        status: "CONFIRMED",
      })
      mockArchiveById.mockResolvedValue({
        attachmentId: "att-1",
        status: "ARCHIVED",
      })

      const result = await PurchaseInvoiceAttachmentService.archive(
        "pi-123",
        "att-1",
        mockUser
      )

      expect(result).toBe(true)
      expect(AuditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: "ATTACHMENT_ARCHIVED",
          resource: "PURCHASE_INVOICE",
          entityId: "pi-123",
        })
      )
    })

    it("returns 404 when invoice is missing", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(null)

      await expect(
        PurchaseInvoiceAttachmentService.archive("missing", "att-1", mockUser)
      ).rejects.toMatchObject({ statusCode: 404, code: ErrorCode.NOT_FOUND })
    })

    it("returns 404 when the attachment does not belong to the invoice", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        activeInvoice()
      )
      mockGetById.mockResolvedValue({
        attachmentId: "att-x",
        entityId: "OTHER-INVOICE",
        entityType: "PURCHASE_INVOICE",
        status: "CONFIRMED",
      })

      await expect(
        PurchaseInvoiceAttachmentService.archive("pi-123", "att-x", mockUser)
      ).rejects.toMatchObject({ statusCode: 404, code: ErrorCode.NOT_FOUND })
    })

    it("rejects deletion after posting with ATTACHMENT_DELETE_NOT_ALLOWED_AFTER_POSTING", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        postedInvoice()
      )

      await expect(
        PurchaseInvoiceAttachmentService.archive("pi-123", "att-1", mockUser)
      ).rejects.toMatchObject({
        statusCode: 409,
        code: ErrorCode.ATTACHMENT_DELETE_NOT_ALLOWED_AFTER_POSTING,
      })
    })

    it("is idempotent - archiving an already-archived attachment succeeds", async () => {
      vi.mocked(PurchaseInvoiceService.getById).mockResolvedValue(
        activeInvoice()
      )
      mockGetById.mockResolvedValue({
        attachmentId: "att-1",
        entityId: "pi-123",
        entityType: "PURCHASE_INVOICE",
        status: "ARCHIVED",
      })
      mockArchiveById.mockResolvedValue({ status: "ARCHIVED" })

      const first = await PurchaseInvoiceAttachmentService.archive(
        "pi-123",
        "att-1",
        mockUser
      )
      const second = await PurchaseInvoiceAttachmentService.archive(
        "pi-123",
        "att-1",
        mockUser
      )

      expect(first).toBe(true)
      expect(second).toBe(true)
      expect(mockArchiveById).toHaveBeenCalledTimes(2)
    })
  })
})
