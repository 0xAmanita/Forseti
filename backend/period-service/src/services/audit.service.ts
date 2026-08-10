/**
 * Audit Service
 * Structurally identical to invoice-service's audit.service.ts - writes
 * into the shared ph-tax-table (AD-6: no AUDIT_LOG_TABLE dependency).
 * Never throws: a failed audit write must not fail the caller's request.
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"
import { AuditLogEntry, LockScope, PeriodStatus, PeriodView } from "../types"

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

interface PeriodAuditBeforeState {
  status: PeriodStatus
  version: number
  lockedAt?: string
  lockedBy?: string
}

interface PeriodAuditParams {
  period: string
  requestCode: string
  scope: LockScope
  monthsInRequest: string[]
  reason?: string
  before: PeriodAuditBeforeState
  after: PeriodView
  actor: { userId: string; email: string; role: string }
}

function buildBeforeState(
  period: string,
  before: PeriodAuditBeforeState
): Record<string, unknown> {
  return {
    period,
    status: before.status,
    version: before.version,
    ...(before.lockedAt ? { lockedAt: before.lockedAt } : {}),
    ...(before.lockedBy ? { lockedBy: before.lockedBy } : {}),
  }
}

export class AuditService {
  static async log(entry: LogInput): Promise<void> {
    const timestamp = getCurrentTimestamp()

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
            // ActorIndex / ResourceIndex, all sorted by timestamp.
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

  static async logPeriodLocked(params: PeriodAuditParams): Promise<void> {
    await this.log({
      entityId: params.period,
      eventType: "PERIOD_LOCKED",
      actorId: params.actor.userId,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: "LOCK_PERIOD",
      resource: "AccountingPeriod",
      beforeState: buildBeforeState(params.period, params.before),
      afterState: {
        period: params.after.period,
        status: params.after.status,
        version: params.after.version,
        ...(params.after.lockedAt ? { lockedAt: params.after.lockedAt } : {}),
        ...(params.after.lockedBy ? { lockedBy: params.after.lockedBy } : {}),
        ...(params.reason ? { reason: params.reason } : {}),
      },
      metadata: {
        requestCode: params.requestCode,
        scope: params.scope,
        monthsInRequest: params.monthsInRequest,
      },
    })
  }

  static async logPeriodUnlocked(
    params: Omit<PeriodAuditParams, "reason"> & { reason: string }
  ): Promise<void> {
    await this.log({
      entityId: params.period,
      eventType: "PERIOD_UNLOCKED",
      actorId: params.actor.userId,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: "UNLOCK_PERIOD",
      resource: "AccountingPeriod",
      beforeState: buildBeforeState(params.period, params.before),
      afterState: {
        period: params.after.period,
        status: params.after.status,
        version: params.after.version,
        ...(params.after.unlockedAt
          ? { unlockedAt: params.after.unlockedAt }
          : {}),
        ...(params.after.unlockedBy
          ? { unlockedBy: params.after.unlockedBy }
          : {}),
        reason: params.reason,
      },
      metadata: {
        requestCode: params.requestCode,
        scope: params.scope,
        monthsInRequest: params.monthsInRequest,
        reason: params.reason,
      },
    })
  }
}
