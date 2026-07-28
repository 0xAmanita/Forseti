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
  Company,
  CreateCompanyRequest,
  UpdateCompanyRequest,
  ContextUser,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const COMPANIES_TABLE = config.get("COMPANIES_TABLE")

export class CompanyService {
  static async create(
    data: CreateCompanyRequest,
    currentUser: ContextUser
  ): Promise<Company> {
    const now = getCurrentTimestamp()
    const company: Company = {
      companyId: uuidv4(),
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
        TableName: COMPANIES_TABLE,
        Item: company,
        ConditionExpression: "attribute_not_exists(companyId)",
      })
    )

    logger.info("Company created", {
      companyId: company.companyId,
      tin: company.tin,
      registeredName: company.registeredName,
    })

    return company
  }

  static async getById(companyId: string): Promise<Company | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: COMPANIES_TABLE,
        Key: { companyId },
      })
    )

    return (result.Item as Company) || null
  }

  static async update(
    companyId: string,
    data: UpdateCompanyRequest,
    version: number,
    currentUser: ContextUser
  ): Promise<Company | null> {
    const now = getCurrentTimestamp()

    const updateExpressions: string[] = []
    const expressionAttributeNames: Record<string, string> = {}
    const expressionAttributeValues: Record<string, unknown> = {}

    const fields: (keyof UpdateCompanyRequest)[] = [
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
          TableName: COMPANIES_TABLE,
          Key: { companyId },
          UpdateExpression: `SET ${updateExpressions.join(", ")}`,
          ConditionExpression: "#version = :expectedVersion",
          ExpressionAttributeNames: expressionAttributeNames,
          ExpressionAttributeValues: expressionAttributeValues,
          ReturnValues: "ALL_NEW",
        })
      )

      logger.info("Company updated", {
        companyId,
        updatedBy: currentUser.userId,
        previousVersion: version,
        newVersion: version + 1,
      })

      return (result.Attributes as Company) || null
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        logger.warn("Optimistic lock conflict", {
          companyId,
          expectedVersion: version,
        })
        return null
      }
      throw error
    }
  }
}
