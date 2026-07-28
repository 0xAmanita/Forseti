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

export function getCurrentTimestamp(): string {
  return new Date().toISOString()
}
