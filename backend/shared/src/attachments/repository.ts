/**
 * Attachment Repository (DS-03)
 *
 * DynamoDB access to the shared `ph-tax-attachments` table. Intended to be the
 * single source of data-access for attachment metadata so a consumer (e.g.
 * invoice-service for PI-05) can orchestrate attachment persistence without
 * duplicating the DynamoDB calls themselves.
 *
 * Environment-driven config (shared with the consuming Lambda services):
 *   - ATTACHMENTS_TABLE
 *   - REGION / AWS_REGION
 */

import {
  DynamoDBClient,
  ConditionalCheckFailedException,
} from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb"
import {
  AttachmentRecord,
  CreateAttachmentRecordInput,
} from "./types"

function getTableName(): string {
  return process.env.ATTACHMENTS_TABLE || ""
}

function getRegion(): string {
  return process.env.REGION || process.env.AWS_REGION || "ap-southeast-1"
}

const client = new DynamoDBClient({ region: getRegion() })
const docClient = DynamoDBDocumentClient.from(client)

export interface AttachmentByEntityKeyParams {
  entityKey: string
  /** When false (default) ARCHIVED rows are excluded; when true they are included too. */
  includeArchived?: boolean
}

export class AttachmentRepository {
  /**
   * Create a PENDING record ahead of the client's direct S3 upload.
   */
  static async createPending(
    input: CreateAttachmentRecordInput
  ): Promise<AttachmentRecord> {
    const record: AttachmentRecord = {
      ...input,
      status: "PENDING",
    }

    await docClient.send(
      new PutCommand({
        TableName: getTableName(),
        Item: record,
      })
    )

    return record
  }

  /**
   * Look up an attachment by id.
   */
  static async getById(
    attachmentId: string
  ): Promise<AttachmentRecord | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: getTableName(),
        Key: { attachmentId },
      })
    )

    return (result.Item as AttachmentRecord) || null
  }

  /**
   * List attachments for a given entityKey (the EntityIndex GSI), newest
   * first. ARCHIVED rows are excluded unless includeArchived is set - they
   * live on as retained records (DS-01) but are hidden from active views.
   */
  static async listByEntityKey(
    params: AttachmentByEntityKeyParams
  ): Promise<AttachmentRecord[]> {
    const { entityKey, includeArchived = false } = params

    const expressionAttributeValues: Record<string, string> = {
      ":entityKey": entityKey,
    }
    let expressionAttributeNames: Record<string, string> | undefined
    let filterExpression: string | undefined

    if (!includeArchived) {
      filterExpression = "attribute_not_exists(#archivedAt)"
      expressionAttributeNames = { "#archivedAt": "archivedAt" }
    }

    const result = await docClient.send(
      new QueryCommand({
        TableName: getTableName(),
        IndexName: "EntityIndex",
        KeyConditionExpression: "entityKey = :entityKey",
        FilterExpression: filterExpression,
        ExpressionAttributeNames: expressionAttributeNames,
        ExpressionAttributeValues: expressionAttributeValues,
        ScanIndexForward: false,
      })
    )

    const items = (result.Items as AttachmentRecord[]) || []
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  /**
   * Soft-delete an attachment: transition it to ARCHIVED without touching the
   * S3 object or the DynamoDB row (DS-01 - no hard deletion at any stage).
   * Idempotent - archiving an already-archived row succeeds. Returns the
   * updated row, or null if the row no longer exists.
   */
  static async archiveById(
    attachmentId: string,
    archivedBy: string,
    archivedAt: string
  ): Promise<AttachmentRecord | null> {
    try {
      const result = await docClient.send(
        new UpdateCommand({
          TableName: getTableName(),
          Key: { attachmentId },
          UpdateExpression:
            "SET #status = :archived, archivedAt = :archivedAt, archivedBy = :archivedBy",
          ConditionExpression: "attribute_exists(attachmentId)",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":archived": "ARCHIVED",
            ":archivedAt": archivedAt,
            ":archivedBy": archivedBy,
          },
          ReturnValues: "ALL_NEW",
        })
      )

      return (result.Attributes as AttachmentRecord) || null
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        return null
      }
      throw error
    }
  }
}