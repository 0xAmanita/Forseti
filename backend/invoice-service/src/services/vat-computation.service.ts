import { round2, multiply, sum } from "@ph-tax/shared"
import { LineItem, LineItemInput } from "../types"

export interface VatComputationResult {
  lineItems: LineItem[] // amount recalculated per line (quantity * unitPrice), vatType defaulted
  taxableSales: number
  zeroRatedSales: number
  vatExemptSales: number
  outputVat: number
  subtotal: number // taxableSales + zeroRatedSales + vatExemptSales
  grandTotal: number // taxableSales + outputVat + zeroRatedSales + vatExemptSales
}

export function computeInvoiceVat(
  rawLineItems: LineItemInput[],
  vatRate: number
): VatComputationResult {
  const lineItems: LineItem[] = rawLineItems.map((li) => ({
    ...li,
    vatType: li.vatType ?? "VATABLE",
    amount: multiply(li.quantity, li.unitPrice).toNumber(),
  }))

  const byType = (t: LineItem["vatType"]) =>
    lineItems.filter((li) => li.vatType === t).map((li) => li.amount)

  const taxableSales = round2(sum(byType("VATABLE")))
  const zeroRatedSales = round2(sum(byType("ZERO_RATED")))
  const vatExemptSales = round2(sum(byType("EXEMPT")))

  const outputVat = round2(multiply(taxableSales, vatRate))

  const subtotal = round2(sum([taxableSales, zeroRatedSales, vatExemptSales]))
  const grandTotal = round2(
    sum([taxableSales, outputVat, zeroRatedSales, vatExemptSales])
  )

  return {
    lineItems,
    taxableSales,
    zeroRatedSales,
    vatExemptSales,
    outputVat,
    subtotal,
    grandTotal,
  }
}
