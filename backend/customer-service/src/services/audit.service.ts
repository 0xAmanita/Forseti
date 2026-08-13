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
import { AuditLogEntry, Customer } from "../types"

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
    // existing ttl attribute (see DatabaseConstruct).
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

  static async logCustomerCreated(
    customer: Customer,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: customer.customerId,
      eventType: "CUSTOMER_CREATED",
      actorId,
      actorEmail,
      action: "CREATE_CUSTOMER",
      resource: "Customer",
      afterState: {
        customerId: customer.customerId,
        customerName: customer.customerName,
        tin: customer.tin ?? null,
        registeredAddress: customer.registeredAddress,
        businessStyle: customer.businessStyle,
        email: customer.email,
        phone: customer.phone,
        contactPerson: customer.contactPerson,
      },
    })
  }

  static async logCustomerUpdated(
    customerId: string,
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: customerId,
      eventType: "CUSTOMER_UPDATED",
      actorId,
      actorEmail,
      action: "UPDATE_CUSTOMER",
      resource: "Customer",
      beforeState: before,
      afterState: after,
    })
  }
}
