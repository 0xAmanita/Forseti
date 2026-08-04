/**
 * Shared DynamoDB DocumentClient factory for Invoice Series Service
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb"

export function getDynamoDocumentClient(region: string = "ap-southeast-1") {
  const client = new DynamoDBClient({ region })
  return DynamoDBDocumentClient.from(client)
}
