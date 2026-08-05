import { describe, it, expect } from "vitest"
import { computeInvoiceVat } from "../vat-computation.service"
import { LineItemInput } from "../../types"

describe("computeInvoiceVat", () => {
  it("computes an all-VATABLE invoice at 12%", () => {
    const lineItems: LineItemInput[] = [
      {
        description: "Item A",
        quantity: 2,
        unitPrice: 500,
        vatType: "VATABLE",
      },
      {
        description: "Item B",
        quantity: 1,
        unitPrice: 1000,
        vatType: "VATABLE",
      },
    ]

    const result = computeInvoiceVat(lineItems, 0.12)

    expect(result.taxableSales).toBe(2000)
    expect(result.zeroRatedSales).toBe(0)
    expect(result.vatExemptSales).toBe(0)
    expect(result.outputVat).toBe(240)
    expect(result.subtotal).toBe(2000)
    expect(result.grandTotal).toBe(2240)
  })

  it("buckets a mixed invoice (VATABLE + ZERO_RATED + EXEMPT) independently", () => {
    const lineItems: LineItemInput[] = [
      {
        description: "Taxable",
        quantity: 1,
        unitPrice: 1000,
        vatType: "VATABLE",
      },
      {
        description: "Zero-rated",
        quantity: 1,
        unitPrice: 500,
        vatType: "ZERO_RATED",
      },
      { description: "Exempt", quantity: 1, unitPrice: 300, vatType: "EXEMPT" },
    ]

    const result = computeInvoiceVat(lineItems, 0.12)

    expect(result.taxableSales).toBe(1000)
    expect(result.zeroRatedSales).toBe(500)
    expect(result.vatExemptSales).toBe(300)
    expect(result.outputVat).toBe(120) // 12% of the VATABLE bucket only
    expect(result.subtotal).toBe(1800)
    expect(result.grandTotal).toBe(1920)
  })

  it("computes an all-ZERO_RATED invoice with zero taxable sales and zero output VAT", () => {
    const lineItems: LineItemInput[] = [
      {
        description: "Export sale",
        quantity: 3,
        unitPrice: 200,
        vatType: "ZERO_RATED",
      },
    ]

    const result = computeInvoiceVat(lineItems, 0.12)

    expect(result.taxableSales).toBe(0)
    expect(result.outputVat).toBe(0)
    expect(result.zeroRatedSales).toBe(600)
    expect(result.grandTotal).toBe(result.zeroRatedSales)
  })

  it("computes an all-EXEMPT invoice with zero taxable sales and zero output VAT", () => {
    const lineItems: LineItemInput[] = [
      {
        description: "Exempt sale",
        quantity: 2,
        unitPrice: 150,
        vatType: "EXEMPT",
      },
    ]

    const result = computeInvoiceVat(lineItems, 0.12)

    expect(result.taxableSales).toBe(0)
    expect(result.outputVat).toBe(0)
    expect(result.vatExemptSales).toBe(300)
    expect(result.grandTotal).toBe(result.vatExemptSales)
  })

  it("produces zero output VAT for a Non-VAT seller (vatRate 0) even with VATABLE lines", () => {
    const lineItems: LineItemInput[] = [
      { description: "Item", quantity: 1, unitPrice: 1000, vatType: "VATABLE" },
    ]

    const result = computeInvoiceVat(lineItems, 0)

    expect(result.taxableSales).toBe(1000)
    expect(result.outputVat).toBe(0)
    expect(result.grandTotal).toBe(1000)
  })

  it("does not throw and zeroes every field for an empty line item list", () => {
    const result = computeInvoiceVat([], 0.12)

    expect(result.lineItems).toEqual([])
    expect(result.taxableSales).toBe(0)
    expect(result.zeroRatedSales).toBe(0)
    expect(result.vatExemptSales).toBe(0)
    expect(result.outputVat).toBe(0)
    expect(result.subtotal).toBe(0)
    expect(result.grandTotal).toBe(0)
  })

  it("defaults an omitted vatType to VATABLE", () => {
    const lineItems: LineItemInput[] = [
      { description: "Legacy payload line", quantity: 1, unitPrice: 500 },
    ]

    const result = computeInvoiceVat(lineItems, 0.12)

    expect(result.lineItems[0].vatType).toBe("VATABLE")
    expect(result.taxableSales).toBe(500)
    expect(result.outputVat).toBe(60)
  })

  it("rounds a taxable sales boundary value half-up rather than truncating or banker's-rounding", () => {
    // 100.005 taxable sales at 12% -> outputVat rounds off the rounded 100.01 taxable figure.
    const lineItems: LineItemInput[] = [
      {
        description: "Line 1",
        quantity: 1,
        unitPrice: 100.0025,
        vatType: "VATABLE",
      },
      {
        description: "Line 2",
        quantity: 1,
        unitPrice: 0.0025,
        vatType: "VATABLE",
      },
    ]

    const result = computeInvoiceVat(lineItems, 0.12)

    expect(result.taxableSales).toBe(100.01) // round-half-up of 100.005
    expect(result.outputVat).toBe(12) // 100.01 * 0.12 = 12.0012 -> rounds to 12
  })

  it("sums many small line items without floating-point drift", () => {
    const lineItems: LineItemInput[] = Array.from({ length: 20 }, (_, i) => ({
      description: `Line ${i}`,
      quantity: 1,
      unitPrice: 0.1,
      vatType: "VATABLE" as const,
    }))

    const result = computeInvoiceVat(lineItems, 0.12)

    expect(result.taxableSales).toBe(2) // naive float sum would drift to 1.9999999999999998
    expect(result.outputVat).toBe(0.24)
  })
})
