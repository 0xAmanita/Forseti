/**
 * Customer Service
 * DynamoDB access for customer master data (MD-01), stored in the shared
 * single-table ph-tax-table.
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
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  getCurrentTimestamp,
  normalizeNameLower,
  assertValidTIN,
} from "../utils/validators"
import { decodeCursor, encodeCursor } from "../utils/pagination"
import {
  Customer,
  CustomerItem,
  CreateCustomerRequest,
  UpdateCustomerRequest,
  ListCustomersQuery,
  ListCustomersResult,
  ContextUser,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const APP_TABLE = config.get("APP_TABLE")

/**
 * Single-table key scheme for Customer items (see SPECIFICATIONS.md):
 *   PK = "CUSTOMER#<customerId>"
 *   SK = "CUSTOMER#METADATA"
 */
function buildPK(customerId: string): string {
  return `CUSTOMER#${customerId}`
}

const SK = "CUSTOMER#METADATA"
const ENTITY_TYPE = "CUSTOMER"

/** Strip the storage-only PK/SK/entityType/nameLower/missingTinFlag fields before returning to callers. */
function toCustomer(item: CustomerItem): Customer {
  return {
    customerId: item.customerId,
    customerName: item.customerName,
    version: item.version,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
    ...(item.tin !== undefined ? { tin: item.tin } : {}),
    ...(item.registeredAddress !== undefined
      ? { registeredAddress: item.registeredAddress }
      : {}),
    ...(item.businessStyle !== undefined
      ? { businessStyle: item.businessStyle }
      : {}),
    ...(item.email !== undefined ? { email: item.email } : {}),
    ...(item.phone !== undefined ? { phone: item.phone } : {}),
    ...(item.contactPerson !== undefined
      ? { contactPerson: item.contactPerson }
      : {}),
    ...(item.updatedBy !== undefined ? { updatedBy: item.updatedBy } : {}),
    ...(item.updatedAt !== undefined ? { updatedAt: item.updatedAt } : {}),
  }
}

export class CustomerService {
  /**
   * Creates a customer. When `tin` is absent (or blank), the item is tagged
   * `missingTinFlag` instead - the sparse GSI key that backs "query
   * customers with missing TIN" (MissingTinIndex).
   */
  static async create(
    data: CreateCustomerRequest,
    currentUser: ContextUser
  ): Promise<Customer> {
    const now = getCurrentTimestamp()
    const customerId = uuidv4()
    const trimmedName = data.customerName.trim()
    const hasTin = data.tin !== undefined && data.tin.trim() !== ""

    if (hasTin) {
      assertValidTIN(data.tin as string)
    }

    const item: CustomerItem = {
      PK: buildPK(customerId),
      SK,
      entityType: ENTITY_TYPE,
      customerId,
      customerName: trimmedName,
      nameLower: normalizeNameLower(trimmedName),
      version: 1,
      createdBy: currentUser.userId,
      createdAt: now,
      ...(hasTin
        ? { tin: (data.tin as string).trim() }
        : { missingTinFlag: ENTITY_TYPE }),
      ...(data.registeredAddress !== undefined
        ? { registeredAddress: data.registeredAddress }
        : {}),
      ...(data.businessStyle !== undefined
        ? { businessStyle: data.businessStyle }
        : {}),
      ...(data.email !== undefined ? { email: data.email } : {}),
      ...(data.phone !== undefined ? { phone: data.phone } : {}),
      ...(data.contactPerson !== undefined
        ? { contactPerson: data.contactPerson }
        : {}),
    }

    await docClient.send(
      new PutCommand({
        TableName: APP_TABLE,
        Item: item,
        ConditionExpression: "attribute_not_exists(PK)",
      })
    )

    logger.info("Customer created", {
      customerId,
      customerName: item.customerName,
      hasTin,
    })

    return toCustomer(item)
  }

  static async getById(customerId: string): Promise<Customer | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: APP_TABLE,
        Key: { PK: buildPK(customerId), SK },
      })
    )

    return result.Item ? toCustomer(result.Item as CustomerItem) : null
  }

  /**
   * Partial update with optimistic locking (`version` must match the
   * current stored version, mirrors profile-service). `tin` has three-way
   * semantics distinct from every other field:
   *   - key absent from `data`            -> tin untouched
   *   - key present, non-blank string     -> validated, SET tin, REMOVE missingTinFlag
   *   - key present, null or blank string -> REMOVE tin, SET missingTinFlag
   */
  static async update(
    customerId: string,
    data: UpdateCustomerRequest,
    version: number,
    currentUser: ContextUser
  ): Promise<Customer | null> {
    const now = getCurrentTimestamp()

    const setExpressions: string[] = []
    const removeExpressions: string[] = []
    const expressionAttributeNames: Record<string, string> = {}
    const expressionAttributeValues: Record<string, unknown> = {}

    if (data.customerName !== undefined) {
      const trimmedName = data.customerName.trim()
      setExpressions.push("#customerName = :customerName")
      setExpressions.push("#nameLower = :nameLower")
      expressionAttributeNames["#customerName"] = "customerName"
      expressionAttributeNames["#nameLower"] = "nameLower"
      expressionAttributeValues[":customerName"] = trimmedName
      expressionAttributeValues[":nameLower"] = normalizeNameLower(trimmedName)
    }

    if ("tin" in data) {
      const hasTin =
        data.tin !== null && data.tin !== undefined && data.tin.trim() !== ""

      expressionAttributeNames["#tin"] = "tin"
      expressionAttributeNames["#missingTinFlag"] = "missingTinFlag"

      if (hasTin) {
        assertValidTIN(data.tin as string)
        setExpressions.push("#tin = :tin")
        expressionAttributeValues[":tin"] = (data.tin as string).trim()
        removeExpressions.push("#missingTinFlag")
      } else {
        removeExpressions.push("#tin")
        setExpressions.push("#missingTinFlag = :missingTinFlag")
        expressionAttributeValues[":missingTinFlag"] = ENTITY_TYPE
      }
    }

    const optionalFields: (keyof UpdateCustomerRequest)[] = [
      "registeredAddress",
      "businessStyle",
      "email",
      "phone",
      "contactPerson",
    ]

    for (const field of optionalFields) {
      if (data[field] !== undefined) {
        const nameKey = `#${field}`
        const valueKey = `:${field}`
        setExpressions.push(`${nameKey} = ${valueKey}`)
        expressionAttributeNames[nameKey] = field
        expressionAttributeValues[valueKey] = data[field]
      }
    }

    if (setExpressions.length === 0 && removeExpressions.length === 0) {
      return null
    }

    setExpressions.push("#version = :newVersion")
    expressionAttributeNames["#version"] = "version"
    expressionAttributeValues[":newVersion"] = version + 1

    setExpressions.push("#updatedBy = :updatedBy")
    expressionAttributeNames["#updatedBy"] = "updatedBy"
    expressionAttributeValues[":updatedBy"] = currentUser.userId

    setExpressions.push("#updatedAt = :updatedAt")
    expressionAttributeNames["#updatedAt"] = "updatedAt"
    expressionAttributeValues[":updatedAt"] = now

    expressionAttributeValues[":expectedVersion"] = version

    // SET and REMOVE are separate clauses joined by a space - never a comma
    // between the clause keywords themselves.
    const updateExpression = [
      setExpressions.length > 0 ? `SET ${setExpressions.join(", ")}` : null,
      removeExpressions.length > 0
        ? `REMOVE ${removeExpressions.join(", ")}`
        : null,
    ]
      .filter((clause): clause is string => clause !== null)
      .join(" ")

    try {
      const result = await docClient.send(
        new UpdateCommand({
          TableName: APP_TABLE,
          Key: { PK: buildPK(customerId), SK },
          UpdateExpression: updateExpression,
          ConditionExpression: "#version = :expectedVersion",
          ExpressionAttributeNames: expressionAttributeNames,
          ExpressionAttributeValues: expressionAttributeValues,
          ReturnValues: "ALL_NEW",
        })
      )

      logger.info("Customer updated", {
        customerId,
        updatedBy: currentUser.userId,
        previousVersion: version,
        newVersion: version + 1,
      })

      return result.Attributes
        ? toCustomer(result.Attributes as CustomerItem)
        : null
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        logger.warn("Optimistic lock conflict", {
          customerId,
          expectedVersion: version,
        })
        return null
      }
      throw error
    }
  }

  /**
   * Lists/searches customers via a single Query against whichever GSI the
   * filters call for (see SPECIFICATIONS.md §3):
   *   - no filters            -> EntityNameIndex, entityType = "CUSTOMER"
   *   - search only           -> EntityNameIndex, + begins_with(nameLower, prefix)
   *   - missingTin only       -> MissingTinIndex, missingTinFlag = "CUSTOMER"
   *   - search + missingTin   -> MissingTinIndex, + begins_with(nameLower, prefix)
   * Both indexes share `nameLower` as their sort key, which is what makes
   * the combined case fall out for free.
   */
  static async list(query: ListCustomersQuery): Promise<ListCustomersResult> {
    const prefix =
      query.search !== undefined && query.search.trim() !== ""
        ? normalizeNameLower(query.search)
        : undefined

    const indexName = query.missingTin ? "MissingTinIndex" : "EntityNameIndex"
    const pkAttribute = query.missingTin ? "missingTinFlag" : "entityType"

    const expressionAttributeNames: Record<string, string> = {
      "#pk": pkAttribute,
    }
    const expressionAttributeValues: Record<string, unknown> = {
      ":pk": ENTITY_TYPE,
    }

    let keyConditionExpression = "#pk = :pk"

    if (prefix !== undefined) {
      keyConditionExpression += " AND begins_with(#sk, :prefix)"
      expressionAttributeNames["#sk"] = "nameLower"
      expressionAttributeValues[":prefix"] = prefix
    }

    const result = await docClient.send(
      new QueryCommand({
        TableName: APP_TABLE,
        IndexName: indexName,
        KeyConditionExpression: keyConditionExpression,
        ExpressionAttributeNames: expressionAttributeNames,
        ExpressionAttributeValues: expressionAttributeValues,
        Limit: query.limit,
        ExclusiveStartKey: decodeCursor(query.cursor),
      })
    )

    const items = ((result.Items as CustomerItem[] | undefined) ?? []).map(
      toCustomer
    )

    return {
      items,
      nextCursor: result.LastEvaluatedKey
        ? encodeCursor(result.LastEvaluatedKey)
        : null,
    }
  }
}
