import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"
import { AuditLogEntry } from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const APP_TABLE = config.get("APP_TABLE")

function buildAuditLogPK(entityId: string): string {
  return `AUDITLOG#${entityId}`
}
function buildAuditLogSK(timestamp: string): string {
  return `LOG#${timestamp}`
}

type LogInput = Omit<AuditLogEntry, "eventId" | "timestamp" | "success"> & {
  success?: boolean
}

export class AuditService {
  static async log(entry: LogInput): Promise<void> {
    const now = new Date()
    const timestamp = getCurrentTimestamp()

    const logEntry: AuditLogEntry = {
      eventId: uuidv4(),
      timestamp,
      success: true,
      ...entry,
    }

    const ttl = Math.floor(now.getTime() / 1000) + 10 * 365 * 24 * 60 * 60

    try {
      await docClient.send(
        new PutCommand({
          TableName: APP_TABLE,
          Item: {
            PK: buildAuditLogPK(logEntry.entityId),
            SK: buildAuditLogSK(timestamp),
            entityType: "AUDIT_LOG",
            // Overloaded GSIs replacing the old ph-tax-audit-log table's
            // EventTypeIndex / ActorIndex / ResourceIndex, all sorted by timestamp.
            GSI2PK: `AUDITLOG#EVENTTYPE#${logEntry.eventType}`,
            GSI2SK: timestamp,
            GSI3PK: `AUDITLOG#ACTOR#${logEntry.actorId}`,
            GSI3SK: timestamp,
            GSI4PK: `AUDITLOG#RESOURCE#${logEntry.resource}`,
            GSI4SK: timestamp,
            ...logEntry,
            ttl,
          },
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

  static async logInvoiceCreated(
    invoiceId: string,
    invoiceNumber: string,
    customerName: string,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: invoiceId,
      eventType: "INVOICE_CREATED",
      actorId,
      actorEmail,
      action: "CREATE_INVOICE",
      resource: "Invoice",
      afterState: { invoiceId, invoiceNumber, customerName },
    })
  }

  static async logInvoiceUpdated(
    invoiceId: string,
    beforeState: Record<string, unknown>,
    afterState: Record<string, unknown>,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: invoiceId,
      eventType: "INVOICE_UPDATED",
      actorId,
      actorEmail,
      action: "UPDATE_INVOICE",
      resource: "Invoice",
      beforeState,
      afterState,
    })
  }

  static async logInvoiceIssued(
    invoiceId: string,
    invoiceNumber: string,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: invoiceId,
      eventType: "INVOICE_ISSUED",
      actorId,
      actorEmail,
      action: "ISSUE_INVOICE",
      resource: "Invoice",
      afterState: { invoiceId, invoiceNumber, status: "ISSUED" },
    })
  }

  static async logInvoiceVoided(
    invoiceId: string,
    reason: string,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: invoiceId,
      eventType: "INVOICE_VOIDED",
      actorId,
      actorEmail,
      action: "VOID_INVOICE",
      resource: "Invoice",
      afterState: { invoiceId, status: "VOID", voidReason: reason },
    })
  }

  static async logInvoiceComputed(
    invoiceId: string,
    outputVat: number,
    grandTotal: number,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: invoiceId,
      eventType: "INVOICE_VAT_COMPUTED",
      actorId,
      actorEmail,
      action: "COMPUTE_INVOICE_VAT",
      resource: "Invoice",
      afterState: { invoiceId, outputVat, grandTotal },
    })
  }

  static async logInvoicePdfGenerated(
    invoiceId: string,
    invoiceNumber: string,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: invoiceId,
      eventType: "INVOICE_PDF_GENERATED",
      actorId,
      actorEmail,
      action: "GENERATE_INVOICE_PDF",
      resource: "Invoice",
      afterState: { invoiceId, invoiceNumber },
    })
  }

  static async logPaymentRecorded(
    paymentId: string,
    invoiceId: string,
    amount: number,
    ewtAmount: number,
    actorId: string,
    actorEmail: string
  ): Promise<void> {
    await this.log({
      entityId: paymentId,
      eventType: "PAYMENT_RECORDED",
      actorId,
      actorEmail,
      action: "RECORD_INVOICE_PAYMENT",
      resource: "Payment",
      afterState: { paymentId, invoiceId, amount, ewtAmount },
    })
  }
}
