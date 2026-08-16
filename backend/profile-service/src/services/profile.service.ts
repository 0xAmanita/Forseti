import {
  DynamoDBClient,
  ConditionalCheckFailedException,
} from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"
import {
  Profile,
  ProfileItem,
  CreateProfileRequest,
  UpdateProfileRequest,
  ContextUser,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const APP_TABLE = config.get("APP_TABLE")

function buildPK(profileId: string): string {
  return `PROFILE#${profileId}`
}

const SK = "PROFILE#METADATA"

function toProfile(item: ProfileItem): Profile {
  return {
    profileId: item.profileId,
    registeredName: item.registeredName,
    tin: item.tin,
    rdoCode: item.rdoCode,
    registeredAddress: item.registeredAddress,
    zipCode: item.zipCode,
    lineOfBusiness: item.lineOfBusiness,
    taxType: item.taxType,
    taxpayerClassification: item.taxpayerClassification,
    email: item.email,
    contactNumber: item.contactNumber,
    version: item.version,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
    ...(item.updatedBy !== undefined ? { updatedBy: item.updatedBy } : {}),
    ...(item.updatedAt !== undefined ? { updatedAt: item.updatedAt } : {}),
  }
}

export class ProfileService {
  static async create(
    data: CreateProfileRequest,
    currentUser: ContextUser
  ): Promise<Profile> {
    const now = getCurrentTimestamp()
    const profileId = uuidv4()
    const item: ProfileItem = {
      PK: buildPK(profileId),
      SK,
      entityType: "PROFILE",
      profileId,
      registeredName: data.registeredName,
      tin: data.tin,
      rdoCode: data.rdoCode,
      registeredAddress: data.registeredAddress,
      zipCode: data.zipCode,
      lineOfBusiness: data.lineOfBusiness,
      taxType: data.taxType,
      taxpayerClassification: data.taxpayerClassification,
      email: data.email,
      contactNumber: data.contactNumber,
      version: 1,
      createdBy: currentUser.userId,
      createdAt: now,
    }

    await docClient.send(
      new PutCommand({
        TableName: APP_TABLE,
        Item: item,
        ConditionExpression: "attribute_not_exists(PK)",
      })
    )

    logger.info("Profile created", {
      profileId,
      tin: item.tin,
      registeredName: item.registeredName,
    })

    return toProfile(item)
  }

  static async getById(profileId: string): Promise<Profile | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: APP_TABLE,
        Key: { PK: buildPK(profileId), SK },
      })
    )

    return result.Item ? toProfile(result.Item as ProfileItem) : null
  }

  static async getActiveProfile(): Promise<Profile | null> {
    const result = await docClient.send(
      new ScanCommand({
        TableName: APP_TABLE,
        FilterExpression: "SK = :sk AND entityType = :entityType",
        ExpressionAttributeValues: {
          ":sk": SK,
          ":entityType": "PROFILE",
        },
      })
    )

    if (result.Items && result.Items.length > 0) {
      // The app targets a single Profile record, but when several exist the
      // Scan order is undefined. Pick the most recently touched record so the
      // "active" seller is deterministic and matches the profile the user last
      // edited (updatedAt is only written on update; created-before-edit
      // records fall back to createdAt).
      const items = [...(result.Items as ProfileItem[])].sort((a, b) => {
        const aTime = a.updatedAt ?? a.createdAt
        const bTime = b.updatedAt ?? b.createdAt
        return (
          bTime.localeCompare(aTime) ||
          (a.profileId ?? "").localeCompare(b.profileId ?? "")
        )
      })
      return toProfile(items[0])
    }

    return null
  }

  static async update(
    profileId: string,
    data: UpdateProfileRequest,
    version: number,
    currentUser: ContextUser
  ): Promise<Profile | null> {
    const now = getCurrentTimestamp()

    const updateExpressions: string[] = []
    const expressionAttributeNames: Record<string, string> = {}
    const expressionAttributeValues: Record<string, unknown> = {}

    const fields: (keyof UpdateProfileRequest)[] = [
      "registeredName",
      "rdoCode",
      "registeredAddress",
      "zipCode",
      "lineOfBusiness",
      "taxType",
      "taxpayerClassification",
      "email",
      "contactNumber",
    ]

    for (const field of fields) {
      if (data[field] !== undefined) {
        const nameKey = `#${field}`
        const valueKey = `:${field}`
        updateExpressions.push(`${nameKey} = ${valueKey}`)
        expressionAttributeNames[nameKey] = field
        expressionAttributeValues[valueKey] = data[field]
      }
    }

    if (updateExpressions.length === 0) {
      return null
    }

    updateExpressions.push("#version = :newVersion")
    expressionAttributeNames["#version"] = "version"
    expressionAttributeValues[":newVersion"] = version + 1

    updateExpressions.push("#updatedBy = :updatedBy")
    expressionAttributeNames["#updatedBy"] = "updatedBy"
    expressionAttributeValues[":updatedBy"] = currentUser.userId

    updateExpressions.push("#updatedAt = :updatedAt")
    expressionAttributeNames["#updatedAt"] = "updatedAt"
    expressionAttributeValues[":updatedAt"] = now

    expressionAttributeValues[":expectedVersion"] = version

    try {
      const result = await docClient.send(
        new UpdateCommand({
          TableName: APP_TABLE,
          Key: { PK: buildPK(profileId), SK },
          UpdateExpression: `SET ${updateExpressions.join(", ")}`,
          ConditionExpression: "#version = :expectedVersion",
          ExpressionAttributeNames: expressionAttributeNames,
          ExpressionAttributeValues: expressionAttributeValues,
          ReturnValues: "ALL_NEW",
        })
      )

      logger.info("Profile updated", {
        profileId,
        updatedBy: currentUser.userId,
        previousVersion: version,
        newVersion: version + 1,
      })

      return result.Attributes
        ? toProfile(result.Attributes as ProfileItem)
        : null
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        logger.warn("Optimistic lock conflict", {
          profileId,
          expectedVersion: version,
        })
        return null
      }
      throw error
    }
  }
}
