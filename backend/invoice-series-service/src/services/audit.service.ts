/**
 * Audit Service
 * Immutable event logging to the shared ph-tax-audit-log table.
 * Never throws - a failed audit write must not fail the request it describes.
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"
import { AuditLogEntry, AuditEventType, InvoiceSeries } from "../types"

const endpoint =
  process.env.DYNAMODB_ENDPOINT || process.env.AWS_ENDPOINT_URL_DYNAMODB
const client = new DynamoDBClient({
  region: config.get("REGION"),
  ...(endpoint ? { endpoint } : {}),
})
const docClient = DynamoDBDocumentClient.from(client)

const AUDIT_LOG_TABLE = config.get("AUDIT_LOG_TABLE")
const TEN_YEARS_SECONDS = 10 * 365 * 24 * 60 * 60

type LogInput = Omit<AuditLogEntry, "eventId" | "timestamp" | "success"> & {
  success?: boolean
}

export class AuditService {
  /**
   * Write a single audit entry. Swallows all errors defensively.
   */
  static async log(entry: LogInput): Promise<void> {
    const now = new Date()

    const logEntry: AuditLogEntry = {
      eventId: uuidv4(),
      timestamp: getCurrentTimestamp(),
      success: true,
      ...entry,
    }

    const ttl = Math.floor(now.getTime() / 1000) + TEN_YEARS_SECONDS

    try {
      const item = {
        PK: `AUDITLOG#${logEntry.entityId}`,
        SK: `LOG#${logEntry.timestamp}`,
        entityType: "AUDITLOG",
        GSI1PK: "AUDITLOG",
        GSI1SK: logEntry.timestamp,
        GSI2PK: `AUDITLOG#EVENTTYPE#${logEntry.eventType}`,
        GSI2SK: logEntry.timestamp,
        GSI3PK: `AUDITLOG#ACTOR#${logEntry.actorId}`,
        GSI3SK: logEntry.timestamp,
        GSI4PK: `AUDITLOG#RESOURCE#${logEntry.resource}`,
        GSI4SK: logEntry.timestamp,
        ...logEntry,
        ttl,
      }

      await docClient.send(
        new PutCommand({
          TableName: AUDIT_LOG_TABLE,
          Item: item,
        })
      )

      logger.debug("Audit log created", {
        eventType: logEntry.eventType,
        eventId: logEntry.eventId,
      })
    } catch (error) {
      logger.error("Failed to create audit log", error, {
        eventType: entry.eventType,
      })
    }
  }

  static async logSeriesCreated(
    series: InvoiceSeries,
    actorId: string,
    actorEmail: string,
    actorRole?: string
  ): Promise<void> {
    await this.log({
      entityId: series.id,
      eventType: "INVOICE_SERIES_CREATED",
      actorId,
      actorEmail,
      actorRole,
      action: "CREATE_INVOICE_SERIES",
      resource: "InvoiceSeries",
      afterState: {
        id: series.id,
        company_id: series.company_id,
        branch_code: series.branch_code,
        document_type: series.document_type,
        permit_type: series.permit_type,
        status: series.status,
        range_start: series.range_start,
        range_end: series.range_end,
      },
    })
  }

  static async logSeriesUpdated(
    seriesId: string,
    before: Partial<InvoiceSeries>,
    after: Partial<InvoiceSeries>,
    eventType: AuditEventType,
    actorId: string,
    actorEmail: string,
    actorRole?: string
  ): Promise<void> {
    await this.log({
      entityId: seriesId,
      eventType,
      actorId,
      actorEmail,
      actorRole,
      action: "UPDATE_INVOICE_SERIES",
      resource: "InvoiceSeries",
      beforeState: before as Record<string, unknown>,
      afterState: after as Record<string, unknown>,
    })
  }

  static async logNumberIssued(
    seriesId: string,
    issuedNumber: number,
    issuanceId: string,
    actorId: string,
    actorEmail: string,
    actorRole?: string
  ): Promise<void> {
    await this.log({
      entityId: seriesId,
      eventType: "INVOICE_NUMBER_ISSUED",
      actorId,
      actorEmail,
      actorRole,
      action: "ISSUE_INVOICE_NUMBER",
      resource: "InvoiceSeries",
      afterState: { seriesId, issuedNumber, issuanceId },
    })
  }
}
