import { round2 } from "@ph-tax/shared"
import { SalesReportService } from "./sales-report.service"
import { PurchaseReportService } from "./purchase-report.service"
import { logger } from "../utils/logger"
import {
  TaxRegisterQuery,
  TaxRegisterReport,
  TaxRegisterSummary,
  TaxRegisterLineItem,
} from "../types"

/**
 * Service for generating the Consolidated Tax Register (GET /reports/tax-register).
 *
 * Combines tax entries from:
 * 1. Finalized Sales Invoices (status: ISSUED) -> Output VAT & Taxable Sales
 * 2. Posted Purchase Invoices (status: POSTED) -> Input VAT & EWT (Expanded Withholding Tax)
 *
 * Rules:
 * - Excludes voided sales invoices (VOID) and cancelled purchase invoices (CANCELLED).
 * - Serves as an authoritative tax ledger for BIR statutory review.
 */
export class TaxRegisterService {
  static async generate(query: TaxRegisterQuery): Promise<TaxRegisterReport> {
    const dateFrom = query.dateFrom ?? ""
    const dateTo = query.dateTo ?? "9999-12-31"

    // 1. Fetch Sales Report (ISSUED invoices only)
    const salesReport = await SalesReportService.generate({
      dateFrom,
      dateTo,
      status: "ISSUED",
    })

    // 2. Fetch Purchase Report (POSTED invoices only)
    const purchaseReport = await PurchaseReportService.generate({
      dateFrom,
      dateTo,
      status: "POSTED",
    })

    // 3. Map Sales Invoices to TaxRegisterLineItems (Output VAT)
    const salesLineItems: TaxRegisterLineItem[] = salesReport.transactions.map(
      (s) => ({
        transactionId: s.invoiceId,
        documentNumber: s.invoiceNumber,
        transactionDate: s.invoiceDate,
        counterpartyName: s.customerName,
        counterpartyTin: "", // Will be present or default
        taxType: "OUTPUT_VAT",
        netAmount: s.taxableSales,
        vatAmount: s.outputVat,
        ewtAmount: 0,
        totalAmount: s.totalSales,
        status: s.status,
      })
    )

    // 4. Map Purchase Invoices to TaxRegisterLineItems (Input VAT & EWT)
    const purchaseLineItems: TaxRegisterLineItem[] =
      purchaseReport.transactions.flatMap((p) => {
        const items: TaxRegisterLineItem[] = []

        // Input VAT Line
        if (p.inputVat > 0 || p.taxablePurchases > 0) {
          items.push({
            transactionId: p.purchaseInvoiceId,
            documentNumber: p.invoiceNumber,
            transactionDate: p.invoiceDate,
            counterpartyName: p.supplierName,
            counterpartyTin: "",
            taxType: "INPUT_VAT",
            netAmount: p.taxablePurchases,
            vatAmount: p.inputVat,
            ewtAmount: p.expandedWithholdingTax,
            totalAmount: p.totalPurchases,
            status: p.status,
          })
        }

        // Dedicated EWT Line if EWT is present
        if (p.expandedWithholdingTax > 0) {
          items.push({
            transactionId: p.purchaseInvoiceId,
            documentNumber: p.invoiceNumber,
            transactionDate: p.invoiceDate,
            counterpartyName: p.supplierName,
            counterpartyTin: "",
            taxType: "EWT",
            netAmount: p.taxablePurchases,
            vatAmount: 0,
            ewtAmount: p.expandedWithholdingTax,
            totalAmount: p.totalPurchases,
            status: p.status,
          })
        }

        return items
      })

    // 5. Combine and Sort by Transaction Date descending
    let allItems = [...salesLineItems, ...purchaseLineItems].sort(
      (a, b) =>
        new Date(b.transactionDate).getTime() -
        new Date(a.transactionDate).getTime()
    )

    // 6. Optional Filter by Tax Type
    if (query.taxType) {
      allItems = allItems.filter((item) => item.taxType === query.taxType)
    }

    // 7. Calculate Aggregated Summary Totals
    const outputVat = salesReport.summary.outputVat
    const inputVat = purchaseReport.summary.inputVat
    const netVatPayable = round2(outputVat - inputVat)
    const totalEwt = purchaseReport.summary.expandedWithholdingTax
    const totalTaxableSales = salesReport.summary.taxableSales
    const totalTaxablePurchases = purchaseReport.summary.taxablePurchases

    const summary: TaxRegisterSummary = {
      outputVat,
      inputVat,
      netVatPayable,
      totalEwt,
      totalTaxableSales,
      totalTaxablePurchases,
    }

    logger.info("Tax register report generated", {
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      taxType: query.taxType || "ALL",
      itemCount: allItems.length,
      outputVat,
      inputVat,
      netVatPayable,
      totalEwt,
    })

    return {
      period:
        query.dateFrom && query.dateTo
          ? `${query.dateFrom} to ${query.dateTo}`
          : "All Periods",
      dateFrom: query.dateFrom ?? "",
      dateTo: query.dateTo ?? "",
      generatedAt: new Date().toISOString(),
      summary,
      items: allItems,
    }
  }
}
