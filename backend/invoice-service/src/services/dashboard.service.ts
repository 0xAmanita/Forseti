import { round2 } from "@ph-tax/shared"
import { SalesReportService } from "./sales-report.service"
import { PurchaseReportService } from "./purchase-report.service"
import { ArAgingService } from "./ar-aging.service"
import { ApAgingService } from "./ap-aging.service"
import { logger } from "../utils/logger"
import { DashboardReportQuery, DashboardSummary } from "../types"

export class DashboardService {
  static async generate(
    query: DashboardReportQuery
  ): Promise<DashboardSummary> {
    const dateFrom = query.dateFrom ?? ""
    const dateTo = query.dateTo ?? "9999-12-31"
    const nowIso = new Date().toISOString()

    // Fetch sales and purchase report aggregations for the date range
    const [salesReport, purchaseReport, arReport, apReport] = await Promise.all(
      [
        SalesReportService.generate({
          dateFrom,
          dateTo,
        }),
        PurchaseReportService.generate({
          dateFrom,
          dateTo,
        }),
        ArAgingService.generateReport({}),
        ApAgingService.generateApAgingReport(),
      ]
    )

    const totalSales = salesReport.summary.totalSales ?? 0
    const totalPurchases = purchaseReport.summary.totalPurchases ?? 0
    const outputVat = salesReport.summary.outputVat ?? 0
    const inputVat = purchaseReport.summary.inputVat ?? 0
    const netVatPayable = Math.max(0, round2(outputVat - inputVat))
    const totalWithholdingTax =
      purchaseReport.summary.expandedWithholdingTax ?? 0
    const accountsReceivableBalance =
      arReport.totalOutstanding ?? arReport.totals?.totalOutstanding ?? 0
    const accountsPayableBalance =
      apReport.summaryTotals?.grandTotalOutstanding ??
      apReport.totals?.totalOutstanding ??
      0

    const taxBreakdown = {
      taxableSales: salesReport.summary.taxableSales ?? 0,
      zeroRatedSales: salesReport.summary.zeroRatedSales ?? 0,
      vatExemptSales: salesReport.summary.vatExemptSales ?? 0,
    }

    logger.info("Dashboard summary generated", {
      dateFrom,
      dateTo,
      totalSales,
      totalPurchases,
      netVatPayable,
    })

    return {
      dateFrom,
      dateTo,
      generatedAt: nowIso,
      totalSales,
      totalPurchases,
      outputVat,
      inputVat,
      netVatPayable,
      totalWithholdingTax,
      accountsReceivableBalance,
      accountsPayableBalance,
      taxBreakdown,
      arAgingSummary: arReport.buckets ?? [],
      apAgingSummary: {
        current:
          apReport.summaryTotals?.totalCurrent ??
          apReport.totals?.current ??
          0,
        days1To30:
          apReport.summaryTotals?.totalDays1To30 ??
          apReport.totals?.days1To30 ??
          0,
        days31To60:
          apReport.summaryTotals?.totalDays31To60 ??
          apReport.totals?.days31To60 ??
          0,
        days61To90:
          apReport.summaryTotals?.totalDays61To90 ??
          apReport.totals?.days61To90 ??
          0,
        over90:
          apReport.summaryTotals?.totalDays90Plus ??
          apReport.totals?.over90 ??
          0,
      },
    }
  }
}
