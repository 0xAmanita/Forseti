import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  GetCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb"
import { round2 } from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  PurchaseInvoiceItem,
  PurchaseReport,
  PurchaseReportQuery,
  PurchaseReportSummary,
  PurchaseTransactionLine,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)
const TABLE_NAME = config.get("APP_TABLE")

/**
 * Purchase & Input VAT Report (GET /reports/purchases).
 *
 * The report is an aggregation layer over the existing purchase-invoice
 * business logic - it never recalculates VAT, Input VAT, claimable Input VAT,
 * Expanded Withholding Tax (EWT) or net payable independently. Instead it
 * aggregates the figures already computed and stored on each purchase invoice.
 *
 * Field semantics (matching the purchase-invoice service):
 * - totalPurchases:  gross supplier purchase amount = subtotal + totalVatAmount
 *                    (the purchase invoice's VAT-inclusive amount).
 * - taxablePurchases: the sum of VATABLE line item amounts (invoice.taxableSales).
 * - inputVat:         the Input VAT charged = invoice.totalVatAmount.
 * - claimableInputVat: the portion of Input VAT that is claimable per the
 *                    purchase-invoice validation rule (persisted
 *                    claimableInputVat, falling back to the same
 *                    supplier-VAT-registered derivation).
 * - expandedWithholdingTax: the EWT computed and persisted by the purchase
 *                    invoice EWT flow = invoice.totalWithholdingTax.
 * - netPayable:       the supplier net payable (persisted supplierNetPayable,
 *                    or the total amount due when EWT has not been recomputed).
 */
export class PurchaseReportService {
  static async generate(query: PurchaseReportQuery): Promise<PurchaseReport> {
    const dateFrom = query.dateFrom ?? ""
    const dateTo = query.dateTo ?? "9999-12-31"
    const supplierId = query.supplierId?.trim()
    const status = query.status

    const response = await docClient.send(
      new ScanCommand({
        TableName: TABLE_NAME,
        FilterExpression: "entityType = :entityType",
        ExpressionAttributeValues: {
          ":entityType": "PURCHASE_INVOICE",
        },
      })
    )

    const items = (response.Items || []) as PurchaseInvoiceItem[]

    // Resolve every supplier's VAT-registered status up front so the
    // claimable Input VAT fallback (pre-validate-vat records) does not require
    // per-line asynchronous work.
    const vatRegisteredBySupplier = await this.resolveSupplierVatRegistered(
      items
    )

    const inRange = items.filter((inv) => {
      const date = inv.invoiceDate ?? ""
      if (date < dateFrom || date > dateTo) return false
      if (supplierId && inv.supplierId !== supplierId) return false
      if (status && inv.status !== status) return false
      return true
    })

    const transactions: PurchaseTransactionLine[] = inRange.map((inv) =>
      this.toLine(inv, vatRegisteredBySupplier.get(inv.supplierId) ?? true)
    )

    // Sort newest invoice date first for easy review.
    transactions.sort(
      (a, b) =>
        new Date(b.invoiceDate).getTime() - new Date(a.invoiceDate).getTime()
    )

    const summary = this.buildSummary(transactions)

    logger.info("Purchase report generated", {
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      supplierId: supplierId || undefined,
      status,
      transactionCount: transactions.length,
      totalPurchases: summary.totalPurchases,
      claimableInputVat: summary.claimableInputVat,
      expandedWithholdingTax: summary.expandedWithholdingTax,
    })

    return {
      dateFrom: query.dateFrom ?? "",
      dateTo: query.dateTo ?? "",
      generatedAt: new Date().toISOString(),
      filters: {
        ...(supplierId ? { supplierId } : {}),
        ...(status ? { status } : {}),
      },
      summary,
      transactions,
    }
  }

  private static toLine(
    inv: PurchaseInvoiceItem,
    supplierVatRegistered: boolean
  ): PurchaseTransactionLine {
    const subtotal = roundNumberOr(inv.subtotal)
    const totalVatAmount = roundNumberOr(inv.totalVatAmount)

    // Claimable Input VAT: reuse the existing purchase-invoice rule. When the
    // VAT validation has persisted a claimable figure, use it verbatim.
    // Otherwise derive it the same way the validator does - VAT on VATABLE
    // lines is claimable only for a VAT-registered supplier; because
    // zero-rated/exempt lines carry no VAT, totalVatAmount equals the VAT on
    // VATABLE lines, so claimable = totalVatAmount when the supplier is
    // VAT-registered, else 0.
    const claimed =
      typeof inv.claimableInputVat === "number" ? inv.claimableInputVat : null
    const claimableInputVat =
      claimed !== null
        ? round2(claimed)
        : supplierVatRegistered
          ? totalVatAmount
          : 0

    const netPayable =
      typeof inv.supplierNetPayable === "number"
        ? round2(inv.supplierNetPayable)
        : round2(roundNumberOr(inv.totalAmountDue))

    return {
      purchaseInvoiceId: inv.purchaseInvoiceId,
      invoiceNumber: inv.supplierInvoiceNumber,
      invoiceDate: inv.invoiceDate,
      supplierId: inv.supplierId,
      supplierName: inv.supplierName,
      status: inv.status,
      totalPurchases: round2(subtotal + totalVatAmount),
      taxablePurchases: round2(roundNumberOr(inv.taxableSales)),
      inputVat: totalVatAmount,
      claimableInputVat,
      expandedWithholdingTax: round2(roundNumberOr(inv.totalWithholdingTax)),
      netPayable,
    }
  }

  private static buildSummary(
    lines: PurchaseTransactionLine[]
  ): PurchaseReportSummary {
    const sum = (pick: (l: PurchaseTransactionLine) => number): number =>
      round2(lines.reduce((acc, l) => acc + pick(l), 0))

    return {
      totalPurchases: sum((l) => l.totalPurchases),
      taxablePurchases: sum((l) => l.taxablePurchases),
      inputVat: sum((l) => l.inputVat),
      claimableInputVat: sum((l) => l.claimableInputVat),
      expandedWithholdingTax: sum((l) => l.expandedWithholdingTax),
      netPayable: sum((l) => l.netPayable),
      transactionCount: lines.length,
    }
  }

  private static async resolveSupplierVatRegistered(
    items: PurchaseInvoiceItem[]
  ): Promise<Map<string, boolean>> {
    const supplierIds = [
      ...new Set(items.map((inv) => inv.supplierId).filter(Boolean)),
    ]
    const map = new Map<string, boolean>()

    for (const supplierId of supplierIds) {
      let vatRegistered = true
      try {
        const result = await docClient.send(
          new GetCommand({
            TableName: TABLE_NAME,
            Key: {
              PK: `SUPPLIER#${supplierId}`,
              SK: `METADATA#${supplierId}`,
            },
          })
        )
        const supplier = result.Item as
          | { isActive?: boolean }
          | undefined
          | null
        // Mirrors the purchase-invoice VAT validation rule: an active supplier
        // is treated as VAT-registered; a supplier record that cannot be
        // resolved is treated as VAT-registered.
        vatRegistered = supplier ? supplier.isActive === true : true
      } catch {
        vatRegistered = true
      }
      map.set(supplierId, vatRegistered)
    }

    return map
  }
}

function roundNumberOr(n: number | undefined): number {
  return typeof n === "number" && !isNaN(n) ? n : 0
}