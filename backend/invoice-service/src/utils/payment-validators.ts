/**
 * Supplier Payment Validation & AP Aging Math Utilities
 *
 * Compliant with Philippine BIR tax reporting and statutory Accounts Payable standards.
 */

import { round2 } from "@ph-tax/shared"
import {
  AppError,
  ErrorCode,
  PaymentMethod,
  PaymentStatus,
  RecordSupplierPaymentRequest,
} from "../types"

const VALID_PAYMENT_METHODS: Set<PaymentMethod> = new Set([
  "CASH",
  "BANK_TRANSFER",
  "CHECK",
  "ONLINE_TRANSFER",
])

export interface ValidatedSupplierPaymentFinancials {
  amount: number
  ewtAmount: number
  totalSettlementAmount: number
}

/**
 * Validates RecordSupplierPaymentRequest payload
 */
export function validateRecordSupplierPaymentInput(
  input: RecordSupplierPaymentRequest
): ValidatedSupplierPaymentFinancials {
  if (!input.paymentDate || isNaN(Date.parse(input.paymentDate))) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "paymentDate is required and must be a valid date string"
    )
  }

  if (
    typeof input.amount !== "number" ||
    isNaN(input.amount) ||
    input.amount <= 0
  ) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "amount must be a positive number greater than zero"
    )
  }

  let ewt = 0
  if (input.ewtAmount !== undefined) {
    if (
      typeof input.ewtAmount !== "number" ||
      isNaN(input.ewtAmount) ||
      input.ewtAmount < 0
    ) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "ewtAmount must be a non-negative number"
      )
    }
    ewt = round2(input.ewtAmount)
  }

  if (!input.paymentMethod || !VALID_PAYMENT_METHODS.has(input.paymentMethod)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      `Invalid paymentMethod '${input.paymentMethod}'. Allowed methods: ${Array.from(VALID_PAYMENT_METHODS).join(", ")}`
    )
  }

  const roundedAmount = round2(input.amount)
  const totalSettlementAmount = round2(roundedAmount + ewt)

  return {
    amount: roundedAmount,
    ewtAmount: ewt,
    totalSettlementAmount,
  }
}

/**
 * Determines payment status based on original total amount due and total settled (paid + EWT).
 */
export function evaluatePaymentStatus(
  totalAmountDue: number,
  totalSettled: number
): {
  outstandingBalance: number
  paymentStatus: PaymentStatus
} {
  const roundedDue = round2(totalAmountDue)
  const roundedSettled = round2(totalSettled)
  const rawBalance = round2(roundedDue - roundedSettled)
  const outstandingBalance = rawBalance < 0 ? 0 : rawBalance

  let paymentStatus: PaymentStatus
  if (outstandingBalance <= 0) {
    paymentStatus = "PAID"
  } else if (roundedSettled > 0) {
    paymentStatus = "PARTIALLY_PAID"
  } else {
    paymentStatus = "UNPAID"
  }

  return {
    outstandingBalance,
    paymentStatus,
  }
}

export type ApAgingCategory =
  "current" | "days1To30" | "days31To60" | "days61To90" | "days90Plus"

/**
 * Calculates AP aging bucket category based on invoice due date vs asOfDate.
 */
export function calculateApAgingCategory(
  dueDate: string,
  asOfDate: string
): ApAgingCategory {
  const due = new Date(dueDate).getTime()
  const asOf = new Date(asOfDate).getTime()

  // Calculate days past due
  const diffMs = asOf - due
  const daysPastDue = Math.floor(diffMs / (1000 * 60 * 60 * 24))

  if (daysPastDue <= 0) {
    return "current"
  } else if (daysPastDue <= 30) {
    return "days1To30"
  } else if (daysPastDue <= 60) {
    return "days31To60"
  } else if (daysPastDue <= 90) {
    return "days61To90"
  } else {
    return "days90Plus"
  }
}
