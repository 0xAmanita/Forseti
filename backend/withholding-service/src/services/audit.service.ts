/**
 * Audit Service
 * Structurally identical to period-service's audit.service.ts - writes into
 * the shared ph-tax-table (AD-6: no AUDIT_LOG_TABLE dependency). Never
 * throws: a failed audit write must not fail the caller's request.
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { AuditLogEntry, WithholdingWorksheet } from "../types"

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

interface WorksheetAuditParams {
  worksheet: WithholdingWorksheet
  actor: { userId: string; email: string; role: string }
}

/** Deliberately not the full worksheet - the revision row already holds it,
 *  and duplicating a ~300KB payload into the audit partition would risk the
 *  same item-size ceiling the repository guards against. */
function projectWorksheet(worksheet: WithholdingWorksheet) {
  return {
    worksheetId: worksheet.worksheetId,
    revision: worksheet.revision,
    totalTaxWithheld: worksheet.summary.totalTaxWithheld,
    transactionCount: worksheet.summary.transactionCount,
    generatedAt: worksheet.generatedAt,
  }
}

export class AuditService {
  static async log(entry: LogInput): Promise<void> {
    const timestamp = new Date().toISOString()

    const logEntry: AuditLogEntry = {
      eventId: uuidv4(),
      timestamp,
      success: true,
      ...entry,
    }

    const ttl = Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 60 * 60

    try {
      await docClient.send(
        new PutCommand({
          TableName: APP_TABLE,
          Item: {
            PK: buildAuditLogPK(logEntry.entityId),
            SK: buildAuditLogSK(timestamp),
            entityType: "AUDIT_LOG",
            // Overloaded GSIs replacing ph-tax-audit-log's EventTypeIndex /
            // ActorIndex / ResourceIndex, all sorted by timestamp (AD-6).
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

  static async logWorksheetGenerated(
    params: WorksheetAuditParams
  ): Promise<void> {
    const { worksheet, actor } = params

    await this.log({
      entityId: worksheet.worksheetId,
      eventType: "WITHHOLDING_WORKSHEET_GENERATED",
      actorId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "GENERATE_WITHHOLDING_WORKSHEET",
      resource: "WithholdingWorksheet",
      afterState: projectWorksheet(worksheet),
      metadata: {
        formType: worksheet.formType,
        periodCode: worksheet.periodCode,
        atcCount: worksheet.summary.atcCount,
        payeeCount: worksheet.summary.payeeCount,
        warningCount: worksheet.warnings.length,
        dataStability: worksheet.dataStability,
        truncated: worksheet.truncated,
      },
    })
  }

  static async logWorksheetRegenerated(
    params: WorksheetAuditParams & { previous: WithholdingWorksheet }
  ): Promise<void> {
    const { worksheet, previous, actor } = params

    await this.log({
      entityId: worksheet.worksheetId,
      eventType: "WITHHOLDING_WORKSHEET_REGENERATED",
      actorId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "REGENERATE_WITHHOLDING_WORKSHEET",
      resource: "WithholdingWorksheet",
      beforeState: projectWorksheet(previous),
      afterState: projectWorksheet(worksheet),
      metadata: {
        formType: worksheet.formType,
        periodCode: worksheet.periodCode,
        atcCount: worksheet.summary.atcCount,
        payeeCount: worksheet.summary.payeeCount,
        warningCount: worksheet.warnings.length,
        dataStability: worksheet.dataStability,
        truncated: worksheet.truncated,
      },
    })
  }
}
