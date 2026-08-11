import type { WithholdingTransaction } from "../types"

export const UNCLASSIFIED_ATC = "UNCLASSIFIED"

export function normalizeAtcCode(raw?: string): string | undefined {
  const trimmed = raw?.trim().toUpperCase()
  return trimmed && trimmed.length > 0 ? trimmed : undefined
}

export function resolveAtcForInvoice(
  inv: Record<string, unknown>,
  supplier?: Record<string, unknown>
): { atcCode: string; atcSource: WithholdingTransaction["atcSource"] } {
  const normalized = {
    ewtAtcCode: normalizeAtcCode(inv.ewtAtcCode as string | undefined),
    atcCode: normalizeAtcCode(inv.atcCode as string | undefined),
    supplierDefaultAtcCode: normalizeAtcCode(
      supplier?.defaultAtcCode as string | undefined
    ),
  }

  if (normalized.ewtAtcCode) {
    return { atcCode: normalized.ewtAtcCode, atcSource: "INVOICE_EWT" }
  }

  if (normalized.atcCode) {
    return { atcCode: normalized.atcCode, atcSource: "INVOICE_OVERRIDE" }
  }

  if (normalized.supplierDefaultAtcCode) {
    return {
      atcCode: normalized.supplierDefaultAtcCode,
      atcSource: "SUPPLIER_DEFAULT",
    }
  }

  return { atcCode: UNCLASSIFIED_ATC, atcSource: "NONE" }
}

export const ATC_NATURE_OF_PAYMENT: Record<string, string> = {
  WC160: "PROFESSIONAL FEES",
  WI160: "PROFESSIONAL FEES",
  WC157: "RENTAL - REAL PROPERTY",
  WI157: "RENTAL - REAL PROPERTY",
  WC100: "PAYMENTS TO CONTRACTORS",
  WI100: "PAYMENTS TO CONTRACTORS",
  WC120: "INCOME PAYMENTS TO CERTAIN CONTRACTORS",
  WI120: "INCOME PAYMENTS TO CERTAIN CONTRACTORS",
}

export function resolveNatureOfPayment(
  atcCode: string,
  taxRateDescription?: string
): string {
  if (taxRateDescription && taxRateDescription.trim()) {
    return taxRateDescription.trim().toUpperCase()
  }

  const mapped = ATC_NATURE_OF_PAYMENT[atcCode]
  if (mapped) {
    return mapped.toUpperCase()
  }

  return "OTHER INCOME PAYMENTS"
}

export function toRate6(value: number): number {
  return Number(value.toFixed(6))
}

export function ratePercent(rate: number): number {
  return Number((rate * 100).toFixed(4))
}
