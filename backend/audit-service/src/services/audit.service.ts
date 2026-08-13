import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  QueryCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { AuditLogEntry } from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)
const AUDIT_LOG_TABLE = config.get("AUDIT_LOG_TABLE")

export interface ListAuditLogsFilters {
  actorId?: string
  eventType?: string
  resource?: string
  entityId?: string
  startDate?: string
  endDate?: string
  limit?: number
  exclusiveStartKey?: Record<string, unknown>
}

export interface ListAuditLogsResult {
  items: AuditLogEntry[]
  lastEvaluatedKey?: Record<string, unknown>
}

export class AuditService {
  /**
   * List and query audit logs from DynamoDB with filters and pagination
   */
  static async listAuditLogs(
    filters: ListAuditLogsFilters
  ): Promise<ListAuditLogsResult> {
    const limit = filters.limit || 50
    const exclusiveStartKey = filters.exclusiveStartKey

    try {
      let command: QueryCommand | ScanCommand

      if (filters.entityId) {
        let keyCondition = "PK = :pk"
        const expressionAttributeValues: Record<string, unknown> = {
          ":pk": `AUDITLOG#${filters.entityId}`,
        }

        if (filters.startDate || filters.endDate) {
          if (filters.startDate && filters.endDate) {
            keyCondition += " AND SK BETWEEN :start AND :end"
            expressionAttributeValues[":start"] = `LOG#${filters.startDate}`
            expressionAttributeValues[":end"] = `LOG#${filters.endDate}`
          } else if (filters.startDate) {
            keyCondition += " AND SK >= :start"
            expressionAttributeValues[":start"] = `LOG#${filters.startDate}`
          } else {
            keyCondition += " AND SK <= :end"
            expressionAttributeValues[":end"] = `LOG#${filters.endDate}`
          }
        }

        command = new QueryCommand({
          TableName: AUDIT_LOG_TABLE,
          KeyConditionExpression: keyCondition,
          ExpressionAttributeValues: expressionAttributeValues,
          ScanIndexForward: false,
          Limit: limit,
          ExclusiveStartKey: exclusiveStartKey,
        })
      } else if (filters.actorId || filters.eventType || filters.resource) {
        let indexName = ""
        let pkName = ""
        let skName = ""
        let pkValue = ""
        const expressionAttributeValues: Record<string, unknown> = {}

        if (filters.actorId) {
          indexName = "GSI3"
          pkName = "GSI3PK"
          skName = "GSI3SK"
          pkValue = `AUDITLOG#ACTOR#${filters.actorId}`
        } else if (filters.eventType) {
          indexName = "GSI2"
          pkName = "GSI2PK"
          skName = "GSI2SK"
          pkValue = `AUDITLOG#EVENTTYPE#${filters.eventType}`
        } else if (filters.resource) {
          indexName = "GSI4"
          pkName = "GSI4PK"
          skName = "GSI4SK"
          pkValue = `AUDITLOG#RESOURCE#${filters.resource}`
        }

        let keyCondition = `${pkName} = :pk`
        expressionAttributeValues[":pk"] = pkValue

        if (filters.startDate || filters.endDate) {
          if (filters.startDate && filters.endDate) {
            keyCondition += ` AND ${skName} BETWEEN :start AND :end`
            expressionAttributeValues[":start"] = filters.startDate
            expressionAttributeValues[":end"] = filters.endDate
          } else if (filters.startDate) {
            keyCondition += ` AND ${skName} >= :start`
            expressionAttributeValues[":start"] = filters.startDate
          } else {
            keyCondition += ` AND ${skName} <= :end`
            expressionAttributeValues[":end"] = filters.endDate
          }
        }

        command = new QueryCommand({
          TableName: AUDIT_LOG_TABLE,
          IndexName: indexName,
          KeyConditionExpression: keyCondition,
          ExpressionAttributeValues: expressionAttributeValues,
          ScanIndexForward: false,
          Limit: limit,
          ExclusiveStartKey: exclusiveStartKey,
        })
      } else {
        let keyCondition = "GSI1PK = :pk"
        const expressionAttributeValues: Record<string, unknown> = {
          ":pk": "AUDITLOG",
        }

        if (filters.startDate || filters.endDate) {
          if (filters.startDate && filters.endDate) {
            keyCondition += " AND GSI1SK BETWEEN :start AND :end"
            expressionAttributeValues[":start"] = filters.startDate
            expressionAttributeValues[":end"] = filters.endDate
          } else if (filters.startDate) {
            keyCondition += " AND GSI1SK >= :start"
            expressionAttributeValues[":start"] = filters.startDate
          } else {
            keyCondition += " AND GSI1SK <= :end"
            expressionAttributeValues[":end"] = filters.endDate
          }
        }

        command = new QueryCommand({
          TableName: AUDIT_LOG_TABLE,
          IndexName: "GSI1",
          KeyConditionExpression: keyCondition,
          ExpressionAttributeValues: expressionAttributeValues,
          ScanIndexForward: false,
          Limit: limit,
          ExclusiveStartKey: exclusiveStartKey,
        })
      }

      let response = await docClient.send(command).catch(() => null)

      if (!response?.Items || response.Items.length === 0) {
        // Fallback for legacy audit log index queries / scan
        if (filters.entityId) {
          let keyCondition = "entityId = :entityId"
          const expressionAttributeValues: Record<string, unknown> = {
            ":entityId": filters.entityId,
          }
          const expressionAttributeNames: Record<string, string> = {}
          if (filters.startDate || filters.endDate) {
            expressionAttributeNames["#ts"] = "timestamp"
            if (filters.startDate && filters.endDate) {
              keyCondition += " AND #ts BETWEEN :start AND :end"
              expressionAttributeValues[":start"] = filters.startDate
              expressionAttributeValues[":end"] = filters.endDate
            } else if (filters.startDate) {
              keyCondition += " AND #ts >= :start"
              expressionAttributeValues[":start"] = filters.startDate
            } else {
              keyCondition += " AND #ts <= :end"
              expressionAttributeValues[":end"] = filters.endDate
            }
          }
          const legacyCommand = new QueryCommand({
            TableName: AUDIT_LOG_TABLE,
            KeyConditionExpression: keyCondition,
            ExpressionAttributeValues: expressionAttributeValues,
            ExpressionAttributeNames:
              Object.keys(expressionAttributeNames).length > 0
                ? expressionAttributeNames
                : undefined,
            ScanIndexForward: false,
            Limit: limit,
            ExclusiveStartKey: exclusiveStartKey,
          })
          response = await docClient.send(legacyCommand).catch(() => null)
        } else {
          const filterExpressions: string[] = []
          const expressionAttributeValues: Record<string, unknown> = {}
          const expressionAttributeNames: Record<string, string> = {}

          if (filters.startDate) {
            filterExpressions.push("#ts >= :start")
            expressionAttributeNames["#ts"] = "timestamp"
            expressionAttributeValues[":start"] = filters.startDate
          }
          if (filters.endDate) {
            filterExpressions.push("#ts <= :end")
            expressionAttributeNames["#ts"] = "timestamp"
            expressionAttributeValues[":end"] = filters.endDate
          }

          const scanCommand = new ScanCommand({
            TableName: AUDIT_LOG_TABLE,
            FilterExpression:
              filterExpressions.length > 0
                ? filterExpressions.join(" AND ")
                : undefined,
            ExpressionAttributeValues:
              Object.keys(expressionAttributeValues).length > 0
                ? expressionAttributeValues
                : undefined,
            ExpressionAttributeNames:
              Object.keys(expressionAttributeNames).length > 0
                ? expressionAttributeNames
                : undefined,
          })
          response = await docClient.send(scanCommand).catch(() => null)
        }
      }

      let items = (response?.Items as AuditLogEntry[]) || []
      let lastEvaluatedKey = response?.LastEvaluatedKey

      const isScan =
        !filters.entityId &&
        !filters.actorId &&
        !filters.eventType &&
        !filters.resource
      if (isScan && items.length > 0) {
        items.sort((a, b) => b.timestamp.localeCompare(a.timestamp))

        let offset = 0
        if (
          exclusiveStartKey &&
          typeof exclusiveStartKey === "object" &&
          "offset" in exclusiveStartKey
        ) {
          offset = (exclusiveStartKey as { offset?: number }).offset || 0
        }

        const slicedItems = items.slice(offset, offset + limit)
        if (offset + limit < items.length) {
          lastEvaluatedKey = { offset: offset + limit }
        } else {
          lastEvaluatedKey = undefined
        }
        items = slicedItems
      }

      return {
        items,
        lastEvaluatedKey,
      }
    } catch (error: unknown) {
      logger.error("Failed to query audit logs", error, { filters })
      throw error
    }
  }
}
