import {
  DynamoDBClient,
  ConditionalCheckFailedException,
} from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"
import {
  Profile,
  CreateProfileRequest,
  UpdateProfileRequest,
  ContextUser,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const PROFILES_TABLE = config.get("PROFILES_TABLE")

export class ProfileService {
  static async create(
    data: CreateProfileRequest,
    currentUser: ContextUser
  ): Promise<Profile> {
    const now = getCurrentTimestamp()
    const profile: Profile = {
      profileId: uuidv4(),
      registeredName: data.registeredName,
      tin: data.tin,
      rdoCode: data.rdoCode,
      registeredAddress: data.registeredAddress,
      lineOfBusiness: data.lineOfBusiness,
      taxType: data.taxType,
      taxpayerClassification: data.taxpayerClassification,
      version: 1,
      createdBy: currentUser.userId,
      createdAt: now,
    }

    await docClient.send(
      new PutCommand({
        TableName: PROFILES_TABLE,
        Item: profile,
        ConditionExpression: "attribute_not_exists(profileId)",
      })
    )

    logger.info("Profile created", {
      profileId: profile.profileId,
      tin: profile.tin,
      registeredName: profile.registeredName,
    })

    return profile
  }

  static async getById(profileId: string): Promise<Profile | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: PROFILES_TABLE,
        Key: { profileId },
      })
    )

    return (result.Item as Profile) || null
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
      "lineOfBusiness",
      "taxType",
      "taxpayerClassification",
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
          TableName: PROFILES_TABLE,
          Key: { profileId },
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

      return (result.Attributes as Profile) || null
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
