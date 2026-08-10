import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import {
  round2,
  validateTIN,
  normalizePeriodCode,
  expandPeriodCode,
  describeMonth,
} from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"
import { InvoiceService } from "./invoice.service"
import { AuditService } from "./audit.service"
import {
  AppError,
  ErrorCode,
  ContextUser,
  Invoice,
  PurchaseInvoiceItem,
  SlspPeriodCode,
  SlspReport,
  SlspReportItem,
  SlspSalesRecord,
  SlspPurchaseRecord,
  SlspValidationIssue,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})

const APP_TABLE = config.get("APP_TABLE")

const SLSP_ENTITY_TYPE = "SLSP_REPORT"
const SLSP_GSI1PK = "SLSP_REPORTS"

function buildPeriodKey(period: SlspPeriodCode): string {
  return `SLSP#${period}`
}

function buildPeriodSk(period: SlspPeriodCode): string {
  return `METADATA#${period}`
}

/**
 * Resolves and validates a reporting period from the application's existing
 * period-code convention. Accepts a quarter ("2026-Q1") or month ("2026-01").
 * Returns the normalized code plus the inclusive date range it covers.
 * Throws a 400 on missing/invalid periods.
 */
function resolvePeriod(rawPeriod: string | undefined): {
  period: SlspPeriodCode
  periodStart: string
  periodEnd: string
  monthCodes: string[]
} {
  if (!rawPeriod || !rawPeriod.trim()) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Reporting period is required"
    )
  }

  const raw = rawPeriod.trim()
  let period: string
  try {
    period = normalizePeriodCode(raw)
  } catch {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Reporting period has an invalid format. Use YYYY-Qn (quarter) or YYYY-MM (month)",
      { field: "period", received: raw }
    )
  }

  let monthCodes: string[]
  try {
    monthCodes = expandPeriodCode(period)
  } catch {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "Reporting period is not a supported period",
      { field: "period", received: raw }
    )
  }

  const first = describeMonth(monthCodes[0])
  const last = describeMonth(monthCodes[monthCodes.length - 1])

  return {
    period,
    periodStart: first.periodStart,
    periodEnd: last.periodEnd,
    monthCodes,
  }
}

function hasInvoiceNumber(invoice: Invoice): boolean {
  return (
    typeof invoice.invoiceNumber === "string" &&
    invoice.invoiceNumber.trim() !== ""
  )
}

function hasSupplierInvoiceNumber(invoice: PurchaseInvoiceItem): boolean {
  return (
    typeof invoice.supplierInvoiceNumber === "string" &&
    invoice.supplierInvoiceNumber.trim() !== ""
  )
}

function isFiniteAmount(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value)
}

/**
 * Validates the transaction data required for a BIR SLSP submission. The
 * project rule is that generation must NOT silently produce an invalid SLSP,
 * so any missing/invalid required field blocks generation and surfaces the
 * affected transactions to the reviewer.
 */
function validateSalesRecord(
  invoice: Invoice,
  issues: SlspValidationIssue[]
): void {
  const ref = hasInvoiceNumber(invoice)
    ? invoice.invoiceNumber
    : invoice.invoiceId

  const tin = validateTIN(invoice.customerTin)
  if (!tin.valid) {
    issues.push({
      type: "SALES",
      transactionId: invoice.invoiceId,
      transactionNumber: ref,
      field: "customerTin",
      message: tin.missing ? "Missing customer TIN" : `Invalid customer TIN`,
    })
  }

  if (!invoice.customerName?.trim()) {
    issues.push({
      type: "SALES",
      transactionId: invoice.invoiceId,
      transactionNumber: ref,
      field: "customerName",
      message: "Missing customer registered name",
    })
  }

  if (!hasInvoiceNumber(invoice)) {
    issues.push({
      type: "SALES",
      transactionId: invoice.invoiceId,
      transactionNumber: ref,
      field: "invoiceNumber",
      message: "Missing invoice/document number",
    })
  }

  if (!invoice.invoiceDate || isNaN(new Date(invoice.invoiceDate).getTime())) {
    issues.push({
      type: "SALES",
      transactionId: invoice.invoiceId,
      transactionNumber: ref,
      field: "invoiceDate",
      message: "Missing or invalid transaction date",
    })
  }

  if (!isFiniteAmount(invoice.subtotal)) {
    issues.push({
      type: "SALES",
      transactionId: invoice.invoiceId,
      transactionNumber: ref,
      field: "grossSales",
      message: "Missing required sales amount",
    })
  }

  if (!isFiniteAmount(invoice.outputVat)) {
    issues.push({
      type: "SALES",
      transactionId: invoice.invoiceId,
      transactionNumber: ref,
      field: "outputVat",
      message: "Missing VAT information",
    })
  }
}

function validatePurchaseRecord(
  invoice: PurchaseInvoiceItem,
  issues: SlspValidationIssue[]
): void {
  const ref = hasSupplierInvoiceNumber(invoice)
    ? invoice.supplierInvoiceNumber
    : invoice.purchaseInvoiceId

  const tin = validateTIN(invoice.supplierTin)
  if (!tin.valid) {
    issues.push({
      type: "PURCHASE",
      transactionId: invoice.purchaseInvoiceId,
      transactionNumber: ref,
      field: "supplierTin",
      message: tin.missing ? "Missing supplier TIN" : "Invalid supplier TIN",
    })
  }

  if (!invoice.supplierName?.trim()) {
    issues.push({
      type: "PURCHASE",
      transactionId: invoice.purchaseInvoiceId,
      transactionNumber: ref,
      field: "supplierName",
      message: "Missing supplier registered name",
    })
  }

  if (!hasSupplierInvoiceNumber(invoice)) {
    issues.push({
      type: "PURCHASE",
      transactionId: invoice.purchaseInvoiceId,
      transactionNumber: ref,
      field: "supplierInvoiceNumber",
      message: "Missing invoice/document number",
    })
  }

  if (!invoice.invoiceDate || isNaN(new Date(invoice.invoiceDate).getTime())) {
    issues.push({
      type: "PURCHASE",
      transactionId: invoice.purchaseInvoiceId,
      transactionNumber: ref,
      field: "invoiceDate",
      message: "Missing or invalid transaction date",
    })
  }

  if (!isFiniteAmount(invoice.subtotal)) {
    issues.push({
      type: "PURCHASE",
      transactionId: invoice.purchaseInvoiceId,
      transactionNumber: ref,
      field: "grossPurchases",
      message: "Missing required purchase amount",
    })
  }

  if (!isFiniteAmount(invoice.totalVatAmount)) {
    issues.push({
      type: "PURCHASE",
      transactionId: invoice.purchaseInvoiceId,
      transactionNumber: ref,
      field: "inputVat",
      message: "Missing input VAT information",
    })
  }
}

function roundNumberOr(n: number | undefined): number {
  return typeof n === "number" && !isNaN(n) ? n : 0
}

export class SlspService {
  /**
   * Generates the SLSP for a reporting period. It is a reporting/compliance
   * projection over the existing Sales Invoice and Purchase Invoice systems:
   * Output VAT, Input VAT, gross sales/purchases and VAT classifications are
   * all taken verbatim from the persisted invoices, never recomputed.
   *
   * Sales: only ISSUED invoices are eligible. Purchases: only POSTED invoices
   * are eligible (DRAFT/VOID/CANCELLED are omitted per the document-lifecycle
   * rules already established by the application).
   */
  static async generate(
    rawPeriod: string | undefined,
    currentUser: ContextUser
  ): Promise<SlspReport> {
    const { period, periodStart, periodEnd } = resolvePeriod(rawPeriod)

    // Sales invoices for the period (Query via GSI1 - no scan).
    const issuedInvoices = await InvoiceService.list({ status: "ISSUED" })
    const eligibleSales = issuedInvoices.filter((inv) => {
      // Sales: only ISSUED invoices are eligible. Invoices with a missing or
      // unparsable invoiceDate remain eligible so their required-field issue is
      // surfaced by validation rather than silently dropped by the date filter.
      if (inv.status !== "ISSUED") return false
      if (Number.isNaN(Date.parse(inv.invoiceDate))) return true
      return inv.invoiceDate >= periodStart && inv.invoiceDate <= periodEnd
    })

    // Purchase invoices for the period. Mirrors the purchase-report data-access
    // pattern (scan PURCHASE_INVOICE rows, filter in memory) because there is
    // no date/supplier-GSI covering an arbitrary reporting window.
    const scanResult = await docClient.send(
      new ScanCommand({
        TableName: APP_TABLE,
        FilterExpression: "entityType = :entityType",
        ExpressionAttributeValues: { ":entityType": "PURCHASE_INVOICE" },
      })
    )
    const purchaseInvoices = (scanResult.Items || []) as PurchaseInvoiceItem[]
    const eligiblePurchases = purchaseInvoices.filter((inv) => {
      // Purchases: only POSTED invoices are eligible. Invoices with a missing
      // or unparsable invoiceDate stay eligible so their required-field issue
      // is surfaced rather than silently dropped.
      if (inv.status !== "POSTED") return false
      if (Number.isNaN(Date.parse(inv.invoiceDate))) return true
      return inv.invoiceDate >= periodStart && inv.invoiceDate <= periodEnd
    })

    // Validate required transaction data. Generation fails (rather than
    // silently dropping or fabricating data) when an eligible invoice is
    // missing required BIR fields.
    const issues: SlspValidationIssue[] = []
    eligibleSales.forEach((inv) => validateSalesRecord(inv, issues))
    eligiblePurchases.forEach((inv) => validatePurchaseRecord(inv, issues))

    if (issues.length > 0) {
      const salesIssues = issues.filter((i) => i.type === "SALES").length
      const purchaseIssues = issues.filter((i) => i.type === "PURCHASE").length
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        `SLSP cannot be generated: ${salesIssues} sales and ${purchaseIssues} purchase transaction issue(s) need attention`,
        { period, errors: issues }
      )
    }

    const salesRecords = eligibleSales
      .map((inv) => this.toSalesRecord(inv))
      .sort(this.salesOrder)
    const purchaseRecords = eligiblePurchases
      .map((inv) => this.toPurchaseRecord(inv))
      .sort(this.purchaseOrder)

    const summary = this.buildSummary(salesRecords, purchaseRecords)
    const generatedAt = getCurrentTimestamp()
    const slspId = uuidv4()
    const gsi1sk = `${period}#${generatedAt}`

    const item: SlspReportItem = {
      PK: buildPeriodKey(period),
      SK: buildPeriodSk(period),
      GSI1PK: SLSP_GSI1PK,
      GSI1SK: gsi1sk,
      entityType: SLSP_ENTITY_TYPE,
      slspId,
      period,
      periodStart,
      periodEnd,
      generatedAt,
      generatedBy: currentUser.userId,
      generatedByEmail: currentUser.email,
      summary,
      salesRecords,
      purchaseRecords,
    }

    // Regenerating a period overwrites its previous snapshot. Persisted under
    // a deterministic PK/SK per period so GET /tax/slsp/{period} is a single
    // point read and GET /tax/slsp lists reports via the SLSP_REPORTS GSI.
    await docClient.send(new PutCommand({ TableName: APP_TABLE, Item: item }))

    AuditService.log({
      entityId: `SLSP#${period}`,
      eventType: "SLSP_GENERATED",
      actorId: currentUser.userId,
      actorEmail: currentUser.email,
      actorRole: currentUser.role,
      action: "GENERATE_SLSP",
      resource: `SLSP#${period}`,
      afterState: {
        period,
        periodStart,
        periodEnd,
        salesCount: summary.salesCount,
        purchaseCount: summary.purchaseCount,
      },
      metadata: {
        slspId,
        totalGrossSales: summary.totalGrossSales,
        totalInputVat: summary.totalInputVat,
      },
    })

    logger.info("SLSP generated", {
      period,
      slspId,
      salesCount: summary.salesCount,
      purchaseCount: summary.purchaseCount,
      generatedBy: currentUser.userId,
    })

    return this.toReport(item)
  }

  /**
   * Lists generated SLSP reports, newest first, via the SLSP_REPORTS GSI
   * (no table scan).
   */
  static async list(): Promise<SlspReport[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: APP_TABLE,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :gsi1pk",
        ExpressionAttributeValues: { ":gsi1pk": SLSP_GSI1PK },
        ScanIndexForward: false,
      })
    )

    return ((result.Items as SlspReportItem[]) || []).map((item) =>
      this.toReport(item)
    )
  }

  /**
   * Retrieves the generated SLSP for a specific reporting period with a single
   * point read (no scan). Returns null when the period has not been generated.
   */
  static async getByPeriod(rawPeriod: string): Promise<SlspReport | null> {
    const { period } = resolvePeriod(rawPeriod)

    const result = await docClient.send(
      new GetCommand({
        TableName: APP_TABLE,
        Key: { PK: buildPeriodKey(period), SK: buildPeriodSk(period) },
      })
    )

    if (!result.Item) {
      return null
    }
    return this.toReport(result.Item as SlspReportItem)
  }

  private static toSalesRecord(invoice: Invoice): SlspSalesRecord {
    const taxableSales = roundNumberOr(invoice.taxableSales)
    const zeroRatedSales = roundNumberOr(invoice.zeroRatedSales)
    const vatExemptSales = roundNumberOr(invoice.vatExemptSales)

    return {
      invoiceId: invoice.invoiceId,
      invoiceNumber: invoice.invoiceNumber,
      invoiceDate: invoice.invoiceDate,
      customerTin: invoice.customerTin,
      customerName: invoice.customerName,
      // Gross sales exclusive of VAT = the invoice's VAT-exclusive subtotal
      // (taxable + zero-rated + VAT-exempt line amounts).
      grossSales: roundNumberOr(invoice.subtotal),
      outputVat: roundNumberOr(invoice.outputVat),
      taxableSales,
      zeroRatedSales,
      vatExemptSales,
    }
  }

  private static toPurchaseRecord(
    invoice: PurchaseInvoiceItem
  ): SlspPurchaseRecord {
    return {
      purchaseInvoiceId: invoice.purchaseInvoiceId,
      supplierInvoiceNumber: invoice.supplierInvoiceNumber,
      invoiceDate: invoice.invoiceDate,
      supplierTin: invoice.supplierTin,
      supplierName: invoice.supplierName,
      // Gross purchases exclusive of VAT = the purchase invoice's VAT-exclusive
      // subtotal (taxable + zero-rated + VAT-exempt line amounts).
      grossPurchases: roundNumberOr(invoice.subtotal),
      inputVat: roundNumberOr(invoice.totalVatAmount),
      importationDocuments: null,
    }
  }

  private static salesOrder(a: SlspSalesRecord, b: SlspSalesRecord): number {
    const byDate = a.invoiceDate.localeCompare(b.invoiceDate)
    if (byDate !== 0) return byDate
    return a.invoiceNumber.localeCompare(b.invoiceNumber)
  }

  private static purchaseOrder(
    a: SlspPurchaseRecord,
    b: SlspPurchaseRecord
  ): number {
    const byDate = a.invoiceDate.localeCompare(b.invoiceDate)
    if (byDate !== 0) return byDate
    return a.supplierInvoiceNumber.localeCompare(b.supplierInvoiceNumber)
  }

  private static buildSummary(
    sales: SlspSalesRecord[],
    purchases: SlspPurchaseRecord[]
  ): SlspReport["summary"] {
    const sumSales = (pick: (r: SlspSalesRecord) => number) =>
      round2(sales.reduce((acc, r) => acc + pick(r), 0))
    const sumPurchases = (pick: (r: SlspPurchaseRecord) => number) =>
      round2(purchases.reduce((acc, r) => acc + pick(r), 0))

    return {
      salesCount: sales.length,
      purchaseCount: purchases.length,
      totalGrossSales: sumSales((r) => r.grossSales),
      totalOutputVat: sumSales((r) => r.outputVat),
      totalGrossPurchases: sumPurchases((r) => r.grossPurchases),
      totalInputVat: sumPurchases((r) => r.inputVat),
    }
  }

  private static toReport(item: SlspReportItem): SlspReport {
    return {
      slspId: item.slspId,
      period: item.period,
      periodStart: item.periodStart,
      periodEnd: item.periodEnd,
      generatedAt: item.generatedAt,
      generatedBy: item.generatedBy,
      generatedByEmail: item.generatedByEmail,
      summary: item.summary,
      salesRecords: item.salesRecords,
      purchaseRecords: item.purchaseRecords,
    }
  }
}
