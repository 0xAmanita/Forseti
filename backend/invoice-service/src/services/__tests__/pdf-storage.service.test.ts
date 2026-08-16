import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  PutObjectCommandInput,
  HeadObjectCommandInput,
  GetObjectCommandInput,
} from "@aws-sdk/client-s3"

const {
  send,
  getSignedUrl,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
} = vi.hoisted(() => {
  class PutObjectCommand {
    input: PutObjectCommandInput
    constructor(input: PutObjectCommandInput) {
      this.input = input
    }
  }
  class HeadObjectCommand {
    input: HeadObjectCommandInput
    constructor(input: HeadObjectCommandInput) {
      this.input = input
    }
  }
  class GetObjectCommand {
    input: GetObjectCommandInput
    constructor(input: GetObjectCommandInput) {
      this.input = input
    }
  }

  return {
    send: vi.fn(),
    getSignedUrl: vi.fn(),
    PutObjectCommand,
    HeadObjectCommand,
    GetObjectCommand,
  }
})

vi.mock("../../utils/config", () => ({
  config: {
    get: (key: string) => {
      const values: Record<string, string> = {
        REGION: "ap-southeast-1",
        SALES_INVOICE_PDF_BUCKET: "ph-tax-sales-invoice-pdfs-test",
      }
      return values[key] ?? ""
    },
    isDevelopment: () => false,
    isProduction: () => true,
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

vi.mock("@aws-sdk/client-s3", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-s3")>()
  return {
    ...actual,
    S3Client: vi.fn().mockImplementation(function () {
      return { send }
    }),
    PutObjectCommand,
    HeadObjectCommand,
    GetObjectCommand,
  }
})

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl,
}))

const { PdfStorageService } = await import("../pdf-storage.service")
const { S3ServiceException } = await import("@aws-sdk/client-s3")

beforeEach(() => {
  send.mockReset()
  getSignedUrl.mockReset()
})

describe("PdfStorageService", () => {
  describe("getCachedVersions", () => {
    it("returns null versions on a 404 HeadObjectCommand", async () => {
      send.mockRejectedValueOnce(
        new S3ServiceException({
          name: "NotFound",
          $fault: "client",
          $metadata: { httpStatusCode: 404 },
        })
      )

      const result = await PdfStorageService.getCachedVersions("invoice-1")

      expect(result).toEqual({ invoiceVersion: null, profileVersion: null })
      expect(send).toHaveBeenCalledWith(expect.any(HeadObjectCommand))
    })

    it("returns the parsed invoice-version and profile-version metadata values on success", async () => {
      send.mockResolvedValueOnce({
        Metadata: { "invoice-version": "3", "profile-version": "2" },
      })

      const result = await PdfStorageService.getCachedVersions("invoice-1")

      expect(result).toEqual({ invoiceVersion: 3, profileVersion: 2 })
    })

    it("returns a null profileVersion when the cached PDF predates profile tracking", async () => {
      send.mockResolvedValueOnce({ Metadata: { "invoice-version": "3" } })

      const result = await PdfStorageService.getCachedVersions("invoice-1")

      expect(result).toEqual({ invoiceVersion: 3, profileVersion: null })
    })

    it("rethrows non-404 S3 errors", async () => {
      send.mockRejectedValueOnce(
        new S3ServiceException({
          name: "InternalError",
          $fault: "server",
          $metadata: { httpStatusCode: 500 },
        })
      )

      await expect(
        PdfStorageService.getCachedVersions("invoice-1")
      ).rejects.toThrow()
    })
  })

  describe("putGeneratedPdf", () => {
    it("sends a PutObjectCommand with ContentType application/pdf and the right Metadata", async () => {
      send.mockResolvedValueOnce({})
      const bytes = new Uint8Array([1, 2, 3])

      await PdfStorageService.putGeneratedPdf("invoice-1", bytes, 5, 2)

      expect(send).toHaveBeenCalledWith(expect.any(PutObjectCommand))
      const command = send.mock.calls[0][0] as InstanceType<
        typeof PutObjectCommand
      >
      expect(command.input).toMatchObject({
        Bucket: "ph-tax-sales-invoice-pdfs-test",
        Key: "sales-invoices/invoice-1/invoice.pdf",
        ContentType: "application/pdf",
        Metadata: { "invoice-version": "5", "profile-version": "2" },
      })
    })
  })

  describe("createPresignedDownloadUrl", () => {
    it("calls getSignedUrl with a GetObjectCommand whose ResponseContentDisposition contains the filename", async () => {
      getSignedUrl.mockResolvedValueOnce("https://example.com/presigned")

      const result = await PdfStorageService.createPresignedDownloadUrl(
        "invoice-1",
        "INV-260101-AAAA.pdf"
      )

      expect(result.downloadUrl).toBe("https://example.com/presigned")
      expect(getSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(GetObjectCommand),
        { expiresIn: 300 }
      )
      const command = getSignedUrl.mock.calls[0][1] as InstanceType<
        typeof GetObjectCommand
      >
      expect(command.input.ResponseContentDisposition).toContain(
        "INV-260101-AAAA.pdf"
      )
      expect(command.input.Key).toBe("sales-invoices/invoice-1/invoice.pdf")
    })
  })
})
