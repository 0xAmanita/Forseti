/**
 * Supplier Input Validators
 *
 * Integrates the shared TIN validator (@ph-tax/shared) and validates
 * BIR Aliquot Tax Codes (ATC) and supplier input fields.
 */

import { validateTIN } from "../../../shared/src/validation/tin"
import { AppError, ErrorCode, VatType, TaxpayerClassification } from "../types"

// Known valid BIR EWT ATC codes
const VALID_ATC_CODES = new Set([
  "WC160",
  "WI160",
  "WC100",
  "WI100",
  "WC157",
  "WI157",
  "WC140",
  "WI140",
  "WB080",
  "WB090",
  "WC110",
  "WI110",
  "WC120",
  "WI120",
  "WC130",
  "WI130",
])

/**
 * Validates and normalizes TIN input.
 * If TIN is provided, runs validateTIN() and returns normalized digits.
 * If TIN is empty or omitted, returns null (flagged as missing TIN).
 */
export function validateAndNormalizeTin(tin?: string | null): {
  normalizedTin: string | null
  missingTin: boolean
} {
  const tinResult = validateTIN(tin)

  if (tinResult.missing) {
    return { normalizedTin: null, missingTin: true }
  }

  if (!tinResult.valid) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      tinResult.message ||
        "Invalid TIN format. Must be a valid 9 or 12 digit Taxpayer Identification Number."
    )
  }

  return { normalizedTin: tinResult.normalized || null, missingTin: false }
}

/**
 * Validates BIR Aliquot Tax Code (ATC) against configured tax metadata.
 */
export function validateAtcCode(atcCode?: string): string | undefined {
  if (!atcCode || atcCode.trim() === "") {
    return undefined
  }

  const cleanAtc = atcCode.trim().toUpperCase()

  // Format check: 4-6 alphanumeric characters starting with W
  const isValidFormat = /^[A-Z0-9]{4,6}$/.test(cleanAtc)

  if (
    !isValidFormat ||
    (!VALID_ATC_CODES.has(cleanAtc) && !cleanAtc.startsWith("W"))
  ) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      `Invalid ATC code '${atcCode}'. Must be a valid BIR Aliquot Tax Code (e.g. WC160, WI160).`
    )
  }

  return cleanAtc
}

/**
 * Validates supplier VAT registration type.
 */
export function validateVatType(vatType?: string): VatType {
  if (!vatType) return "VAT_REGISTERED"

  const validTypes: VatType[] = ["VAT_REGISTERED", "NON_VAT", "EXEMPT"]
  if (!validTypes.includes(vatType as VatType)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      `Invalid vatType '${vatType}'. Allowed values: ${validTypes.join(", ")}`
    )
  }

  return vatType as VatType
}

/**
 * Validates taxpayer classification.
 */
export function validateTaxpayerClassification(
  classification?: string
): TaxpayerClassification {
  if (!classification) return "CORPORATION"

  const validClassifications: TaxpayerClassification[] = [
    "INDIVIDUAL",
    "CORPORATION",
  ]
  if (
    !validClassifications.includes(classification as TaxpayerClassification)
  ) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      `Invalid taxpayerClassification '${classification}'. Allowed values: ${validClassifications.join(", ")}`
    )
  }

  return classification as TaxpayerClassification
}
