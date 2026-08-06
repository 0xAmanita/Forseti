/**
 * Memo Validation and Financial Calculation Utilities
 *
 * Compliant with Philippine BIR Revenue Regulations (RR) No. 7-2024 and EOPT Act (RA 11976).
 */

import { AppError, ErrorCode, MemoReasonCode } from "../types"

const VALID_REASON_CODES: Set<MemoReasonCode> = new Set([
  "SALES_RETURN",
  "SALES_ALLOWANCE",
  "PRICE_CORRECTION",
  "UNDERBILLING_CORRECTION",
  "OTHER",
])

/**
 * Standard 2-decimal place Half-Up rounding for monetary values
 */
export function halfUpRound(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export interface ValidatedMemoFinancials {
  adjustedBaseAmount: number
  adjustedVatAmount: number
  totalAdjustmentAmount: number
}

/**
 * Validates Memo payload input and calculates adjusted VAT and total adjustment amounts.
 *
 * @param adjustedBaseAmount Net of VAT base amount for the adjustment
 * @param adjustedVatAmount Optional explicit VAT amount. If omitted, calculated using vatRate.
 * @param vatRate Applicable invoice VAT rate (e.g., 0.12 for 12% Output VAT, 0 for Exempt/Zero-Rated)
 * @param reasonCode BIR-compliant reason code
 * @param reasonDescription Human-readable description of adjustment
 */
export function validateAndCalculateMemoInput(
  originalInvoiceId: string,
  adjustedBaseAmount: number,
  adjustedVatAmount: number | undefined,
  vatRate: number,
  reasonCode: string,
  reasonDescription: string
): ValidatedMemoFinancials {
  if (!originalInvoiceId || originalInvoiceId.trim() === "") {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "originalInvoiceId is required and cannot be empty"
    )
  }

  if (
    typeof adjustedBaseAmount !== "number" ||
    isNaN(adjustedBaseAmount) ||
    adjustedBaseAmount <= 0
  ) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "adjustedBaseAmount must be a positive number greater than zero"
    )
  }

  let finalVatAmount: number
  if (adjustedVatAmount !== undefined) {
    if (
      typeof adjustedVatAmount !== "number" ||
      isNaN(adjustedVatAmount) ||
      adjustedVatAmount < 0
    ) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "adjustedVatAmount must be a non-negative number"
      )
    }
    finalVatAmount = halfUpRound(adjustedVatAmount)
  } else {
    // Automatically calculate VAT portion based on applicable invoice VAT rate
    finalVatAmount = halfUpRound(adjustedBaseAmount * vatRate)
  }

  const roundedBaseAmount = halfUpRound(adjustedBaseAmount)
  const totalAdjustmentAmount = halfUpRound(roundedBaseAmount + finalVatAmount)

  if (!VALID_REASON_CODES.has(reasonCode as MemoReasonCode)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      `Invalid reasonCode '${reasonCode}'. Allowed BIR reason codes: ${Array.from(VALID_REASON_CODES).join(", ")}`
    )
  }

  if (!reasonDescription || reasonDescription.trim() === "") {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "reasonDescription is required and cannot be empty"
    )
  }

  return {
    adjustedBaseAmount: roundedBaseAmount,
    adjustedVatAmount: finalVatAmount,
    totalAdjustmentAmount,
  }
}
