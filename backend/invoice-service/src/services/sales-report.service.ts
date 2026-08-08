import { round2 } from "@ph-tax/shared"
import { InvoiceService } from "./invoice.service"
import { logger } from "../utils/logger"
import {
  Invoice,
  SalesReport,
  SalesReportQuery,
  SalesReportSummary,
  SalesTransactionLine,
} from "../types"

/**
 * Generates the Sales & VAT report (GET /reports/sales).
 *
 * The report is a projection of sales invoices for a selected reporting
 * period and, optionally, filtered by customer and invoice status. All
 * financial aggregation is performed here on the server using the VAT
 * figures already computed and stored on each invoice; the frontend never
 * recalculates these totals.
 *
 * Field semantics (Philippine BIR / VAT convention):
 * - totalSales:    invoice grand total (taxable base + output VAT + zero-rated + exempt)
 * - vatableSales:  sum of VATABLE line item amounts (the base subject to output VAT)
 * - zeroRatedSales: sum of ZERO_RATED line item amounts
 * - vatExemptSales: sum of EXEMPT line item amounts
 * - taxableSales:  vatableSales + zeroRatedSales (sales subject to VAT)
 * - outputVat:     the output VAT charged on vatableSales
 */
export class SalesReportService {
  static async generate(query: SalesReportQuery): Promise<SalesReport> {
    const dateFrom = query.dateFrom ?? ""
    const dateTo = query.dateTo ?? "9999-12-31"
    const customerName = query.customerName?.trim()

    const invoices = await InvoiceService.list({
      status: query.status,
      ...(customerName ? { customerName } : {}),
    })

    const inRange = invoices.filter((inv) => {
      const date = inv.invoiceDate ?? ""
      return date >= dateFrom && date <= dateTo
    })

    const transactions: SalesTransactionLine[] = inRange.map((inv) =>
      this.toLine(inv)
    )

    // Sort newest invoice date first for easy review.
    transactions.sort(
      (a, b) =>
        new Date(b.invoiceDate).getTime() - new Date(a.invoiceDate).getTime()
    )

    const summary = this.buildSummary(transactions)

    logger.info("Sales report generated", {
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      customerName: customerName || undefined,
      status: query.status,
      transactionCount: transactions.length,
      totalSales: summary.totalSales,
    })

    return {
      dateFrom: query.dateFrom ?? "",
      dateTo: query.dateTo ?? "",
      generatedAt: new Date().toISOString(),
      filters: {
        ...(customerName ? { customerName } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      summary,
      transactions,
    }
  }

  private static toLine(inv: Invoice): SalesTransactionLine {
    const vatableSales = roundNumberOr(inv.taxableSales)
    const zeroRatedSales = roundNumberOr(inv.zeroRatedSales)
    const vatExemptSales = roundNumberOr(inv.vatExemptSales)

    return {
      invoiceId: inv.invoiceId,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate,
      customerName: inv.customerName,
      status: inv.status,
      totalSales: roundNumberOr(inv.grandTotal),
      taxableSales: round2(vatableSales + zeroRatedSales),
      vatableSales,
      zeroRatedSales,
      vatExemptSales,
      outputVat: roundNumberOr(inv.outputVat),
    }
  }

  private static buildSummary(
    lines: SalesTransactionLine[]
  ): SalesReportSummary {
    const sum = (pick: (l: SalesTransactionLine) => number) =>
      round2(lines.reduce((acc, l) => acc + pick(l), 0))

    const totalSales = sum((l) => l.totalSales)
    const vatableSales = sum((l) => l.vatableSales)
    const zeroRatedSales = sum((l) => l.zeroRatedSales)
    const vatExemptSales = sum((l) => l.vatExemptSales)

    return {
      totalSales,
      taxableSales: round2(vatableSales + zeroRatedSales),
      vatableSales,
      zeroRatedSales,
      vatExemptSales,
      outputVat: sum((l) => l.outputVat),
      transactionCount: lines.length,
    }
  }
}

function roundNumberOr(n: number | undefined): number {
  return typeof n === "number" && !isNaN(n) ? n : 0
}
