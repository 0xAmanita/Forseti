/**
 * Audit Service
 * Immutable event logging to DynamoDB
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"
import { AuditLogEntry, AuditEventType } from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const AUDIT_LOG_TABLE = config.get("AUDIT_LOG_TABLE")

export class AuditService {
  /**
   * Log an audit event
   */
  static async log(entry: Partial<AuditLogEntry>): Promise<void> {
    const maxRetries = 3
    let attempt = 0
    let lastError: unknown = null

    // Initialize base log entry
    const logEntry: AuditLogEntry = {
      eventId: uuidv4(),
      timestamp: getCurrentTimestamp(),
      success: true,
      ...entry,
      entityId: entry.entityId || "system",
      eventType: entry.eventType || "API_CALL",
      actorId: entry.actorId || "system",
      actorEmail: entry.actorEmail || "system",
      action: entry.action || "unknown",
      resource: entry.resource || "unknown",
    }

    // Calculate TTL (10 years from now)
    const now = new Date()
    const ttl = Math.floor(now.getTime() / 1000) + 10 * 365 * 24 * 60 * 60

    while (attempt < maxRetries) {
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

        const command = new PutCommand({
          TableName: AUDIT_LOG_TABLE,
          Item: item,
          ConditionExpression:
            "attribute_not_exists(PK) AND attribute_not_exists(SK)",
        })

        await docClient.send(command)

        logger.debug("Audit log created", {
          eventType: logEntry.eventType,
          eventId: logEntry.eventId,
        })
        return // Write succeeded, exit function
      } catch (error) {
        lastError = error
        const errorName = error instanceof Error ? error.name : undefined

        // Handle collision in the exact same millisecond
        if (errorName === "ConditionalCheckFailedException") {
          logger.warn(
            "Audit log timestamp collision, regenerating timestamp and retrying",
            {
              entityId: logEntry.entityId,
              timestamp: logEntry.timestamp,
              attempt: attempt + 1,
            }
          )
          // Regenerate timestamp and eventId for the retry
          logEntry.timestamp = getCurrentTimestamp()
          logEntry.eventId = uuidv4()
        } else {
          // General write failure (network, throttling, etc.)
          logger.warn(
            `Failed to create audit log (attempt ${attempt + 1}/${maxRetries})`,
            {
              error: error instanceof Error ? error.message : String(error),
              eventType: logEntry.eventType,
            }
          )
        }

        attempt++
        if (attempt < maxRetries) {
          // Exponential backoff delay (e.g. 50ms, 100ms)
          await new Promise((resolve) => setTimeout(resolve, attempt * 50))
        }
      }
    }

    // If we exhausted all retries, log a CRITICAL ALERT for CloudWatch metrics/alarms
    logger.error(
      "[CRITICAL_AUDIT_LOG_ALERT] Failed to persistently record audit log after all retries",
      lastError,
      {
        logEntry,
      }
    )
  }

  /**
   * Log authentication event
   */
  static async logAuthEvent(
    eventType: AuditEventType,
    userId: string,
    email: string,
    success: boolean,
    metadata?: Record<string, unknown>
  ): Promise<void> {
    await this.log({
      entityId: userId,
      eventType,
      actorId: userId,
      actorEmail: email,
      action: eventType,
      resource: "Authentication",
      success,
      metadata,
    })
  }

  /**
   * Log user sign-in
   */
  static async logSignIn(
    userId: string,
    email: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<void> {
    await this.logAuthEvent("USER_SIGN_IN", userId, email, true, {
      ipAddress,
      userAgent,
    })
  }

  /**
   * Log user sign-out
   */
  static async logSignOut(userId: string, email: string): Promise<void> {
    await this.logAuthEvent("USER_SIGN_OUT", userId, email, true)
  }

  /**
   * Log failed sign-in attempt
   */
  static async logFailedSignIn(
    email: string,
    reason: string,
    ipAddress?: string
  ): Promise<void> {
    await this.log({
      entityId: email,
      eventType: "USER_SIGN_IN",
      actorId: "anonymous",
      actorEmail: email,
      action: "SIGN_IN_FAILED",
      resource: "Authentication",
      success: false,
      errorMessage: reason,
      metadata: { ipAddress },
    })
  }

  /**
   * Log user creation
   */
  static async logUserCreated(
    userId: string,
    email: string,
    role: string,
    createdBy: string,
    createdByEmail: string
  ): Promise<void> {
    await this.log({
      entityId: userId,
      eventType: "USER_CREATED",
      actorId: createdBy,
      actorEmail: createdByEmail,
      action: "CREATE_USER",
      resource: "User",
      afterState: {
        userId,
        email,
        role,
      },
    })
  }

  /**
   * Log user update
   */
  static async logUserUpdated(
    userId: string,
    actorId: string,
    actorEmail: string,
    actorRole: string,
    beforeState: object,
    afterState: object
  ): Promise<void> {
    await this.log({
      entityId: userId,
      eventType: "USER_UPDATED",
      actorId,
      actorEmail,
      actorRole,
      action: "UPDATE_USER",
      resource: "User",
      beforeState,
      afterState,
    })
  }

  /**
   * Log user deactivation
   */
  static async logUserDeactivated(
    userId: string,
    email: string,
    actorId: string,
    actorEmail: string,
    reason?: string
  ): Promise<void> {
    await this.log({
      entityId: userId,
      eventType: "USER_DEACTIVATED",
      actorId,
      actorEmail,
      action: "DEACTIVATE_USER",
      resource: "User",
      metadata: { reason, targetEmail: email },
    })
  }

  /**
   * Log user reactivation
   */
  static async logUserReactivated(
    userId: string,
    email: string,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: userId,
      eventType: "USER_REACTIVATED",
      actorId,
      actorEmail,
      action: "REACTIVATE_USER",
      resource: "User",
      metadata: { targetEmail: email },
    })
  }

  /**
   * Log password reset
   */
  static async logPasswordReset(
    userId: string,
    email: string,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: userId,
      eventType: "USER_PASSWORD_RESET",
      actorId,
      actorEmail,
      action: "RESET_PASSWORD",
      resource: "User",
      metadata: { targetEmail: email },
    })
  }

  /**
   * Log MFA enrollment
   */
  static async logMfaEnabled(userId: string, email: string): Promise<void> {
    await this.logAuthEvent("USER_MFA_ENABLED", userId, email, true)
  }

  /**
   * Log permission denied
   */
  static async logPermissionDenied(
    userId: string,
    email: string,
    role: string,
    attemptedAction: string,
    resource: string
  ): Promise<void> {
    await this.log({
      entityId: userId,
      eventType: "PERMISSION_DENIED",
      actorId: userId,
      actorEmail: email,
      actorRole: role,
      action: attemptedAction,
      resource,
      success: false,
      errorMessage: "Insufficient permissions",
    })
  }

  /**
   * Log role change
   */
  static async logRoleChanged(
    userId: string,
    email: string,
    oldRole: string,
    newRole: string,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: userId,
      eventType: "ROLE_CHANGED",
      actorId,
      actorEmail,
      action: "CHANGE_ROLE",
      resource: "User",
      beforeState: { role: oldRole },
      afterState: { role: newRole },
      metadata: { targetEmail: email },
    })
  }

  /**
   * Log API call
   */
  static async logApiCall(
    method: string,
    path: string,
    statusCode: number,
    userId?: string,
    email?: string,
    durationMs?: number,
    ipAddress?: string,
    userAgent?: string
  ): Promise<void> {
    // Only log state-changing operations
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      return
    }

    await this.log({
      entityId: userId || "anonymous",
      eventType: "API_CALL",
      actorId: userId || "anonymous",
      actorEmail: email || "anonymous",
      action: `${method} ${path}`,
      resource: "API",
      success: statusCode < 400,
      metadata: {
        method,
        path,
        statusCode,
        durationMs,
        ipAddress,
        userAgent,
      },
    })
  }
}
