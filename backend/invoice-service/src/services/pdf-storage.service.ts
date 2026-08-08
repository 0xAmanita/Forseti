import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  S3ServiceException,
} from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { config } from "../utils/config"
import { logger } from "../utils/logger"

const client = new S3Client({ region: config.get("REGION") })
const BUCKET = config.get("SALES_INVOICE_PDF_BUCKET")
const DOWNLOAD_URL_EXPIRY_SECONDS = 5 * 60 // matches attachment-service's upload URL TTL convention

function buildPdfS3Key(invoiceId: string): string {
  return `sales-invoices/${invoiceId}/invoice.pdf`
}

export interface PresignedDownload {
  downloadUrl: string
  expiresAt: string
}

export class PdfStorageService {
  /** Returns the invoice `version` the currently-stored PDF was generated from, or null if no PDF exists yet. */
  static async getCachedVersion(invoiceId: string): Promise<number | null> {
    try {
      const result = await client.send(
        new HeadObjectCommand({ Bucket: BUCKET, Key: buildPdfS3Key(invoiceId) })
      )
      const raw = result.Metadata?.["invoice-version"]
      return raw ? parseInt(raw, 10) : null
    } catch (error) {
      if (
        error instanceof S3ServiceException &&
        (error.name === "NotFound" || error.$metadata.httpStatusCode === 404)
      ) {
        return null
      }
      logger.error("Failed to check cached invoice PDF", error, { invoiceId })
      throw error
    }
  }

  static async putGeneratedPdf(
    invoiceId: string,
    bytes: Uint8Array,
    invoiceVersion: number
  ): Promise<void> {
    await client.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: buildPdfS3Key(invoiceId),
        Body: bytes,
        ContentType: "application/pdf",
        Metadata: { "invoice-version": String(invoiceVersion) },
      })
    )
  }

  static async createPresignedDownloadUrl(
    invoiceId: string,
    downloadFileName: string
  ): Promise<PresignedDownload> {
    const command = new GetObjectCommand({
      Bucket: BUCKET,
      Key: buildPdfS3Key(invoiceId),
      ResponseContentDisposition: `attachment; filename="${downloadFileName}"`,
      ResponseContentType: "application/pdf",
    })

    const downloadUrl = await getSignedUrl(client, command, {
      expiresIn: DOWNLOAD_URL_EXPIRY_SECONDS,
    })

    const expiresAt = new Date(
      Date.now() + DOWNLOAD_URL_EXPIRY_SECONDS * 1000
    ).toISOString()

    return { downloadUrl, expiresAt }
  }
}
