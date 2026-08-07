import { validateTIN, round2 } from "@ph-tax/shared"
import {
  ErrorCode,
  AppError,
  PaymentMethod,
  Bir2307Status,
  PurchaseInvoiceLineItem,
  InputVatValidationResult,
  InputVatValidationDiscrepancy,
  InputVatLineItemValidation,
} from "../types"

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

export function assertValidCustomerTin(tin: string): void {
  const result = validateTIN(tin)
  if (!result.valid) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, result.message, {
      field: "customerTin",
    })
  }
}

export function assertValidVatRate(rate: number): void {
  if (rate < 0 || rate > 1) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "VAT rate must be between 0 and 1",
      { field: "vatRate" }
    )
  }
}

export function assertValidLineItems(
  items: { quantity: number; unitPrice: number }[]
): void {
  if (!items || items.length === 0) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "At least one line item is required"
    )
  }

  items.forEach((item, index) => {
    if (item.quantity <= 0) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Line item quantity must be greater than 0",
        { index, field: "quantity" }
      )
    }
    if (item.unitPrice < 0) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Line item unit price cannot be negative",
        { index, field: "unitPrice" }
      )
    }
  })
}

export function assertValidVoidReason(reason: unknown): void {
  if (typeof reason !== "string" || reason.trim().length === 0) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Void reason is required",
      {
        field: "reason",
      }
    )
  }
  if (reason.trim().length > 500) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Void reason must be 500 characters or fewer",
      { field: "reason" }
    )
  }
}

export function assertValidDates(invoiceDate: string, dueDate: string): void {
  const invoice = new Date(invoiceDate)
  const due = new Date(dueDate)

  if (isNaN(invoice.getTime())) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Invalid invoice date format",
      { field: "invoiceDate" }
    )
  }

  if (isNaN(due.getTime())) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Invalid due date format",
      { field: "dueDate" }
    )
  }

  if (due < invoice) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Due date must be on or after the invoice date"
    )
  }
}

export function getCurrentTimestamp(): string {
  return new Date().toISOString()
}

export function generateInvoiceNumber(): string {
  const now = new Date()
  const yymmdd = now.toISOString().slice(2, 10).replace(/-/g, "")
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase()
  return `INV-${yymmdd}-${rand}`
}

export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  "CASH",
  "BANK_TRANSFER",
  "CHECK",
  "ONLINE_TRANSFER",
]

export const BIR2307_STATUSES: readonly Bir2307Status[] = [
  "EXPECTED",
  "RECEIVED",
]

export function assertValidPaymentDate(paymentDate: string): void {
  if (!paymentDate || isNaN(new Date(paymentDate).getTime())) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Invalid payment date format",
      { field: "paymentDate" }
    )
  }
}

export function assertValidPaymentAmount(amount: unknown): void {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Payment amount must be a positive number",
      { field: "amount" }
    )
  }
}

export function assertValidEwtAmount(ewtAmount: unknown): void {
  if (typeof ewtAmount !== "number" || !Number.isFinite(ewtAmount)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "EWT amount must be a valid number",
      { field: "ewtAmount" }
    )
  }
  if (ewtAmount < 0) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "EWT amount cannot be negative",
      { field: "ewtAmount" }
    )
  }
}

export function assertValidEwtRate(ewtRate: unknown): void {
  if (typeof ewtRate !== "number" || !Number.isFinite(ewtRate)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "EWT rate must be a valid number",
      { field: "ewtRate" }
    )
  }
  if (ewtRate < 0 || ewtRate > 1) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "EWT rate must be between 0 and 1",
      { field: "ewtRate" }
    )
  }
}

export function assertValidPaymentMethod(method: unknown): void {
  if (
    typeof method !== "string" ||
    !PAYMENT_METHODS.includes(method as PaymentMethod)
  ) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "paymentMethod must be one of CASH, BANK_TRANSFER, CHECK, ONLINE_TRANSFER",
      { field: "paymentMethod", allowedValues: PAYMENT_METHODS }
    )
  }
}

export function assertValidBir2307Status(status: unknown): void {
  if (
    typeof status !== "string" ||
    !BIR2307_STATUSES.includes(status as Bir2307Status)
  ) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "bir2307Status must be one of EXPECTED, RECEIVED",
      { field: "bir2307Status", allowedValues: BIR2307_STATUSES }
    )
  }
}

export function assertValidPaymentReference(referenceNumber: string): void {
  if (!referenceNumber.trim()) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Reference number is required",
      { field: "referenceNumber" }
    )
  }
}

export function assertValidSupplierTin(tin: string): void {
  const result = validateTIN(tin)
  if (!result.valid) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, result.message, {
      field: "supplierTin",
    })
  }
}

export function assertValidPurchaseLineItems(
  items: { quantity: number; unitPrice: number; vatType?: string }[]
): void {
  if (!items || items.length === 0) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "At least one line item is required"
    )
  }

  const validVatTypes = ["VATABLE", "ZERO_RATED", "EXEMPT"]

  items.forEach((item, index) => {
    if (item.quantity <= 0) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Line item quantity must be greater than 0",
        { index, field: "quantity" }
      )
    }
    if (item.unitPrice < 0) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Line item unit price cannot be negative",
        { index, field: "unitPrice" }
      )
    }
    if (item.vatType && !validVatTypes.includes(item.vatType)) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        `Invalid line item vatType '${item.vatType}'. Must be one of: VATABLE, ZERO_RATED, EXEMPT`,
        { index, field: "vatType" }
      )
    }
  })
}

export function validatePurchaseInvoiceVatComputations(
  purchaseInvoiceId: string,
  supplierId: string,
  supplierTin: string,
  supplierVatRegistered: boolean,
  appliedVatRate: number,
  lineItems: PurchaseInvoiceLineItem[]
): InputVatValidationResult {
  let totalBilledVat = 0
  let totalClaimableInputVat = 0
  let totalNonClaimableInputVat = 0
  const discrepancies: InputVatValidationDiscrepancy[] = []
  const lineItemsValidation: InputVatLineItemValidation[] = []

  lineItems.forEach((item, index) => {
    const lineAmount = round2(item.quantity * item.unitPrice)
    const billedVatAmount = round2(item.vatAmount || 0)

    let computedVatAmount = 0
    if (item.vatType === "VATABLE") {
      computedVatAmount = round2(lineAmount * appliedVatRate)
    }

    const isVatValid = Math.abs(billedVatAmount - computedVatAmount) <= 0.01

    if (!isVatValid) {
      discrepancies.push({
        lineIndex: index,
        field: "vatAmount",
        expected: computedVatAmount,
        actual: billedVatAmount,
        message: `Line ${index + 1} VAT amount (${billedVatAmount}) does not match expected computed VAT (${computedVatAmount}) for VAT rate ${appliedVatRate}`,
      })
    }

    let lineClaimableVat = 0
    let lineNonClaimableVat = 0

    if (supplierVatRegistered && item.vatType === "VATABLE") {
      lineClaimableVat = billedVatAmount
    } else {
      lineNonClaimableVat = billedVatAmount
    }

    totalBilledVat = round2(totalBilledVat + billedVatAmount)
    totalClaimableInputVat = round2(totalClaimableInputVat + lineClaimableVat)
    totalNonClaimableInputVat = round2(
      totalNonClaimableInputVat + lineNonClaimableVat
    )

    lineItemsValidation.push({
      lineIndex: index,
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      amount: lineAmount,
      vatType: item.vatType,
      billedVatAmount,
      computedVatAmount,
      claimableInputVat: lineClaimableVat,
      nonClaimableInputVat: lineNonClaimableVat,
      isVatValid,
    })
  })

  const isValid = discrepancies.length === 0

  return {
    purchaseInvoiceId,
    supplierId,
    supplierTin,
    supplierVatRegistered,
    appliedVatRate,
    totalBilledVat,
    totalClaimableInputVat,
    totalNonClaimableInputVat,
    isValid,
    discrepancies,
    lineItemsValidation,
    validatedAt: getCurrentTimestamp(),
  }
}
