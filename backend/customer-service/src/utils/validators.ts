import { validateTIN } from "@ph-tax/shared"
import { ErrorCode, AppError } from "../types"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^[0-9+\-() ]{5,50}$/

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

export function assertMaxLength(
  value: string,
  max: number,
  fieldName: string
): void {
  if (value.length > max) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      `${fieldName} must be ${max} characters or fewer`,
      { field: fieldName }
    )
  }
}

export function assertValidCustomerName(value: string): void {
  if (!value || value.trim() === "") {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "customerName is required",
      { field: "customerName" }
    )
  }

  assertMaxLength(value.trim(), 255, "customerName")
}

/** Only call this when a TIN was actually provided - TIN is optional overall. */
export function assertValidTIN(tin: string): void {
  const result = validateTIN(tin)
  if (!result.valid) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, result.message, {
      field: "tin",
    })
  }
}

export function assertValidEmail(value: string): void {
  if (value.length > 255 || !EMAIL_PATTERN.test(value)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "email must be a valid email address",
      { field: "email" }
    )
  }
}

export function assertValidPhone(value: string): void {
  if (!PHONE_PATTERN.test(value)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "phone must be 5-50 characters using digits, spaces, and + - ( ) only",
      { field: "phone" }
    )
  }
}

/** GSI sort key value for EntityNameIndex / MissingTinIndex - keep search case-insensitive. */
export function normalizeNameLower(customerName: string): string {
  return customerName.trim().toLowerCase()
}

export function getCurrentTimestamp(): string {
  return new Date().toISOString()
}
