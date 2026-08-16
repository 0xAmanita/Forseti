import { validateTIN } from "@ph-tax/shared"
import { ErrorCode, AppError, TaxType, TaxpayerClassification } from "../types"

const VALID_TAX_TYPES: TaxType[] = ["VAT", "Non-VAT"]
const VALID_CLASSIFICATIONS: TaxpayerClassification[] = [
  "Micro",
  "Small",
  "Medium",
  "Large",
]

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

export function assertValidTaxType(value: string): asserts value is TaxType {
  if (!VALID_TAX_TYPES.includes(value as TaxType)) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, "Invalid tax type", {
      field: "taxType",
      value,
      allowedValues: VALID_TAX_TYPES,
    })
  }
}

export function assertValidClassification(
  value: string
): asserts value is TaxpayerClassification {
  if (!VALID_CLASSIFICATIONS.includes(value as TaxpayerClassification)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Invalid taxpayer classification",
      {
        field: "taxpayerClassification",
        value,
        allowedValues: VALID_CLASSIFICATIONS,
      }
    )
  }
}

export function assertValidTIN(tin: string): void {
  const result = validateTIN(tin)
  if (!result.valid) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, result.message, {
      field: "tin",
    })
  }
}

export function assertValidRdoCode(code: string): void {
  if (!/^\d{3}$/.test(code)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "RDO code must contain exactly 3 digits",
      { field: "rdoCode" }
    )
  }
}

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/

export function assertValidEmail(email?: string): void {
  if (!email || email.trim() === "") return
  const clean = email.trim()
  if (!EMAIL_REGEX.test(clean)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Invalid email address format (e.g. finance@company.com)",
      { field: "email", value: email }
    )
  }
}

/**
 * Validates Philippine Mobile and Telephone / Landline numbers:
 * - Mobile: 09XXXXXXXXX (11 digits) or +639XXXXXXXXX / 639XXXXXXXXX
 * - Landline (Metro Manila): (02) 8XXX-XXXX / 028XXXXXXX (10 digits starting with 02) or +6328XXXXXXX
 * - Landline (Provincial): (0XX) XXX-XXXX / 0XXXXXXXXX (10 digits starting with 03-08) or +63XXXXXXXXX
 */
export function assertValidContactNumber(contact?: string): void {
  if (!contact || contact.trim() === "") return
  const raw = contact.trim()
  const digitsOnly = raw.replace(/[^0-9]/g, "")

  let localDigits = digitsOnly
  if (digitsOnly.startsWith("63") && digitsOnly.length >= 11) {
    localDigits = "0" + digitsOnly.slice(2)
  }

  const isMobile = /^09\d{9}$/.test(localDigits)
  const isLandline = /^0\d{9}$/.test(localDigits)

  if (!isMobile && !isLandline) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Invalid contact number. Must be a valid Philippine mobile number (e.g. 09171234567, +639171234567) or landline (e.g. (02) 8123-4567, 0281234567, (032) 123-4567)",
      { field: "contactNumber", value: contact }
    )
  }
}

export function getCurrentTimestamp(): string {
  return new Date().toISOString()
}
