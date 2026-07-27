/**
 * Validation Utilities
 */

import { isAttachmentEntityType, AttachmentEntityType } from "@ph-tax/shared"
import { ErrorCode, AppError } from "../types"

const ALLOWED_CONTENT_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
]

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024 // 25 MB

const MAX_ENTITY_ID_LENGTH = 128

/**
 * Validate required fields are present (not undefined, null, or empty string)
 */
export function validateRequiredFields<T extends object>(
  data: T,
  requiredFields: (keyof T)[]
): void {
  const missing = requiredFields.filter((field) => {
    const value = data[field]
    return value === undefined || value === null || value === ""
  })

  if (missing.length > 0) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Missing required fields",
      {
        missingFields: missing,
      }
    )
  }
}

/**
 * Validate entity type against the finalized allow-list and throw if invalid
 */
export function assertValidEntityType(
  value: string
): asserts value is AttachmentEntityType {
  if (!isAttachmentEntityType(value)) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, "Invalid entity type", {
      field: "entityType",
      value,
    })
  }
}

/**
 * Validate entity id: non-empty, bounded length, no path separators (it
 * feeds directly into the S3 key convention via buildAttachmentS3Key).
 */
export function assertValidEntityId(value: string): void {
  const isSafe =
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= MAX_ENTITY_ID_LENGTH &&
    !/[/\\]/.test(value)

  if (!isSafe) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, "Invalid entity id", {
      field: "entityId",
    })
  }
}

/**
 * Validate content type against the allow-list
 */
export function assertValidContentType(value: string): void {
  if (!ALLOWED_CONTENT_TYPES.includes(value)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Unsupported content type",
      {
        field: "contentType",
        allowedValues: ALLOWED_CONTENT_TYPES,
      }
    )
  }
}

/**
 * Validate file size against the configured maximum
 */
export function assertValidFileSize(value: number): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, "Invalid file size", {
      field: "fileSizeBytes",
    })
  }

  if (value > MAX_FILE_SIZE_BYTES) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "File exceeds maximum allowed size",
      { field: "fileSizeBytes", maxBytes: MAX_FILE_SIZE_BYTES }
    )
  }
}

/**
 * Get current ISO timestamp
 */
export function getCurrentTimestamp(): string {
  return new Date().toISOString()
}
