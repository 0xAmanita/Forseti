import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, ScanCommand } from "@aws-sdk/lib-dynamodb"
import { config } from "../utils/config"
import { CompanyProfileForPdf } from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)
const APP_TABLE = config.get("APP_TABLE")

/**
 * Cross-service reach into profile-service's data: invoice-service reads the
 * Profile item directly out of the shared ph-tax-table rather than calling
 * profile-service's HTTP API (same pattern this file replaces, unchanged).
 * A table-wide Scan is acceptable at the current expected cardinality of
 * "exactly one Profile record" - inherited from the pre-existing code this
 * refactor lifts out of invoice.service.ts, not a new limitation.
 */
export class CompanyProfileService {
  static async getActive(): Promise<CompanyProfileForPdf | null> {
    const result = await docClient.send(
      new ScanCommand({
        TableName: APP_TABLE,
        FilterExpression: "#entityType = :entityType",
        ExpressionAttributeNames: { "#entityType": "entityType" },
        ExpressionAttributeValues: { ":entityType": "PROFILE" },
      })
    )

    const item = result.Items?.[0]
    if (!item) {
      return null
    }

    return {
      registeredName: item.registeredName as string,
      tin: item.tin as string,
      rdoCode: item.rdoCode as string,
      registeredAddress: item.registeredAddress as string,
      lineOfBusiness: item.lineOfBusiness as string,
      taxType: item.taxType as CompanyProfileForPdf["taxType"],
      zipCode: item.zipCode as string,
    }
  }
}
