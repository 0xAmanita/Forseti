/**
 * Accounts Payable (AP) Aging Report Domain Service
 *
 * Generates statutory AP Aging reports compliant with Philippine BIR accounting standards.
 * Categorizes unpaid & partially paid purchase invoices into aging buckets:
 * - Current (0-30 days current / not overdue)
 * - 1-30 Days past due
 * - 31-60 Days past due
 * - 61-90 Days past due
 * - 90+ Days past due
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, ScanCommand } from "@aws-sdk/lib-dynamodb"
import { round2 } from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  ApAgingReport,
  ApAgingSupplierGroup,
  ApAgingSummaryTotals,
  PurchaseInvoiceItem,
} from "../types"
import { calculateApAgingCategory } from "../utils/payment-validators"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)
const TABLE_NAME = config.get("APP_TABLE")

export class ApAgingService {
  /**
   * Generates system-wide or supplier-filtered AP Aging Report
   */
  static async generateApAgingReport(
    asOfDateInput?: string,
    supplierIdFilter?: string
  ): Promise<ApAgingReport> {
    const nowIso = new Date().toISOString()
    const asOfDate = asOfDateInput || nowIso.split("T")[0]

    try {
      // Scan all purchase invoices in AppTable
      const response = await docClient.send(
        new ScanCommand({
          TableName: TABLE_NAME,
          FilterExpression: "entityType = :entityType",
          ExpressionAttributeValues: {
            ":entityType": "PURCHASE_INVOICE",
          },
        })
      )

      const items = (response.Items as PurchaseInvoiceItem[]) || []

      // Filter for active, non-canceled, unpaid/partially paid purchase invoices
      const unpaidInvoices = items.filter((inv) => {
        if (inv.status === "DRAFT" || inv.status === "CANCELLED") {
          return false
        }

        if (supplierIdFilter && inv.supplierId !== supplierIdFilter) {
          return false
        }

        const totalDue = inv.totalAmountDue || inv.subtotal || 0
        const totalPaid = inv.totalAmountPaid || 0
        const ewt = inv.totalEwtWithheld || 0
        const balance =
          inv.outstandingBalance ?? round2(totalDue - (totalPaid + ewt))

        return balance > 0
      })

      const supplierGroupMap = new Map<string, ApAgingSupplierGroup>()

      let totalCurrent = 0
      let totalDays1To30 = 0
      let totalDays31To60 = 0
      let totalDays61To90 = 0
      let totalDays90Plus = 0
      let grandTotalOutstanding = 0

      for (const inv of unpaidInvoices) {
        const totalDue = inv.totalAmountDue || inv.subtotal || 0
        const totalPaid = inv.totalAmountPaid || 0
        const ewt = inv.totalEwtWithheld || 0
        const balance =
          inv.outstandingBalance ?? round2(totalDue - (totalPaid + ewt))

        const category = calculateApAgingCategory(
          inv.dueDate || inv.invoiceDate,
          asOfDate
        )

        let group = supplierGroupMap.get(inv.supplierId)
        if (!group) {
          group = {
            supplierId: inv.supplierId,
            supplierName: inv.supplierName || "Unknown Supplier",
            supplierTin: inv.supplierTin,
            current: 0,
            days1To30: 0,
            days31To60: 0,
            days61To90: 0,
            days90Plus: 0,
            totalOutstanding: 0,
            invoiceCount: 0,
          }
          supplierGroupMap.set(inv.supplierId, group)
        }

        group.invoiceCount += 1
        group.totalOutstanding = round2(group.totalOutstanding + balance)

        switch (category) {
          case "current":
            group.current = round2(group.current + balance)
            totalCurrent = round2(totalCurrent + balance)
            break
          case "days1To30":
            group.days1To30 = round2(group.days1To30 + balance)
            totalDays1To30 = round2(totalDays1To30 + balance)
            break
          case "days31To60":
            group.days31To60 = round2(group.days31To60 + balance)
            totalDays31To60 = round2(totalDays31To60 + balance)
            break
          case "days61To90":
            group.days61To90 = round2(group.days61To90 + balance)
            totalDays61To90 = round2(totalDays61To90 + balance)
            break
          case "days90Plus":
            group.days90Plus = round2(group.days90Plus + balance)
            totalDays90Plus = round2(totalDays90Plus + balance)
            break
        }

        grandTotalOutstanding = round2(grandTotalOutstanding + balance)
      }

      const bySupplier = Array.from(supplierGroupMap.values()).sort((a, b) =>
        a.supplierName.localeCompare(b.supplierName)
      )

      const summaryTotals: ApAgingSummaryTotals = {
        totalCurrent,
        totalDays1To30,
        totalDays31To60,
        totalDays61To90,
        totalDays90Plus,
        grandTotalOutstanding,
        totalUnpaidInvoices: unpaidInvoices.length,
      }

      logger.info("Generated AP Aging Report", {
        asOfDate,
        totalUnpaidInvoices: unpaidInvoices.length,
        grandTotalOutstanding,
      })

      return {
        asOfDate,
        generatedAt: nowIso,
        summaryTotals,
        bySupplier,
      }
    } catch (error: unknown) {
      logger.error("Failed to generate AP Aging Report", error)
      throw error
    }
  }
}
