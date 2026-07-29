import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  QueryCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb"
import { config } from "../../../auth-service/src/utils/config"
import { logger } from "../../../auth-service/src/utils/logger"
import { AuditLogEntry } from "../../../auth-service/src/types"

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
  exclusiveStartKey?: Record<string, any>
}

export interface ListAuditLogsResult {
  items: AuditLogEntry[]
  lastEvaluatedKey?: Record<string, any>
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

      // Determine which index or command to use
      if (filters.entityId) {
        // Query by partition key (entityId) on main table
        let keyCondition = "entityId = :entityId"
        const expressionAttributeValues: Record<string, any> = {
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

        command = new QueryCommand({
          TableName: AUDIT_LOG_TABLE,
          KeyConditionExpression: keyCondition,
          ExpressionAttributeValues: expressionAttributeValues,
          ExpressionAttributeNames:
            Object.keys(expressionAttributeNames).length > 0
              ? expressionAttributeNames
              : undefined,
          ScanIndexForward: false, // Sort descending (newest first)
          Limit: limit,
          ExclusiveStartKey: exclusiveStartKey,
        })
      } else if (filters.actorId || filters.eventType || filters.resource) {
        // Query using GSIs
        let indexName = ""
        let keyCondition = ""
        const expressionAttributeValues: Record<string, any> = {}
        const expressionAttributeNames: Record<string, string> = {}

        if (filters.actorId) {
          indexName = "ActorIndex"
          keyCondition = "actorId = :actorId"
          expressionAttributeValues[":actorId"] = filters.actorId
        } else if (filters.eventType) {
          indexName = "EventTypeIndex"
          keyCondition = "eventType = :eventType"
          expressionAttributeValues[":eventType"] = filters.eventType
        } else if (filters.resource) {
          indexName = "ResourceIndex"
          keyCondition = "#res = :resource"
          expressionAttributeValues[":resource"] = filters.resource
          expressionAttributeNames["#res"] = "resource"
        }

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

        command = new QueryCommand({
          TableName: AUDIT_LOG_TABLE,
          IndexName: indexName,
          KeyConditionExpression: keyCondition,
          ExpressionAttributeValues: expressionAttributeValues,
          ExpressionAttributeNames:
            Object.keys(expressionAttributeNames).length > 0
              ? expressionAttributeNames
              : undefined,
          ScanIndexForward: false, // Sort descending (newest first)
          Limit: limit,
          ExclusiveStartKey: exclusiveStartKey,
        })
      } else {
        // Scan with date filters if no specific index key is provided
        let filterExpressions: string[] = []
        const expressionAttributeValues: Record<string, any> = {}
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

        command = new ScanCommand({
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
      }

      const response = await docClient.send(command)
      let items = (response.Items as AuditLogEntry[]) || []
      let lastEvaluatedKey = response.LastEvaluatedKey

      // For Scan fallback, sort all items chronologically and slice to limit with in-memory offset pagination
      const isScan =
        !filters.entityId &&
        !filters.actorId &&
        !filters.eventType &&
        !filters.resource
      if (isScan) {
        items.sort((a, b) => b.timestamp.localeCompare(a.timestamp))

        let offset = 0
        if (
          exclusiveStartKey &&
          typeof exclusiveStartKey === "object" &&
          "offset" in exclusiveStartKey
        ) {
          offset = (exclusiveStartKey as any).offset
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
    } catch (error: any) {
      logger.error("Failed to query audit logs", error, { filters })
      throw error
    }
  }
}
