import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb"
import { assertPeriodOpen, round2 } from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { AuditService } from "./audit.service"
import { SalesReportService } from "./sales-report.service"
import { PurchaseReportService } from "./purchase-report.service"
import { Vat2550QPdfGenerator } from "../utils/pdf-2550q.generator"
import {
  AppError,
  ContextUser,
  ErrorCode,
  Generate2550QRequest,
  List2550QQuery,
  Vat2550QWorksheet,
  Vat2550QWorksheetItem,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})
const APP_TABLE = config.get("APP_TABLE")

export function getQuarterDateRange(
  year: number,
  quarter: number
): { periodFrom: string; periodTo: string } {
  switch (quarter) {
    case 1:
      return {
        periodFrom: `${year}-01-01`,
        periodTo: `${year}-03-31`,
      }
    case 2:
      return {
        periodFrom: `${year}-04-01`,
        periodTo: `${year}-06-30`,
      }
    case 3:
      return {
        periodFrom: `${year}-07-01`,
        periodTo: `${year}-09-30`,
      }
    case 4:
      return {
        periodFrom: `${year}-10-01`,
        periodTo: `${year}-12-31`,
      }
    default:
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Quarter must be between 1 and 4"
      )
  }
}

export function format2550QPeriod(year: number, quarter: number): string {
  return `${year}-Q${quarter}`
}

export function parsePeriodString(period: string): {
  year: number
  quarter: number
} {
  const match = period
    .trim()
    .toUpperCase()
    .match(/^(\d{4})[-_]?Q?([1-4])$/)
  if (!match) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      `Invalid reporting period format: '${period}'. Expected format e.g. '2026-Q3'`
    )
  }
  return {
    year: Number(match[1]),
    quarter: Number(match[2]),
  }
}

export class Vat2550QService {
  /**
   * Generates or regenerates a BIR Form 2550Q Quarterly VAT Worksheet.
   *
   * Enforces period locking checks via assertPeriodOpen(periodFrom, action).
   * Supports regeneration before period locking.
   */
  static async generateWorksheet(
    req: Generate2550QRequest,
    currentUser: ContextUser
  ): Promise<Vat2550QWorksheet> {
    const { year, quarter, notes } = req

    if (!year || year < 1900 || year > 2100) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Valid year (1900-2100) is required"
      )
    }

    if (!quarter || quarter < 1 || quarter > 4) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Quarter must be an integer between 1 and 4"
      )
    }

    const { periodFrom, periodTo } = getQuarterDateRange(year, quarter)
    const period = format2550QPeriod(year, quarter)

    // Enforce accounting period lock check before generating/updating worksheet
    await assertPeriodOpen(periodFrom, "generate BIR Form 2550Q worksheet")

    // Fetch sales aggregation (Output VAT)
    const salesReport = await SalesReportService.generate({
      dateFrom: periodFrom,
      dateTo: periodTo,
      status: "POSTED",
    })

    // Fetch purchase aggregation (Input VAT)
    const purchaseReport = await PurchaseReportService.generate({
      dateFrom: periodFrom,
      dateTo: periodTo,
      status: "POSTED",
    })

    const salesSummary = {
      vatableSales: salesReport.summary.vatableSales,
      zeroRatedSales: salesReport.summary.zeroRatedSales,
      vatExemptSales: salesReport.summary.vatExemptSales,
      totalSales: salesReport.summary.totalSales,
      outputVat: salesReport.summary.outputVat,
      transactionCount: salesReport.summary.transactionCount,
    }

    const claimableInputVat = purchaseReport.summary.claimableInputVat
    const totalInputVat = purchaseReport.summary.inputVat
    const nonClaimableInputVat = round2(
      Math.max(0, totalInputVat - claimableInputVat)
    )

    const purchaseSummary = {
      vatablePurchases: purchaseReport.summary.taxablePurchases,
      zeroRatedPurchases: 0,
      vatExemptPurchases: 0,
      totalPurchases: purchaseReport.summary.totalPurchases,
      inputVat: totalInputVat,
      claimableInputVat,
      nonClaimableInputVat,
      transactionCount: purchaseReport.summary.transactionCount,
    }

    const outputVat = salesSummary.outputVat
    const netVatPayable = round2(Math.max(0, outputVat - claimableInputVat))
    const excessInputVat = round2(Math.max(0, claimableInputVat - outputVat))

    const now = new Date().toISOString()
    const worksheetId = `2550Q-${period}`

    const worksheetRecord: Vat2550QWorksheetItem = {
      PK: `VAT_2550Q#${period}`,
      SK: `METADATA#${period}`,
      GSI1PK: "VAT_2550Q_WORKSHEETS",
      GSI1SK: `${year}#Q${quarter}`,
      entityType: "VAT_2550Q_WORKSHEET",
      worksheetId,
      period,
      year,
      quarter,
      periodFrom,
      periodTo,
      salesSummary,
      purchaseSummary,
      netVatPayable,
      excessInputVat,
      status: "GENERATED",
      notes: notes?.trim() || undefined,
      generatedAt: now,
      generatedBy: currentUser.userId,
      updatedAt: now,
      updatedBy: currentUser.userId,
    }

    await docClient.send(
      new PutCommand({
        TableName: APP_TABLE,
        Item: worksheetRecord,
      })
    )

    const { PK, SK, GSI1PK, GSI1SK, entityType, ...worksheet } = worksheetRecord

    AuditService.log({
      entityId: period,
      eventType: "BIR_2550Q_WORKSHEET_GENERATED",
      actorId: currentUser.userId,
      actorEmail: currentUser.email,
      actorRole: currentUser.role,
      action: "GENERATE_BIR_2550Q_WORKSHEET",
      resource: `VAT_2550Q#${period}`,
      afterState: worksheet as unknown as Record<string, unknown>,
    })

    logger.info("BIR Form 2550Q Quarterly VAT Worksheet generated", {
      period,
      year,
      quarter,
      outputVat,
      claimableInputVat,
      netVatPayable,
      excessInputVat,
    })

    return worksheet
  }

  /**
   * Retrieves a Quarterly VAT Worksheet by period string (e.g. '2026-Q3').
   */
  static async getWorksheetByPeriod(
    periodInput: string
  ): Promise<Vat2550QWorksheet | null> {
    const { year, quarter } = parsePeriodString(periodInput)
    const period = format2550QPeriod(year, quarter)

    const res = await docClient.send(
      new GetCommand({
        TableName: APP_TABLE,
        Key: {
          PK: `VAT_2550Q#${period}`,
          SK: `METADATA#${period}`,
        },
      })
    )

    if (!res.Item) return null

    const { PK, SK, GSI1PK, GSI1SK, entityType, ...worksheet } =
      res.Item as Vat2550QWorksheetItem
    return worksheet as Vat2550QWorksheet
  }

  /**
   * Lists generated Quarterly VAT Worksheets.
   */
  static async listWorksheets(
    query?: List2550QQuery
  ): Promise<Vat2550QWorksheet[]> {
    const res = await docClient.send(
      new ScanCommand({
        TableName: APP_TABLE,
        FilterExpression: "entityType = :entityType",
        ExpressionAttributeValues: {
          ":entityType": "VAT_2550Q_WORKSHEET",
        },
      })
    )

    const items = (res.Items || []) as Vat2550QWorksheetItem[]
    let worksheets = items.map(
      ({ PK, SK, GSI1PK, GSI1SK, entityType, ...w }) => w as Vat2550QWorksheet
    )

    if (query?.year) {
      worksheets = worksheets.filter((w) => w.year === Number(query.year))
    }
    if (query?.quarter) {
      worksheets = worksheets.filter((w) => w.quarter === Number(query.quarter))
    }

    if (query?.limit && query.limit > 0) {
      worksheets = worksheets.slice(0, query.limit)
    }

    return worksheets
  }

  /**
   * Generates PDF buffer for a Quarterly VAT Worksheet by period string.
   */
  static async generatePdfBuffer(period: string): Promise<Buffer> {
    const worksheet = await this.getWorksheetByPeriod(period)
    if (!worksheet) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `BIR Form 2550Q worksheet for period '${period}' was not found`
      )
    }
    return Vat2550QPdfGenerator.generatePdfBuffer(worksheet)
  }
}
