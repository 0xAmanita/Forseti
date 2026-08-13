/**
 * User Service
 * DynamoDB operations for user profiles
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"
import { getPermissionsForRole } from "../utils/permissions"
import {
  User,
  UserRole,
  UserStatus,
  CreateUserRequest,
  UpdateUserRequest,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const USERS_TABLE = config.get("USERS_TABLE")

export class UserService {
  /**
   * Create user profile in DynamoDB
   */
  static async createUser(
    data: CreateUserRequest,
    cognitoUsername: string,
    createdBy: string
  ): Promise<User> {
    const now = getCurrentTimestamp()
    const userId = uuidv4()
    const nameLower = `${data.firstName} ${data.lastName}`.trim().toLowerCase()

    const user: User & Record<string, unknown> = {
      PK: `USER#${userId}`,
      SK: "USER#METADATA",
      entityType: "USER",
      GSI1PK: `USER#EMAIL#${data.email}`,
      GSI1SK: `USER#${userId}`,
      nameLower,
      userId,
      email: data.email,
      cognitoUsername,
      firstName: data.firstName,
      lastName: data.lastName,
      role: data.role,
      department: data.department,
      employeeId: data.employeeId,
      status: "FORCE_CHANGE_PASSWORD",
      mfaEnabled: false,
      permissions: getPermissionsForRole(data.role),
      createdAt: now,
      createdBy,
      invitationSentAt: now,
    }

    try {
      const command = new PutCommand({
        TableName: USERS_TABLE,
        Item: user,
        ConditionExpression:
          "attribute_not_exists(PK) AND attribute_not_exists(userId)",
      })

      await docClient.send(command)

      logger.info("User profile created in DynamoDB", {
        userId,
        email: data.email,
      })

      return user as User
    } catch (error) {
      logger.error("Failed to create user profile", error, {
        email: data.email,
      })
      throw error
    }
  }

  /**
   * Get user by ID
   */
  static async getUserById(userId: string): Promise<User | null> {
    try {
      // Try single-table key first
      const command = new GetCommand({
        TableName: USERS_TABLE,
        Key: { PK: `USER#${userId}`, SK: "USER#METADATA" },
      })

      let response = await docClient.send(command)

      if (!response.Item) {
        // Fallback for legacy key schema
        const legacyCommand = new GetCommand({
          TableName: USERS_TABLE,
          Key: { userId },
        })
        response = await docClient
          .send(legacyCommand)
          .catch(() => ({ Item: undefined }))
      }

      return (response.Item as User) || null
    } catch (error) {
      logger.error("Failed to get user by ID", error, { userId })
      throw error
    }
  }

  /**
   * Get user by email
   */
  static async getUserByEmail(email: string): Promise<User | null> {
    try {
      const command = new QueryCommand({
        TableName: USERS_TABLE,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :gsi1pk",
        ExpressionAttributeValues: {
          ":gsi1pk": `USER#EMAIL#${email}`,
        },
        Limit: 1,
      })

      let response = await docClient.send(command).catch(() => null)

      if (!response?.Items?.[0]) {
        // Fallback for legacy EmailIndex
        const legacyCommand = new QueryCommand({
          TableName: USERS_TABLE,
          IndexName: "EmailIndex",
          KeyConditionExpression: "email = :email",
          ExpressionAttributeValues: {
            ":email": email,
          },
          Limit: 1,
        })
        response = await docClient.send(legacyCommand).catch(() => null)
      }

      return (response?.Items?.[0] as User) || null
    } catch (error) {
      logger.error("Failed to get user by email", error, { email })
      throw error
    }
  }

  /**
   * Update user profile
   */
  static async updateUser(
    userId: string,
    data: UpdateUserRequest,
    updatedBy: string
  ): Promise<User> {
    const now = getCurrentTimestamp()
    const currentUser = await this.getUserById(userId)

    try {
      const updateExpressions: string[] = []
      const expressionAttributeNames: Record<string, string> = {}
      const expressionAttributeValues: Record<string, unknown> = {}

      const newFirstName =
        data.firstName !== undefined
          ? data.firstName
          : currentUser?.firstName || ""
      const newLastName =
        data.lastName !== undefined
          ? data.lastName
          : currentUser?.lastName || ""
      const nameLower = `${newFirstName} ${newLastName}`.trim().toLowerCase()

      if (data.firstName !== undefined) {
        updateExpressions.push("#firstName = :firstName")
        expressionAttributeNames["#firstName"] = "firstName"
        expressionAttributeValues[":firstName"] = data.firstName
      }

      if (data.lastName !== undefined) {
        updateExpressions.push("#lastName = :lastName")
        expressionAttributeNames["#lastName"] = "lastName"
        expressionAttributeValues[":lastName"] = data.lastName
      }

      updateExpressions.push("#nameLower = :nameLower")
      expressionAttributeNames["#nameLower"] = "nameLower"
      expressionAttributeValues[":nameLower"] = nameLower

      if (data.role !== undefined) {
        updateExpressions.push("#role = :role")
        expressionAttributeNames["#role"] = "role"
        expressionAttributeValues[":role"] = data.role

        updateExpressions.push("#permissions = :permissions")
        expressionAttributeNames["#permissions"] = "permissions"
        expressionAttributeValues[":permissions"] = getPermissionsForRole(
          data.role
        )
      }

      if (data.department !== undefined) {
        updateExpressions.push("#department = :department")
        expressionAttributeNames["#department"] = "department"
        expressionAttributeValues[":department"] = data.department
      }

      updateExpressions.push("#updatedAt = :updatedAt")
      updateExpressions.push("#updatedBy = :updatedBy")
      expressionAttributeNames["#updatedAt"] = "updatedAt"
      expressionAttributeNames["#updatedBy"] = "updatedBy"
      expressionAttributeValues[":updatedAt"] = now
      expressionAttributeValues[":updatedBy"] = updatedBy

      const key = currentUser?.PK
        ? { PK: `USER#${userId}`, SK: "USER#METADATA" }
        : { userId }

      const command = new UpdateCommand({
        TableName: USERS_TABLE,
        Key: key,
        UpdateExpression: `SET ${updateExpressions.join(", ")}`,
        ExpressionAttributeNames: expressionAttributeNames,
        ExpressionAttributeValues: expressionAttributeValues,
        ReturnValues: "ALL_NEW",
      })

      const response = await docClient.send(command)

      logger.info("User profile updated", { userId, updatedBy })

      return response.Attributes as User
    } catch (error) {
      logger.error("Failed to update user profile", error, { userId })
      throw error
    }
  }

  /**
   * Update user status
   */
  static async updateUserStatus(
    userId: string,
    status: UserStatus,
    updatedBy: string
  ): Promise<void> {
    const now = getCurrentTimestamp()
    const currentUser = await this.getUserById(userId)
    const key = currentUser?.PK
      ? { PK: `USER#${userId}`, SK: "USER#METADATA" }
      : { userId }

    try {
      const command = new UpdateCommand({
        TableName: USERS_TABLE,
        Key: key,
        UpdateExpression:
          "SET #status = :status, #updatedAt = :updatedAt, #updatedBy = :updatedBy",
        ExpressionAttributeNames: {
          "#status": "status",
          "#updatedAt": "updatedAt",
          "#updatedBy": "updatedBy",
        },
        ExpressionAttributeValues: {
          ":status": status,
          ":updatedAt": now,
          ":updatedBy": updatedBy,
        },
      })

      await docClient.send(command)

      logger.info("User status updated", { userId, status })
    } catch (error) {
      logger.error("Failed to update user status", error, { userId, status })
      throw error
    }
  }

  /**
   * Update last sign-in timestamp
   */
  static async updateLastSignIn(userId: string): Promise<void> {
    const now = getCurrentTimestamp()
    const currentUser = await this.getUserById(userId)
    const key = currentUser?.PK
      ? { PK: `USER#${userId}`, SK: "USER#METADATA" }
      : { userId }

    try {
      const command = new UpdateCommand({
        TableName: USERS_TABLE,
        Key: key,
        UpdateExpression: "SET #lastSignIn = :lastSignIn",
        ExpressionAttributeNames: {
          "#lastSignIn": "lastSignIn",
        },
        ExpressionAttributeValues: {
          ":lastSignIn": now,
        },
      })

      await docClient.send(command)

      logger.debug("User last sign-in updated", { userId })
    } catch (error) {
      logger.error("Failed to update last sign-in", error, { userId })
    }
  }

  /**
   * Update MFA enrollment status
   */
  static async setMfaEnabled(
    userId: string,
    mfaEnabled: boolean
  ): Promise<void> {
    const currentUser = await this.getUserById(userId)
    const key = currentUser?.PK
      ? { PK: `USER#${userId}`, SK: "USER#METADATA" }
      : { userId }

    try {
      const command = new UpdateCommand({
        TableName: USERS_TABLE,
        Key: key,
        UpdateExpression: "SET #mfaEnabled = :mfaEnabled",
        ExpressionAttributeNames: {
          "#mfaEnabled": "mfaEnabled",
        },
        ExpressionAttributeValues: {
          ":mfaEnabled": mfaEnabled,
        },
      })

      await docClient.send(command)

      logger.info("User MFA status updated", { userId, mfaEnabled })
    } catch (error) {
      logger.error("Failed to update MFA status", error, { userId })
      throw error
    }
  }

  /**
   * Mark invitation as accepted
   */
  static async markInvitationAccepted(userId: string): Promise<void> {
    const now = getCurrentTimestamp()
    const currentUser = await this.getUserById(userId)
    const key = currentUser?.PK
      ? { PK: `USER#${userId}`, SK: "USER#METADATA" }
      : { userId }

    try {
      const command = new UpdateCommand({
        TableName: USERS_TABLE,
        Key: key,
        UpdateExpression:
          "SET #invitationAcceptedAt = :invitationAcceptedAt, #status = :status",
        ExpressionAttributeNames: {
          "#invitationAcceptedAt": "invitationAcceptedAt",
          "#status": "status",
        },
        ExpressionAttributeValues: {
          ":invitationAcceptedAt": now,
          ":status": "CONFIRMED",
        },
      })

      await docClient.send(command)

      logger.info("Invitation marked as accepted", { userId })
    } catch (error) {
      logger.error("Failed to mark invitation as accepted", error, { userId })
      throw error
    }
  }

  /**
   * List users with filters
   */
  static async listUsers(filters?: {
    role?: UserRole
    status?: UserStatus
    limit?: number
  }): Promise<User[]> {
    try {
      let command

      if (filters?.role) {
        command = new QueryCommand({
          TableName: USERS_TABLE,
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :gsi1pk",
          ExpressionAttributeValues: {
            ":gsi1pk": `USER#ROLE#${filters.role}`,
          },
          Limit: filters.limit || 100,
        })
      } else if (filters?.status) {
        command = new QueryCommand({
          TableName: USERS_TABLE,
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :gsi1pk",
          ExpressionAttributeValues: {
            ":gsi1pk": `USER#STATUS#${filters.status}`,
          },
          Limit: filters.limit || 100,
        })
      } else {
        command = new QueryCommand({
          TableName: USERS_TABLE,
          IndexName: "EntityNameIndex",
          KeyConditionExpression: "entityType = :entityType",
          ExpressionAttributeValues: {
            ":entityType": "USER",
          },
          Limit: filters?.limit || 100,
        })
      }

      let response = await docClient.send(command).catch(() => null)

      if (!response?.Items || response.Items.length === 0) {
        // Fallback scan across USERS_TABLE
        const scanCommand = new ScanCommand({
          TableName: USERS_TABLE,
          FilterExpression:
            "attribute_exists(userId) OR entityType = :entityType",
          ExpressionAttributeValues: {
            ":entityType": "USER",
          },
          Limit: filters?.limit || 100,
        })
        response = await docClient.send(scanCommand)
      }

      return (response.Items as User[]) || []
    } catch (error) {
      logger.error("Failed to list users", error)
      throw error
    }
  }

  /**
   * Count users by role
   */
  static async countUsersByRole(role: UserRole): Promise<number> {
    try {
      const users = await this.listUsers({ role })
      return users.length
    } catch (error) {
      logger.error("Failed to count users by role", error, { role })
      return 0
    }
  }

  /**
   * Check if email exists
   */
  static async emailExists(email: string): Promise<boolean> {
    const user = await this.getUserByEmail(email)
    return user !== null
  }
}
