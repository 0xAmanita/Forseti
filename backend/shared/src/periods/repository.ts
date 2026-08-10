import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  GetCommand,
  BatchGetCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb"
import { buildPeriodPK, PERIOD_SK, PERIOD_GSI1PK } from "./key"
import { AccountingPeriodRecord } from "./types"

const BATCH_GET_LIMIT = 100

function getTableName(): string {
  return process.env.APP_TABLE || ""
}

function getRegion(): string {
  return process.env.REGION || process.env.AWS_REGION || "ap-southeast-1"
}

const client = new DynamoDBClient({ region: getRegion() })
const docClient = DynamoDBDocumentClient.from(client)

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

/**
 * Read-only access to ACCOUNTING_PERIOD rows in ph-tax-table. All writes live
 * in period-service so a bug in a consumer can never mutate a lock.
 */
export class PeriodLockRepository {
  /** One GetItem. Returns null when no record exists (== implicitly OPEN). */
  static async getByCode(
    periodCode: string
  ): Promise<AccountingPeriodRecord | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: getTableName(),
        Key: { PK: buildPeriodPK(periodCode), SK: PERIOD_SK },
      })
    )

    return (result.Item as AccountingPeriodRecord) || null
  }

  /**
   * BatchGetItem over de-duplicated period codes. Chunks at 100 keys - the
   * DynamoDB BatchGetItem hard limit - and retries UnprocessedKeys once.
   */
  static async getManyByCode(
    periodCodes: string[]
  ): Promise<Map<string, AccountingPeriodRecord>> {
    const results = new Map<string, AccountingPeriodRecord>()
    const uniqueCodes = Array.from(new Set(periodCodes))
    if (uniqueCodes.length === 0) {
      return results
    }

    const tableName = getTableName()

    for (const codeChunk of chunk(uniqueCodes, BATCH_GET_LIMIT)) {
      let keys: Array<{ PK: string; SK: string }> = codeChunk.map((code) => ({
        PK: buildPeriodPK(code),
        SK: PERIOD_SK,
      }))
      let attempts = 0

      while (keys.length > 0 && attempts <= 1) {
        const response = await docClient.send(
          new BatchGetCommand({
            RequestItems: {
              [tableName]: { Keys: keys },
            },
          })
        )

        const items =
          (response.Responses?.[tableName] as AccountingPeriodRecord[]) || []
        for (const item of items) {
          results.set(item.period, item)
        }

        const unprocessed = response.UnprocessedKeys?.[tableName]?.Keys as
          Array<{ PK: string; SK: string }> | undefined
        keys = unprocessed && unprocessed.length > 0 ? unprocessed : []
        attempts += 1
      }
    }

    return results
  }

  /** Query GSI1 for a contiguous month range, ascending. */
  static async listByRange(
    fromMonthCode: string,
    toMonthCode: string
  ): Promise<AccountingPeriodRecord[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: getTableName(),
        IndexName: "GSI1",
        KeyConditionExpression:
          "GSI1PK = :gsi1pk AND GSI1SK BETWEEN :from AND :to",
        ExpressionAttributeValues: {
          ":gsi1pk": PERIOD_GSI1PK,
          ":from": fromMonthCode,
          ":to": toMonthCode,
        },
        ScanIndexForward: true,
      })
    )

    return (result.Items as AccountingPeriodRecord[]) || []
  }
}
