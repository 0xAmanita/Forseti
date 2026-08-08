import { AttachmentEntityType } from "./entity-types"

const UNSAFE_PATH_CHARS = /[/\\]/

function assertSafePathSegment(value: string, label: string): void {
  if (
    !value ||
    value === "." ||
    value === ".." ||
    UNSAFE_PATH_CHARS.test(value)
  ) {
    throw new Error(
      `Invalid ${label}: must be non-empty and contain no path separators`
    )
  }
}

/**
 * Reduces a client-supplied file name to a safe S3 key segment: strips any
 * directory components (so it can't escape the intended key prefix),
 * replaces characters outside a conservative safe set, and caps the length.
 */
export function sanitizeAttachmentFileName(fileName: string): string {
  const baseName = fileName.trim().split(/[/\\]/).pop() || ""
  const sanitized = baseName.replace(/[^a-zA-Z0-9._-]/g, "_")
  return sanitized.slice(0, 255) || "file"
}

export interface BuildAttachmentS3KeyParams {
  entityType: AttachmentEntityType
  entityId: string
  attachmentId: string
  fileName: string
}

/**
 * Builds a purchase-invoice-scoped S3 key (PI-05):
 * `attachments/purchase-invoices/{invoiceId}/{attachmentId}/{sanitizedFileName}`
 *
 * Kept separate from the shared `entityType/{entityId}/...` convention
 * because purchase-invoice attachments deliberately live under their own
 * `attachments/purchase-invoices/...` prefix.
 */
export function buildPurchaseInvoiceAttachmentKey(
  invoiceId: string,
  attachmentId: string,
  fileName: string
): string {
  assertSafePathSegment(invoiceId, "invoiceId")
  assertSafePathSegment(attachmentId, "attachmentId")

  return `attachments/purchase-invoices/${invoiceId}/${attachmentId}/${sanitizeAttachmentFileName(fileName)}`
}

/**
 * Canonical S3 key convention for attachments:
 * `{entityType}/{entityId}/{attachmentId}/{sanitizedFileName}`
 *
 * `entityId`/`attachmentId` are asserted safe (no path separators) rather
 * than silently sanitized, since mangling either would break lookups -
 * a malformed value here means the caller failed to validate upstream.
 */
export function buildAttachmentS3Key({
  entityType,
  entityId,
  attachmentId,
  fileName,
}: BuildAttachmentS3KeyParams): string {
  assertSafePathSegment(entityId, "entityId")
  assertSafePathSegment(attachmentId, "attachmentId")

  return `${entityType}/${entityId}/${attachmentId}/${sanitizeAttachmentFileName(fileName)}`
}
