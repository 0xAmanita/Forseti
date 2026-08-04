/**
 * Invoice Series Service
 * DynamoDB data access for ph-tax-invoice-series and ph-tax-invoice-issuance tables.
 */

import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb"
import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { incrementSeriesCounter } from "@ph-tax/shared"
import type { IncrementSeriesCounterResult } from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp, rangesOverlap } from "../utils/validators"
import {
  InvoiceSeries,
  CreateSeriesInput,
  SeriesStatus,
  AppError,
  ErrorCode,
  ALLOWED_TRANSITIONS,
} from "../types"

const endpoint =
  process.env.DYNAMODB_ENDPOINT || process.env.AWS_ENDPOINT_URL_DYNAMODB
const client = new DynamoDBClient({
  region: config.get("REGION"),
  ...(endpoint ? { endpoint } : {}),
})
const docClient = DynamoDBDocumentClient.from(client)

const SERIES_TABLE = config.get("INVOICE_SERIES_TABLE")
const ISSUANCE_TABLE = config.get("INVOICE_ISSUANCE_TABLE")

export class InvoiceSeriesService {
  /**
   * Create a new invoice series in DRAFT status.
   */
  static async createSeries(
    input: CreateSeriesInput,
    actorId: string
  ): Promise<InvoiceSeries> {
    const seriesId = uuidv4()
    const now = getCurrentTimestamp()

    const pk = `COMPANY#${input.company_id}`
    const sk = `SERIES#${seriesId}`
    const gsi1pk = `COMPANY#${input.company_id}#BRANCH#${input.branch_code}#DOC#${input.document_type}`
    const gsi1sk = `RANGESTART#${String(input.range_start).padStart(12, "0")}`

    const series: InvoiceSeries = {
      PK: pk,
      SK: sk,
      GSI1PK: gsi1pk,
      GSI1SK: gsi1sk,

      id: seriesId,
      company_id: input.company_id,
      branch_code: input.branch_code,
      document_type: input.document_type as import("../types").DocumentType,
      permit_type: input.permit_type as import("../types").PermitType,
      permit_reference: input.permit_reference,
      series_prefix: input.series_prefix,
      range_start: input.range_start,
      range_end: input.range_end,
      next_number: input.range_start,
      status: "DRAFT",
      version: 0,
      created_at: now,
      updated_at: now,
    }

    await docClient.send(
      new PutCommand({
        TableName: SERIES_TABLE,
        Item: series,
        ConditionExpression: "attribute_not_exists(PK)",
      })
    )

    logger.info("Invoice series created", {
      seriesId,
      companyId: input.company_id,
      branchCode: input.branch_code,
      documentType: input.document_type,
      createdBy: actorId,
    })

    return series
  }

  /**
   * Fetch a series by its seriesId (queries by PK/SK).
   */
  static async getSeriesById(
    companyId: string,
    seriesId: string
  ): Promise<InvoiceSeries | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: SERIES_TABLE,
        Key: {
          PK: `COMPANY#${companyId}`,
          SK: `SERIES#${seriesId}`,
        },
      })
    )

    return (result.Item as InvoiceSeries) || null
  }

  /**
   * Fetch all invoice series for a company.
   */
  static async listSeriesByCompany(
    companyId: string
  ): Promise<InvoiceSeries[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: SERIES_TABLE,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :skPrefix)",
        ExpressionAttributeValues: {
          ":pk": `COMPANY#${companyId}`,
          ":skPrefix": "SERIES#",
        },
      })
    )

    return (result.Items as InvoiceSeries[]) || []
  }

  /**
   * Query all series for a given (company, branch, documentType) slot via GSI1.
   * Used for range overlap and duplicate active checks.
   */
  static async getSeriesBySlot(
    companyId: string,
    branchCode: string,
    documentType: string
  ): Promise<InvoiceSeries[]> {
    const gsi1pk = `COMPANY#${companyId}#BRANCH#${branchCode}#DOC#${documentType}`

    const result = await docClient.send(
      new QueryCommand({
        TableName: SERIES_TABLE,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :gsi1pk",
        ExpressionAttributeValues: {
          ":gsi1pk": gsi1pk,
        },
      })
    )

    return (result.Items as InvoiceSeries[]) || []
  }

  /**
   * Check for range overlap and duplicate active series on the same slot.
   * Throws AppError on violations.
   */
  static async assertNoConflict(
    companyId: string,
    branchCode: string,
    documentType: string,
    rangeStart: number,
    rangeEnd: number,
    excludeSeriesId?: string
  ): Promise<void> {
    const existing = await this.getSeriesBySlot(
      companyId,
      branchCode,
      documentType
    )

    const nonTerminal = existing.filter(
      (s) =>
        s.id !== excludeSeriesId &&
        s.status !== "CANCELLED" &&
        s.status !== "EXHAUSTED"
    )

    // Check for range overlap with any non-terminal series
    const overlapping = nonTerminal.filter((s) =>
      rangesOverlap(rangeStart, rangeEnd, s.range_start, s.range_end)
    )

    if (overlapping.length > 0) {
      throw new AppError(
        400,
        ErrorCode.RANGE_OVERLAP,
        "The specified range overlaps with an existing series",
        {
          conflictingSeriesIds: overlapping.map((s) => s.id),
        }
      )
    }

    // Check for duplicate ACTIVE series
    const activeSeries = nonTerminal.filter((s) => s.status === "ACTIVE")
    if (activeSeries.length > 0) {
      throw new AppError(
        400,
        ErrorCode.DUPLICATE_ACTIVE_SERIES,
        `There is already an ACTIVE series for branch ${branchCode} / ${documentType}`,
        { activeSeriesId: activeSeries[0].id }
      )
    }
  }

  /**
   * Apply a PATCH update to a series with optimistic locking.
   * Enforces field immutability based on current status.
   */
  static async updateSeries(
    companyId: string,
    seriesId: string,
    patch: {
      version: number
      status?: string
      series_prefix?: string | undefined
      branch_code?: string
      document_type?: string
      permit_type?: string
      permit_reference?: string
      range_start?: number
      range_end?: number
    }
  ): Promise<InvoiceSeries> {
    const current = await this.getSeriesById(companyId, seriesId)

    if (!current) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice series not found")
    }

    // Optimistic lock check
    if (current.version !== patch.version) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        "Version mismatch - the series was modified by another request",
        { expected: patch.version, actual: current.version }
      )
    }

    const currentStatus = current.status as SeriesStatus

    // Terminal state guard
    if (["LOCKED", "EXHAUSTED", "CANCELLED"].includes(currentStatus)) {
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        `Cannot modify a series in ${currentStatus} status`
      )
    }

    // Immutable field check for ACTIVE series
    const immutableOnActive = [
      "branch_code",
      "document_type",
      "permit_type",
      "permit_reference",
      "range_start",
      "range_end",
    ] as const

    if (currentStatus === "ACTIVE") {
      const currentAsRecord = current as unknown as Record<string, unknown>
      const attempted = immutableOnActive.filter(
        (f) => patch[f] !== undefined && patch[f] !== currentAsRecord[f]
      )

      if (attempted.length > 0) {
        throw new AppError(
          422,
          ErrorCode.IMMUTABLE_FIELD,
          "These fields cannot be changed once a series is ACTIVE",
          { immutableFields: attempted }
        )
      }
    }

    // State machine transition guard
    if (patch.status) {
      const targetStatus = patch.status as SeriesStatus
      const allowed = ALLOWED_TRANSITIONS[currentStatus]

      if (!allowed.includes(targetStatus)) {
        throw new AppError(
          422,
          ErrorCode.ILLEGAL_TRANSITION,
          `Cannot transition from ${currentStatus} to ${targetStatus}`,
          { from: currentStatus, to: targetStatus, allowed }
        )
      }
    }

    // Build UpdateExpression
    const now = getCurrentTimestamp()
    const setExprParts: string[] = [
      "updated_at = :now",
      "#version = :newVersion",
    ]
    const names: Record<string, string> = {
      "#version": "version",
      "#status": "status",
    }
    const values: Record<string, unknown> = {
      ":now": now,
      ":newVersion": current.version + 1,
      ":currentVersion": patch.version,
    }

    if (patch.series_prefix !== undefined) {
      setExprParts.push("series_prefix = :prefix")
      values[":prefix"] = patch.series_prefix ?? null
    }

    if (patch.status) {
      setExprParts.push("#status = :newStatus")
      values[":newStatus"] = patch.status

      // Set timestamped marker for specific transitions
      if (patch.status === "ACTIVE") {
        setExprParts.push("activated_at = :now")
      } else if (patch.status === "LOCKED") {
        setExprParts.push("locked_at = :now")
      } else if (patch.status === "CANCELLED") {
        setExprParts.push("cancelled_at = :now")
      }
    }

    // DRAFT-only fields
    if (currentStatus === "DRAFT") {
      if (patch.branch_code !== undefined) {
        setExprParts.push("branch_code = :branchCode")
        values[":branchCode"] = patch.branch_code
      }
      if (patch.document_type !== undefined) {
        setExprParts.push("document_type = :docType")
        values[":docType"] = patch.document_type
      }
      if (patch.permit_type !== undefined) {
        setExprParts.push("permit_type = :permitType")
        values[":permitType"] = patch.permit_type
      }
      if (patch.permit_reference !== undefined) {
        setExprParts.push("permit_reference = :permitRef")
        values[":permitRef"] = patch.permit_reference
      }
      if (patch.range_start !== undefined) {
        setExprParts.push(
          "range_start = :rangeStart, next_number = :rangeStart"
        )
        values[":rangeStart"] = patch.range_start
      }
      if (patch.range_end !== undefined) {
        setExprParts.push("range_end = :rangeEnd")
        values[":rangeEnd"] = patch.range_end
      }
    }

    try {
      const result = await docClient.send(
        new UpdateCommand({
          TableName: SERIES_TABLE,
          Key: {
            PK: `COMPANY#${companyId}`,
            SK: `SERIES#${seriesId}`,
          },
          UpdateExpression: `SET ${setExprParts.join(", ")}`,
          ConditionExpression: "#version = :currentVersion",
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: "ALL_NEW",
        })
      )

      const updated = result.Attributes as InvoiceSeries

      logger.info("Invoice series updated", {
        seriesId,
        newStatus: updated.status,
        version: updated.version,
      })

      return updated
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        throw new AppError(
          409,
          ErrorCode.CONFLICT,
          "Version mismatch detected during update - another request modified this series"
        )
      }
      throw error
    }
  }

  /**
   * Atomically issue the next invoice number from a series.
   */
  static async issueNumber(
    companyId: string,
    seriesId: string,
    invoiceId?: string
  ): Promise<IncrementSeriesCounterResult> {
    return incrementSeriesCounter({
      docClient,
      seriesTableName: SERIES_TABLE,
      issuanceTableName: ISSUANCE_TABLE,
      companyId,
      seriesId,
      invoiceId,
    })
  }
}
