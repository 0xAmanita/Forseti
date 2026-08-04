/**
 * Validation Utilities for BIR Invoice Series
 */

import {
  AppError,
  ErrorCode,
  CreateSeriesInput,
  PatchSeriesInput,
  DocumentType,
  PermitType,
  SeriesStatus,
  VALID_DOCUMENT_TYPES,
  VALID_PERMIT_TYPES,
} from "../types"

const BRANCH_CODE_REGEX = /^\d{5}$/

/**
 * Get current ISO 8601 timestamp
 */
export function getCurrentTimestamp(): string {
  return new Date().toISOString()
}

/**
 * Validate that required fields exist and are not empty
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
      { missingFields: missing }
    )
  }
}

/**
 * Assert branch_code is a zero-padded 5-digit string (e.g. "00000", "00001")
 */
export function assertValidBranchCode(value: string): void {
  if (!BRANCH_CODE_REGEX.test(value)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      'branch_code must be a zero-padded 5-digit string (e.g. "00000", "00001")',
      { field: "branch_code", value }
    )
  }
}

/**
 * Assert document_type is one of the BIR-recognised types
 */
export function assertValidDocumentType(
  value: string
): asserts value is DocumentType {
  if (!VALID_DOCUMENT_TYPES.includes(value as DocumentType)) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, "Invalid document_type", {
      field: "document_type",
      value,
      allowedValues: VALID_DOCUMENT_TYPES,
    })
  }
}

/**
 * Assert permit_type is a valid BIR permit category
 */
export function assertValidPermitType(
  value: string
): asserts value is PermitType {
  if (!VALID_PERMIT_TYPES.includes(value as PermitType)) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, "Invalid permit_type", {
      field: "permit_type",
      value,
      allowedValues: VALID_PERMIT_TYPES,
    })
  }
}

/**
 * Assert numeric range is valid: range_start >= 1, range_end > range_start
 */
export function assertValidRange(rangeStart: number, rangeEnd: number): void {
  if (!Number.isInteger(rangeStart) || !Number.isInteger(rangeEnd)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "range_start and range_end must be integers",
      {
        fields: ["range_start", "range_end"],
      }
    )
  }

  if (rangeStart < 1) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "range_start must be >= 1",
      {
        field: "range_start",
        value: rangeStart,
      }
    )
  }

  if (rangeEnd <= rangeStart) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "range_end must be greater than range_start",
      {
        field: "range_end",
        value: rangeEnd,
        range_start: rangeStart,
      }
    )
  }
}

/**
 * Check whether two numeric ranges overlap (inclusive).
 * [a_start, a_end] overlaps [b_start, b_end] iff a_start <= b_end AND a_end >= b_start
 */
export function rangesOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart <= bEnd && aEnd >= bStart
}

/**
 * Validate full CREATE series input body
 */
export function validateCreateSeriesInput(input: unknown): CreateSeriesInput {
  if (typeof input !== "object" || input === null) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Request body must be a JSON object"
    )
  }

  const body = input as Record<string, unknown>

  validateRequiredFields(body, [
    "company_id",
    "branch_code",
    "document_type",
    "permit_type",
    "permit_reference",
    "range_start",
    "range_end",
  ])

  assertValidBranchCode(String(body.branch_code))
  assertValidDocumentType(String(body.document_type))
  assertValidPermitType(String(body.permit_type))
  assertValidRange(Number(body.range_start), Number(body.range_end))

  return {
    company_id: String(body.company_id),
    branch_code: String(body.branch_code),
    document_type: body.document_type as DocumentType,
    permit_type: body.permit_type as PermitType,
    permit_reference: String(body.permit_reference),
    range_start: Number(body.range_start),
    range_end: Number(body.range_end),
    series_prefix: body.series_prefix ? String(body.series_prefix) : undefined,
  }
}

/**
 * Validate PATCH series input body.
 * Requires `version` at minimum.
 */
export function validatePatchSeriesInput(input: unknown): PatchSeriesInput {
  if (typeof input !== "object" || input === null) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Request body must be a JSON object"
    )
  }

  const body = input as Record<string, unknown>

  if (body.version === undefined || body.version === null) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "version is required for PATCH",
      {
        field: "version",
      }
    )
  }

  if (!Number.isInteger(Number(body.version)) || Number(body.version) < 0) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "version must be a non-negative integer",
      {
        field: "version",
      }
    )
  }

  const patch: PatchSeriesInput = {
    version: Number(body.version),
  }

  // Optional status transition
  if (body.status !== undefined) {
    const validStatuses: SeriesStatus[] = ["ACTIVE", "CANCELLED", "LOCKED"]
    if (!validStatuses.includes(body.status as SeriesStatus)) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Invalid status transition target",
        {
          field: "status",
          value: body.status,
          allowedValues: validStatuses,
        }
      )
    }
    patch.status = body.status as string
  }

  // Cosmetic field (allowed on ACTIVE)
  if (body.series_prefix !== undefined) {
    patch.series_prefix = body.series_prefix
      ? String(body.series_prefix)
      : undefined
  }

  // DRAFT-only fields
  if (body.branch_code !== undefined) {
    assertValidBranchCode(String(body.branch_code))
    patch.branch_code = String(body.branch_code)
  }

  if (body.document_type !== undefined) {
    assertValidDocumentType(String(body.document_type))
    patch.document_type = String(body.document_type)
  }

  if (body.permit_type !== undefined) {
    assertValidPermitType(String(body.permit_type))
    patch.permit_type = String(body.permit_type)
  }

  if (body.permit_reference !== undefined) {
    patch.permit_reference = String(body.permit_reference)
  }

  if (body.range_start !== undefined || body.range_end !== undefined) {
    patch.range_start =
      body.range_start !== undefined ? Number(body.range_start) : undefined
    patch.range_end =
      body.range_end !== undefined ? Number(body.range_end) : undefined
  }

  return patch
}
