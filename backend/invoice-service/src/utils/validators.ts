import { validateTIN } from "@ph-tax/shared"
import { ErrorCode, AppError } from "../types"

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

