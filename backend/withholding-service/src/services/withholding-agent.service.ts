import { ScanCommand, DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb"
import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { AppError, ErrorCode, WithholdingAgent } from "../types"
import { config } from "../utils/config"
import { logger } from "../utils/logger"

interface ProfileRecord {
  registeredName?: string
  tin?: string
  rdoCode?: string
  registeredAddress?: string
  zipCode?: string
  lineOfBusiness?: string
  taxType?: string
}

export class WithholdingAgentService {
  private static client = DynamoDBDocumentClient.from(
    new DynamoDBClient({ region: config.get("REGION") })
  )

  static async get(): Promise<WithholdingAgent> {
    const tableName = config.get("APP_TABLE")

    // Read the company profile out of ph-tax-table, following the cross-service-read
    // pattern documented at invoice-service/src/services/company-profile.service.ts.
    // Cardinality is "exactly one Profile record"; we take Items[0]. No Limit: a
    // Scan's Limit caps items read *before* FilterExpression is applied, so
    // Limit: 1 on a multi-entity table would almost always filter down to zero
    // results even when a PROFILE row exists elsewhere in the table.
    const result = await this.client.send(
      new ScanCommand({
        TableName: tableName,
        FilterExpression: "#entityType = :entityType",
        ExpressionAttributeNames: {
          "#entityType": "entityType",
        },
        ExpressionAttributeValues: {
          ":entityType": "PROFILE",
        },
      })
    )

    if (!result.Items || result.Items.length === 0) {
      logger.warn("No PROFILE record found in database")
      throw new AppError(
        422,
        ErrorCode.WITHHOLDING_AGENT_NOT_CONFIGURED,
        "Withholding agent profile is not configured. Please set up your company profile first.",
        {
          missingFields: [
            "registeredName",
            "tin",
            "rdoCode",
            "registeredAddress",
          ],
        }
      )
    }

    const profile = result.Items[0] as ProfileRecord
    const missingFields: string[] = []

    if (!profile.registeredName || profile.registeredName.trim() === "") {
      missingFields.push("registeredName")
    }
    if (!profile.tin || profile.tin.trim() === "") {
      missingFields.push("tin")
    }
    if (!profile.rdoCode || profile.rdoCode.trim() === "") {
      missingFields.push("rdoCode")
    }
    if (!profile.registeredAddress || profile.registeredAddress.trim() === "") {
      missingFields.push("registeredAddress")
    }

    if (missingFields.length > 0) {
      logger.warn("PROFILE record exists but is incomplete", { missingFields })
      throw new AppError(
        422,
        ErrorCode.WITHHOLDING_AGENT_NOT_CONFIGURED,
        `Withholding agent profile is incomplete. Missing required fields: ${missingFields.join(", ")}`,
        { missingFields }
      )
    }

    return {
      registeredName: profile.registeredName!,
      tin: profile.tin!,
      rdoCode: profile.rdoCode!,
      registeredAddress: profile.registeredAddress!,
      zipCode: profile.zipCode,
      lineOfBusiness: profile.lineOfBusiness,
      taxType: profile.taxType,
      categoryOfWithholdingAgent: "PRIVATE",
    }
  }
}
