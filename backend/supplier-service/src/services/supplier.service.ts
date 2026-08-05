/**
 * Supplier Service - DynamoDB Business Logic
 *
 * Handles CRUD operations for Supplier master data stored in single-table `ph-tax-table`
 * using optimistic locking (versioning), search indices, and missing TIN tracking.
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  SupplierRecord,
  CreateSupplierInput,
  UpdateSupplierInput,
  ListSuppliersQuery,
  AppError,
  ErrorCode,
} from "../types"
import {
  validateAndNormalizeTin,
  validateAtcCode,
  validateVatType,
  validateTaxpayerClassification,
} from "../utils/validators"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)
const TABLE_NAME = config.get("APP_TABLE")

export class SupplierService {
  /**
   * Create a new Supplier Master Record
   */
  static async createSupplier(
    input: CreateSupplierInput,
    createdBy: string
  ): Promise<SupplierRecord> {
    if (!input.name || input.name.trim() === "") {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Supplier name is required"
      )
    }

    const name = input.name.trim()
    const registeredName = (input.registeredName || name).trim()
    const tradeName = input.tradeName ? input.tradeName.trim() : undefined
    const normalizedName = name.toUpperCase()

    // Validate TIN using shared TIN validator
    const { normalizedTin, missingTin } = validateAndNormalizeTin(input.tin)

    // Validate ATC code against BIR tax metadata
    const defaultAtcCode = validateAtcCode(input.defaultAtcCode)

    // Validate VAT type and Taxpayer classification
    const vatType = validateVatType(input.vatType)
    const taxpayerClassification = validateTaxpayerClassification(
      input.taxpayerClassification
    )

    const supplierId = uuidv4()
    const now = new Date().toISOString()

    const record: SupplierRecord = {
      PK: `SUPPLIER#${supplierId}`,
      SK: `METADATA#${supplierId}`,
      GSI1PK: "SUPPLIERS",
      GSI1SK: `NAME#${normalizedName}`,
      GSI2PK: "SUPPLIERS",
      GSI2SK: missingTin
        ? `MISSING_TIN#${normalizedName}`
        : `TIN#${normalizedTin}`,
      supplierId,
      name,
      registeredName,
      tradeName,
      tin: normalizedTin,
      missingTin,
      vatType,
      taxpayerClassification,
      address: input.address,
      email: input.email ? input.email.trim() : undefined,
      phone: input.phone ? input.phone.trim() : undefined,
      defaultEwtRate: input.defaultEwtRate,
      defaultAtcCode,
      isActive: true,
      version: 1,
      createdAt: now,
      createdBy,
      updatedAt: now,
      updatedBy: createdBy,
    }

    try {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: record,
          ConditionExpression: "attribute_not_exists(PK)",
        })
      )

      logger.info("Supplier created successfully", {
        supplierId,
        name,
        tin: normalizedTin,
        missingTin,
      })

      return record
    } catch (error: unknown) {
      logger.error("Failed to create supplier in DynamoDB", error, {
        supplierId,
        name,
      })
      throw error
    }
  }

  /**
   * Retrieve a Supplier by ID
   */
  static async getSupplier(supplierId: string): Promise<SupplierRecord | null> {
    try {
      const response = await docClient.send(
        new GetCommand({
          TableName: TABLE_NAME,
          Key: {
            PK: `SUPPLIER#${supplierId}`,
            SK: `METADATA#${supplierId}`,
          },
        })
      )

      if (!response.Item) {
        return null
      }

      return response.Item as SupplierRecord
    } catch (error: unknown) {
      logger.error("Failed to retrieve supplier", error, { supplierId })
      throw error
    }
  }

  /**
   * Update a Supplier Record with Optimistic Locking
   */
  static async updateSupplier(
    supplierId: string,
    input: UpdateSupplierInput,
    updatedBy: string,
    expectedVersion?: number
  ): Promise<SupplierRecord> {
    const existing = await this.getSupplier(supplierId)

    if (!existing) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `Supplier with ID '${supplierId}' not found`
      )
    }

    // Check expected version for optimistic locking
    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        `Optimistic lock conflict: Supplier version ${existing.version} does not match expected version ${expectedVersion}`
      )
    }

    const name = input.name !== undefined ? input.name.trim() : existing.name
    if (!name) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Supplier name cannot be empty"
      )
    }
    const normalizedName = name.toUpperCase()

    // Validate TIN if provided in update input
    let normalizedTin = existing.tin
    let missingTin = existing.missingTin

    if (input.tin !== undefined) {
      const tinResult = validateAndNormalizeTin(input.tin)
      normalizedTin = tinResult.normalizedTin
      missingTin = tinResult.missingTin
    }

    // Validate ATC code if provided
    const defaultAtcCode =
      input.defaultAtcCode !== undefined
        ? validateAtcCode(input.defaultAtcCode)
        : existing.defaultAtcCode

    // Validate VAT type and classification if provided
    const vatType = input.vatType
      ? validateVatType(input.vatType)
      : existing.vatType

    const taxpayerClassification = input.taxpayerClassification
      ? validateTaxpayerClassification(input.taxpayerClassification)
      : existing.taxpayerClassification

    const now = new Date().toISOString()
    const newVersion = existing.version + 1

    const updatedRecord: SupplierRecord = {
      ...existing,
      name,
      registeredName:
        input.registeredName !== undefined
          ? input.registeredName.trim()
          : existing.registeredName,
      tradeName:
        input.tradeName !== undefined
          ? input.tradeName
            ? input.tradeName.trim()
            : undefined
          : existing.tradeName,
      tin: normalizedTin,
      missingTin,
      vatType,
      taxpayerClassification,
      address: input.address !== undefined ? input.address : existing.address,
      email: input.email !== undefined ? input.email?.trim() : existing.email,
      phone: input.phone !== undefined ? input.phone?.trim() : existing.phone,
      defaultEwtRate:
        input.defaultEwtRate !== undefined
          ? input.defaultEwtRate
          : existing.defaultEwtRate,
      defaultAtcCode,
      isActive:
        input.isActive !== undefined ? input.isActive : existing.isActive,
      GSI1SK: `NAME#${normalizedName}`,
      GSI2SK: missingTin
        ? `MISSING_TIN#${normalizedName}`
        : `TIN#${normalizedTin}`,
      version: newVersion,
      updatedAt: now,
      updatedBy,
    }

    try {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: updatedRecord,
          ConditionExpression:
            "attribute_exists(PK) AND version = :expectedVersion",
          ExpressionAttributeValues: {
            ":expectedVersion": existing.version,
          },
        })
      )

      logger.info("Supplier updated successfully", {
        supplierId,
        name,
        previousVersion: existing.version,
        newVersion,
      })

      return updatedRecord
    } catch (error: unknown) {
      logger.error("Failed to update supplier", error, {
        supplierId,
        expectedVersion: existing.version,
      })
      throw error
    }
  }

  /**
   * List and search suppliers by name, TIN, missing TIN status, or active status
   */
  static async listSuppliers(query: ListSuppliersQuery): Promise<{
    items: SupplierRecord[]
    nextToken?: string
  }> {
    const limit = query.limit || 50
    const exclusiveStartKey = query.exclusiveStartKey

    try {
      let command: QueryCommand | ScanCommand

      if (query.tin) {
        const cleanTin = query.tin.trim().replace(/[-\s]/g, "")
        // Query by GSI2 (TIN)
        command = new QueryCommand({
          TableName: TABLE_NAME,
          IndexName: "GSI2",
          KeyConditionExpression: "GSI2PK = :gsi2pk AND GSI2SK = :gsi2sk",
          ExpressionAttributeValues: {
            ":gsi2pk": "SUPPLIERS",
            ":gsi2sk": `TIN#${cleanTin}`,
          },
          Limit: limit,
          ExclusiveStartKey: exclusiveStartKey,
        })
      } else if (query.name) {
        const normName = query.name.trim().toUpperCase()
        // Query GSI1 (Name) using begins_with for search
        command = new QueryCommand({
          TableName: TABLE_NAME,
          IndexName: "GSI1",
          KeyConditionExpression:
            "GSI1PK = :gsi1pk AND begins_with(GSI1SK, :namePrefix)",
          ExpressionAttributeValues: {
            ":gsi1pk": "SUPPLIERS",
            ":namePrefix": `NAME#${normName}`,
          },
          Limit: limit,
          ExclusiveStartKey: exclusiveStartKey,
        })
      } else {
        // Fallback to Scan with filter expressions
        const filterExpressions: string[] = ["begins_with(PK, :pkPrefix)"]
        const expressionAttributeValues: Record<string, unknown> = {
          ":pkPrefix": "SUPPLIER#",
        }
        const expressionAttributeNames: Record<string, string> = {}

        if (query.missingTin !== undefined) {
          filterExpressions.push("missingTin = :missingTin")
          expressionAttributeValues[":missingTin"] = query.missingTin
        }

        if (query.isActive !== undefined) {
          filterExpressions.push("isActive = :isActive")
          expressionAttributeValues[":isActive"] = query.isActive
        }

        command = new ScanCommand({
          TableName: TABLE_NAME,
          FilterExpression: filterExpressions.join(" AND "),
          ExpressionAttributeValues: expressionAttributeValues,
          ExpressionAttributeNames:
            Object.keys(expressionAttributeNames).length > 0
              ? expressionAttributeNames
              : undefined,
          Limit: limit,
          ExclusiveStartKey: exclusiveStartKey,
        })
      }

      const response = await docClient.send(command)
      let items = (response.Items as SupplierRecord[]) || []

      // In-memory filter for search or active status if GSI was used
      if (query.isActive !== undefined && (query.name || query.tin)) {
        items = items.filter((item) => item.isActive === query.isActive)
      }

      if (query.missingTin !== undefined && (query.name || query.tin)) {
        items = items.filter((item) => item.missingTin === query.missingTin)
      }

      let nextToken: string | undefined
      if (response.LastEvaluatedKey) {
        nextToken = Buffer.from(
          JSON.stringify(response.LastEvaluatedKey)
        ).toString("base64")
      }

      return {
        items,
        nextToken,
      }
    } catch (error: unknown) {
      logger.error("Failed to query suppliers", error, { query })
      throw error
    }
  }
}
