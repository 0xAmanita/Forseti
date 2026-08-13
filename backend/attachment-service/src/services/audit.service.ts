/**
 * Audit Service
 * Immutable event logging to the shared ph-tax-audit-log table
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"
import { AuditLogEntry } from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const AUDIT_LOG_TABLE = config.get("AUDIT_LOG_TABLE")

type LogInput = Omit<AuditLogEntry, "eventId" | "timestamp" | "success"> & {
  success?: boolean
}

export class AuditService {
  /**
   * Log an audit event. Never throws - a failed audit write should not
   * fail the request it's describing.
   */
  static async log(entry: LogInput): Promise<void> {
    const now = new Date()

    const logEntry: AuditLogEntry = {
      eventId: uuidv4(),
      timestamp: getCurrentTimestamp(),
      success: true,
      ...entry,
    }

    // 10-year retention floor, matching the shared audit log table's
    // existing ttl attribute (see DatabaseConstruct). Unrelated to the
    // attachments table itself, which never sets a ttl.
    const ttl = Math.floor(now.getTime() / 1000) + 10 * 365 * 24 * 60 * 60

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

  static async logUploadUrlCreated(
    attachmentId: string,
    entityType: string,
    entityId: string,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: attachmentId,
      eventType: "ATTACHMENT_UPLOAD_URL_CREATED",
      actorId,
      actorEmail,
      action: "CREATE_ATTACHMENT_UPLOAD_URL",
      resource: "Attachment",
      afterState: { attachmentId, entityType, entityId, status: "PENDING" },
    })
  }

  static async logConfirmed(
    attachmentId: string,
    entityType: string,
    entityId: string,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: attachmentId,
      eventType: "ATTACHMENT_CONFIRMED",
      actorId,
      actorEmail,
      action: "CONFIRM_ATTACHMENT",
      resource: "Attachment",
      afterState: { attachmentId, entityType, entityId, status: "CONFIRMED" },
    })
  }
}
