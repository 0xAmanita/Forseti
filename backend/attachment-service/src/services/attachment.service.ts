/**
 * Attachment Service
 * DynamoDB access for attachment metadata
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
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { Attachment } from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const ATTACHMENTS_TABLE = config.get("ATTACHMENTS_TABLE")

export interface CreatePendingAttachmentParams {
  attachmentId: string
  entityType: string
  entityId: string
  fileName: string
  contentType: string
  fileSizeBytes: number
  s3Bucket: string
  s3Key: string
  uploadedBy: string
  uploadedByEmail: string
  createdAt: string
}

export interface ListAttachmentsParams {
  entityType: string
  entityId: string
  includePending: boolean
  requesterId: string
  isAdmin: boolean
}

export class AttachmentService {
  /**
   * Create the PENDING record ahead of the client's direct S3 upload
   */
  static async createPendingAttachment(
    params: CreatePendingAttachmentParams
  ): Promise<Attachment> {
    const attachment: Attachment = {
      ...params,
      entityKey: `${params.entityType}#${params.entityId}`,
      status: "PENDING",
    } as Attachment

    await docClient.send(
      new PutCommand({
        TableName: ATTACHMENTS_TABLE,
        Item: attachment,
      })
    )

    logger.info("Attachment record created", {
      attachmentId: attachment.attachmentId,
      entityType: attachment.entityType,
      entityId: attachment.entityId,
    })

    return attachment
  }

  /**
   * Look up an attachment by id
   */
  static async getAttachmentById(
    attachmentId: string
  ): Promise<Attachment | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: ATTACHMENTS_TABLE,
        Key: { attachmentId },
      })
    )

    return (result.Item as Attachment) || null
  }

  /**
   * Transition a PENDING attachment to CONFIRMED. Returns null if the
   * record is no longer PENDING (raced with another confirm) so the caller
   * can respond with a conflict rather than silently overwrite it.
   */
  static async confirmAttachment(
    attachmentId: string,
    confirmedAt: string
  ): Promise<Attachment | null> {
    try {
      const result = await docClient.send(
        new UpdateCommand({
          TableName: ATTACHMENTS_TABLE,
          Key: { attachmentId },
          UpdateExpression:
            "SET #status = :confirmed, confirmedAt = :confirmedAt",
          ConditionExpression: "#status = :pending",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":confirmed": "CONFIRMED",
            ":pending": "PENDING",
            ":confirmedAt": confirmedAt,
          },
          ReturnValues: "ALL_NEW",
        })
      )

      return (result.Attributes as Attachment) || null
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        return null
      }
      throw error
    }
  }

  /**
   * List attachments for an entity. Confirmed attachments are always
   * visible; PENDING/ARCHIVED rows are only included when includePending
   * is set, and then only an admin sees every requester's, while everyone
   * else only sees their own alongside the confirmed set.
   */
  static async listByEntity(
    params: ListAttachmentsParams
  ): Promise<Attachment[]> {
    const { entityType, entityId, includePending, requesterId, isAdmin } =
      params
    const entityKey = `${entityType}#${entityId}`

    const expressionAttributeValues: Record<string, string> = {
      ":entityKey": entityKey,
    }
    let expressionAttributeNames: Record<string, string> | undefined
    let filterExpression: string | undefined

    if (!includePending) {
      filterExpression = "#status = :confirmed"
      expressionAttributeNames = { "#status": "status" }
      expressionAttributeValues[":confirmed"] = "CONFIRMED"
    } else if (!isAdmin) {
      filterExpression = "#status = :confirmed OR uploadedBy = :requesterId"
      expressionAttributeNames = { "#status": "status" }
      expressionAttributeValues[":confirmed"] = "CONFIRMED"
      expressionAttributeValues[":requesterId"] = requesterId
    }
    // includePending && isAdmin: no filter - every status is visible

    const result = await docClient.send(
      new QueryCommand({
        TableName: ATTACHMENTS_TABLE,
        IndexName: "EntityIndex",
        KeyConditionExpression: "entityKey = :entityKey",
        FilterExpression: filterExpression,
        ExpressionAttributeNames: expressionAttributeNames,
        ExpressionAttributeValues: expressionAttributeValues,
        ScanIndexForward: false,
      })
    )

    return (result.Items as Attachment[]) || []
  }
}
