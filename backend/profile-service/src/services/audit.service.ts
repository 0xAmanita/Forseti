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
  static async log(entry: LogInput): Promise<void> {
    const now = new Date()

    const logEntry: AuditLogEntry = {
      eventId: uuidv4(),
      timestamp: getCurrentTimestamp(),
      success: true,
      ...entry,
    }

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

  static async logProfileCreated(
    profileId: string,
    registeredName: string,
    tin: string,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: profileId,
      eventType: "PROFILE_CREATED",
      actorId,
      actorEmail,
      action: "CREATE_PROFILE",
      resource: "Profile",
      afterState: { profileId, registeredName, tin },
    })
  }

  static async logProfileUpdated(
    profileId: string,
    beforeState: Record<string, unknown>,
    afterState: Record<string, unknown>,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: profileId,
      eventType: "PROFILE_UPDATED",
      actorId,
      actorEmail,
      action: "UPDATE_PROFILE",
      resource: "Profile",
      beforeState,
      afterState,
    })
  }
}
