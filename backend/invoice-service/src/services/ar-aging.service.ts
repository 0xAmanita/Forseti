import { InvoiceService } from "./invoice.service"
import { getCurrentTimestamp } from "../utils/validators"
import {
  AppError,
  ArAgingBucketKey,
  ArAgingBucketSummary,
  ArAgingInvoiceLine,
  ArAgingReport,
  ArAgingReportQuery,
  ErrorCode,
} from "../types"

function todayInManila(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(
    new Date()
  )
}

function daysPastDue(dueDate: string, asOfDate: string): number {
  const [dueYear, dueMonth, dueDay] = dueDate.split("-").map(Number)
  const [asOfYear, asOfMonth, asOfDay] = asOfDate.split("-").map(Number)
  const due = Date.UTC(dueYear, dueMonth - 1, dueDay)
  const asOf = Date.UTC(asOfYear, asOfMonth - 1, asOfDay)
  return Math.round((asOf - due) / 86_400_000)
}

function categorizeBucket(days: number): ArAgingBucketKey {
  if (days <= 0) return "current"
  if (days <= 30) return "days1To30"
  if (days <= 60) return "days31To60"
  if (days <= 90) return "days61To90"
  return "over90"
}

const BUCKET_ORDER: { key: ArAgingBucketKey; label: string }[] = [
  { key: "current", label: "Current" },
  { key: "days1To30", label: "1-30 Days" },
  { key: "days31To60", label: "31-60 Days" },
  { key: "days61To90", label: "61-90 Days" },
  { key: "over90", label: "Over 90 Days" },
]

export class ArAgingService {
  static async generateReport(
    query: ArAgingReportQuery
  ): Promise<ArAgingReport> {
    const asOfDate = query.asOf ?? todayInManila()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfDate) || isNaN(Date.parse(asOfDate))) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "asOf must be a valid YYYY-MM-DD date"
      )
    }

    const issued = await InvoiceService.list({ status: "ISSUED" })

    const buckets = new Map<ArAgingBucketKey, ArAgingBucketSummary>(
      BUCKET_ORDER.map((b) => [
        b.key,
        { ...b, count: 0, totalOutstanding: 0 },
      ])
    )

    const lines: ArAgingInvoiceLine[] = issued.map((inv) => {
      const days = daysPastDue(inv.dueDate, asOfDate)
      const bucket = categorizeBucket(days)
      const outstandingBalance = inv.grandTotal
      const summary = buckets.get(bucket)!
      summary.count += 1
      summary.totalOutstanding =
        Math.round((summary.totalOutstanding + outstandingBalance) * 100) /
        100

      return {
        invoiceId: inv.invoiceId,
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customerName,
        customerTin: inv.customerTin,
        invoiceDate: inv.invoiceDate,
        dueDate: inv.dueDate,
        grandTotal: inv.grandTotal,
        outstandingBalance,
        daysPastDue: days,
        bucket,
      }
    })

    lines.sort((a, b) => b.daysPastDue - a.daysPastDue)

    const totalOutstanding =
      Math.round(
        lines.reduce((sum, l) => sum + l.outstandingBalance, 0) * 100
      ) / 100

    return {
      asOfDate,
      generatedAt: getCurrentTimestamp(),
      totalOutstanding,
      totalInvoiceCount: lines.length,
      buckets: BUCKET_ORDER.map((b) => buckets.get(b.key)!),
      invoices: lines,
    }
  }
}
