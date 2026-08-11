/**
 * Purchase Invoice Attachment Service (PI-05 / DS-01 / DS-03)
 *
 * Orchestrates purchase-invoice-scoped attachments entirely on top of the
 * shared attachment persistence (DS-03): no S3 or DynamoDB logic lives here -
 * signing and record access are delegated to @ph-tax/shared's
 * AttachmentStorage / AttachmentRepository. Confirmations reuse the generic
 * attachment-service route and are intentionally not duplicated here.
 *
 * Retention rule (DS-01): "delete" is a soft-delete to ARCHIVED only; rows
 * and S3 objects are never physically removed.
 */

import { v4 as uuidv4 } from "uuid"
import {
  buildPurchaseInvoiceAttachmentKey,
  AttachmentRepository,
  AttachmentStorage,
} from "@ph-tax/shared"
import { config } from "../utils/config"
import { getCurrentTimestamp } from "../utils/validators"
import {
  AppError,
  ErrorCode,
  ContextUser,
  InitiatePurchaseInvoiceAttachmentResult,
  PurchaseInvoice,
  PurchaseInvoiceAttachmentListItem,
  PurchaseInvoiceAttachmentUploadRequest,
} from "../types"
import { PurchaseInvoiceService } from "./purchase-invoice.service"
import { AuditService } from "./audit.service"

const ALLOWED_CONTENT_TYPES = ["application/pdf", "image/jpeg", "image/png"]

function assertValidAttachmentRequest(
  request: PurchaseInvoiceAttachmentUploadRequest
): void {
  const { fileName, contentType, fileSizeBytes } = request

  if (typeof fileName !== "string" || fileName.trim().length === 0) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, "fileName is required", {
      field: "fileName",
    })
  }

  if (!ALLOWED_CONTENT_TYPES.includes(contentType)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Unsupported content type. Allowed: application/pdf, image/jpeg, image/png",
      { field: "contentType", allowedContentTypes: ALLOWED_CONTENT_TYPES }
    )
  }

  // The attachments bucket has Object Lock enabled (DS-01), so S3 requires a
  // Content-MD5 header on every PutObject. That header must be signed into the
  // pre-signed URL, so the caller has to provide the file's base64 MD5 before
  // the URL is generated.
  const md5Base64Pattern = /^[A-Za-z0-9+/]{22}==$/
  if (
    typeof request.contentMD5 !== "string" ||
    !md5Base64Pattern.test(request.contentMD5)
  ) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "contentMD5 must be a base64-encoded MD5 checksum",
      { field: "contentMD5" }
    )
  }

  const maxBytes = config.get("PURCHASE_INVOICE_ATTACHMENT_MAX_BYTES")
  if (
    typeof fileSizeBytes !== "number" ||
    !Number.isFinite(fileSizeBytes) ||
    fileSizeBytes <= 0
  ) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, "Invalid file size", {
      field: "fileSizeBytes",
    })
  }

  if (fileSizeBytes > maxBytes) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "File exceeds maximum allowed size",
      { field: "fileSizeBytes", maxBytes }
    )
  }
}

function assertInvoiceModifiable(invoice: PurchaseInvoice): void {
  if (invoice.status !== "DRAFT") {
    throw new AppError(
      409,
      ErrorCode.PURCHASE_INVOICE_LOCKED,
      "Attachments can only be changed on draft purchase invoices"
    )
  }
}

export class PurchaseInvoiceAttachmentService {
  /**
   * Initiate an upload: validate, write a PENDING record, and return a
   * short-lived pre-signed PUT URL. The caller then PUTs to S3 directly and
   * confirms via the generic attachment-service confirm route.
   */
  static async initiateUpload(
    purchaseInvoiceId: string,
    request: PurchaseInvoiceAttachmentUploadRequest,
    currentUser: ContextUser
  ): Promise<InitiatePurchaseInvoiceAttachmentResult> {
    const invoice = await PurchaseInvoiceService.getById(purchaseInvoiceId)
    if (!invoice) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
    }

    assertInvoiceModifiable(invoice)
    assertValidAttachmentRequest(request)

    const attachmentId = uuidv4()
    const s3Key = buildPurchaseInvoiceAttachmentKey(
      purchaseInvoiceId,
      attachmentId,
      request.fileName
    )
    const createdAt = getCurrentTimestamp()

    await AttachmentRepository.createPending({
      attachmentId,
      entityType: "PURCHASE_INVOICE",
      entityId: purchaseInvoiceId,
      entityKey: `PURCHASE_INVOICE#${purchaseInvoiceId}`,
      fileName: request.fileName,
      contentType: request.contentType,
      fileSizeBytes: request.fileSizeBytes,
      s3Bucket: config.get("ATTACHMENTS_BUCKET"),
      s3Key,
      uploadedBy: currentUser.userId,
      uploadedByEmail: currentUser.email,
      createdAt,
    })

    const { url: uploadUrl, expiresIn } =
      await AttachmentStorage.createPresignedUploadUrl(
        s3Key,
        request.contentType,
        request.contentMD5
      )

    await AuditService.log({
      entityId: purchaseInvoiceId,
      eventType: "ATTACHMENT_UPLOAD_INITIATED",
      actorId: currentUser.userId,
      actorEmail: currentUser.email,
      actorRole: currentUser.role,
      action: "INITIATE_PURCHASE_INVOICE_ATTACHMENT_UPLOAD",
      resource: "PURCHASE_INVOICE",
      afterState: {
        attachmentId,
        purchaseInvoiceId,
        fileName: request.fileName,
        contentType: request.contentType,
        fileSizeBytes: request.fileSizeBytes,
        status: "PENDING",
      },
    })

    return { attachmentId, uploadUrl, expiresIn }
  }

  /**
   * List attachments for a purchase invoice. Active [PENDING, CONFIRMED] by
   * default; pass includeArchived to also surface ARCHIVED rows (they are
   * retained per DS-01, never gone). Every item carries a fresh short-lived
   * pre-signed GET URL.
   */
  static async list(
    purchaseInvoiceId: string,
    includeArchived: boolean,
    _currentUser: ContextUser
  ): Promise<PurchaseInvoiceAttachmentListItem[]> {
    const invoice = await PurchaseInvoiceService.getById(purchaseInvoiceId)
    if (!invoice) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
    }

    const records = await AttachmentRepository.listByEntityKey({
      entityKey: `PURCHASE_INVOICE#${purchaseInvoiceId}`,
      includeArchived,
    })

    const items: PurchaseInvoiceAttachmentListItem[] = []
    for (const record of records) {
      const { url, expiresIn } = await AttachmentStorage.createPresignedGetUrl(
        record.s3Key
      )
      items.push({
        attachmentId: record.attachmentId,
        fileName: record.fileName,
        contentType: record.contentType,
        fileSizeBytes: record.fileSizeBytes,
        status: record.status,
        uploadedByEmail: record.uploadedByEmail,
        createdAt: record.createdAt,
        url,
        expiresIn,
      })
    }

    return items
  }

  /**
   * Soft-delete an attachment (DS-01). Enforces the "delete before posting"
   * rule: a posted/finalized purchase invoice and its attachments become
   * immutable and yield a 409.
   */
  static async archive(
    purchaseInvoiceId: string,
    attachmentId: string,
    currentUser: ContextUser
  ): Promise<boolean> {
    const invoice = await PurchaseInvoiceService.getById(purchaseInvoiceId)
    if (!invoice) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
    }

    if (invoice.status !== "DRAFT") {
      throw new AppError(
        409,
        ErrorCode.ATTACHMENT_DELETE_NOT_ALLOWED_AFTER_POSTING,
        "Attachments cannot be deleted from a posted/finalized purchase invoice"
      )
    }

    const attachment = await AttachmentRepository.getById(attachmentId)
    if (
      !attachment ||
      attachment.entityId !== purchaseInvoiceId ||
      attachment.entityType !== "PURCHASE_INVOICE"
    ) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Attachment not found")
    }

    const archivedAt = getCurrentTimestamp()
    const updated = await AttachmentRepository.archiveById(
      attachmentId,
      currentUser.userId,
      archivedAt
    )

    await AuditService.log({
      entityId: purchaseInvoiceId,
      eventType: "ATTACHMENT_ARCHIVED",
      actorId: currentUser.userId,
      actorEmail: currentUser.email,
      actorRole: currentUser.role,
      action: "ARCHIVE_PURCHASE_INVOICE_ATTACHMENT",
      resource: "PURCHASE_INVOICE",
      beforeState: { attachmentId, status: attachment.status },
      afterState: { attachmentId, status: "ARCHIVED" },
    })

    return updated !== null
  }
}
