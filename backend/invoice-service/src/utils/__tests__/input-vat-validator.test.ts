import { describe, it, expect } from "vitest"
import { validatePurchaseInvoiceVatComputations } from "../validators"
import { PurchaseInvoiceLineItem } from "../../types"

describe("validatePurchaseInvoiceVatComputations", () => {
  const sampleVatableLineItems: PurchaseInvoiceLineItem[] = [
    {
      description: "Office Supplies",
      quantity: 10,
      unitPrice: 100,
      amount: 1000,
      vatType: "VATABLE",
      vatAmount: 120, // 1000 * 0.12 = 120
    },
    {
      description: "IT Consulting Services",
      quantity: 1,
      unitPrice: 5000,
      amount: 5000,
      vatType: "VATABLE",
      vatAmount: 600, // 5000 * 0.12 = 600
    },
  ]

  it("calculates 100% claimable Input VAT when supplier is VAT-registered and line items are VATABLE with correct amounts", () => {
    const result = validatePurchaseInvoiceVatComputations(
      "PI-1001",
      "SUPP-001",
      "123456789000",
      true, // Supplier is VAT registered
      0.12,
      sampleVatableLineItems
    )

    expect(result.isValid).toBe(true)
    expect(result.supplierVatRegistered).toBe(true)
    expect(result.totalBilledVat).toBe(720)
    expect(result.totalClaimableInputVat).toBe(720)
    expect(result.totalNonClaimableInputVat).toBe(0)
    expect(result.discrepancies).toHaveLength(0)
    expect(result.lineItemsValidation).toHaveLength(2)
    expect(result.lineItemsValidation[0].claimableInputVat).toBe(120)
    expect(result.lineItemsValidation[0].nonClaimableInputVat).toBe(0)
    expect(result.lineItemsValidation[1].claimableInputVat).toBe(600)
    expect(result.lineItemsValidation[1].nonClaimableInputVat).toBe(0)
  })

  it("computes 100% non-claimable Input VAT when supplier is NOT VAT-registered", () => {
    const result = validatePurchaseInvoiceVatComputations(
      "PI-1002",
      "SUPP-002",
      "987654321000",
      false, // Supplier is NOT VAT registered
      0.12,
      sampleVatableLineItems
    )

    expect(result.isValid).toBe(true)
    expect(result.supplierVatRegistered).toBe(false)
    expect(result.totalBilledVat).toBe(720)
    expect(result.totalClaimableInputVat).toBe(0)
    expect(result.totalNonClaimableInputVat).toBe(720)
    expect(result.discrepancies).toHaveLength(0)
    expect(result.lineItemsValidation[0].claimableInputVat).toBe(0)
    expect(result.lineItemsValidation[0].nonClaimableInputVat).toBe(120)
  })

  it("flags discrepancy when billed line item VAT does not match computed 12% tax", () => {
    const invalidLineItems: PurchaseInvoiceLineItem[] = [
      {
        description: "Office Equipment",
        quantity: 1,
        unitPrice: 1000,
        amount: 1000,
        vatType: "VATABLE",
        vatAmount: 200, // Discrepancy: Should be 120, but billed as 200
      },
    ]

    const result = validatePurchaseInvoiceVatComputations(
      "PI-1003",
      "SUPP-001",
      "123456789000",
      true,
      0.12,
      invalidLineItems
    )

    expect(result.isValid).toBe(false)
    expect(result.discrepancies).toHaveLength(1)
    expect(result.discrepancies[0].lineIndex).toBe(0)
    expect(result.discrepancies[0].field).toBe("vatAmount")
    expect(result.discrepancies[0].expected).toBe(120)
    expect(result.discrepancies[0].actual).toBe(200)
  })

  it("handles EXEMPT and ZERO_RATED line items correctly", () => {
    const mixedLineItems: PurchaseInvoiceLineItem[] = [
      {
        description: "Agricultural Raw Produce",
        quantity: 50,
        unitPrice: 100,
        amount: 5000,
        vatType: "EXEMPT",
        vatAmount: 0,
      },
      {
        description: "Direct Export Shipment Freight",
        quantity: 1,
        unitPrice: 3000,
        amount: 3000,
        vatType: "ZERO_RATED",
        vatAmount: 0,
      },
    ]

    const result = validatePurchaseInvoiceVatComputations(
      "PI-1004",
      "SUPP-001",
      "123456789000",
      true,
      0.12,
      mixedLineItems
    )

    expect(result.isValid).toBe(true)
    expect(result.totalBilledVat).toBe(0)
    expect(result.totalClaimableInputVat).toBe(0)
    expect(result.totalNonClaimableInputVat).toBe(0)
  })
})
