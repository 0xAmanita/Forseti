/**
 * Audit Logging Service for Supplier Service
 *
 * Writes structured audit log records to the centralized DynamoDB AuditLog table.
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)
const AUDIT_LOG_TABLE = config.get("AUDIT_LOG_TABLE")

export interface LogAuditEventInput {
  entityId: string
  eventType: string
  actorId: string
  actorEmail: string
  actorRole?: string
  action: string
  resource: string
  beforeState?: object
  afterState?: object
  success?: boolean
  errorMessage?: string
  metadata?: Record<string, unknown>
}

export class AuditService {
  /**
   * Asynchronously logs an audit event to DynamoDB
   */
  static async logEvent(input: LogAuditEventInput): Promise<void> {
    try {
      const eventId = uuidv4()
      const timestamp = new Date().toISOString()
      const ttl = Math.floor(Date.now() / 1000) + 7 * 365 * 24 * 60 * 60 // 7-year retention

      const auditItem = {
        PK: `AUDITLOG#${input.entityId}`,
        SK: `LOG#${timestamp}`,
        entityType: "AUDITLOG",
        GSI1PK: "AUDITLOG",
        GSI1SK: timestamp,
        GSI2PK: `AUDITLOG#EVENTTYPE#${input.eventType}`,
        GSI2SK: timestamp,
        GSI3PK: `AUDITLOG#ACTOR#${input.actorId}`,
        GSI3SK: timestamp,
        GSI4PK: `AUDITLOG#RESOURCE#${input.resource}`,
        GSI4SK: timestamp,
        entityId: input.entityId,
        timestamp,
        eventId,
        eventType: input.eventType,
        actorId: input.actorId,
        actorEmail: input.actorEmail,
        actorRole: input.actorRole,
        action: input.action,
        resource: input.resource,
        beforeState: input.beforeState,
        afterState: input.afterState,
        success: input.success ?? true,
        errorMessage: input.errorMessage,
        metadata: input.metadata,
        ttl,
      }

      await docClient.send(
        new PutCommand({
          TableName: AUDIT_LOG_TABLE,
          Item: auditItem,
        })
      )

      logger.info("Audit log entry created", {
        eventId,
        eventType: input.eventType,
        entityId: input.entityId,
      })
    } catch (error: unknown) {
      logger.error("Failed to write audit log entry", error, {
        entityId: input.entityId,
        action: input.action,
      })
    }
  }
}
