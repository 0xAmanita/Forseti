/**
 * Shared Atomic Series Counter Logic
 */

import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  UpdateCommand,
  PutCommand,
  GetCommand,
} from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"

export class SeriesNotFoundError extends Error {
  constructor(public seriesId: string) {
    super(`Invoice series not found: ${seriesId}`)
    this.name = "SeriesNotFoundError"
  }
}

export class SeriesNotActiveError extends Error {
  constructor(
    public seriesId: string,
    public status: string
  ) {
    super(
      `Invoice series ${seriesId} is not ACTIVE (current status: ${status})`
    )
    this.name = "SeriesNotActiveError"
  }
}

export class SeriesExhaustedError extends Error {
  constructor(public seriesId: string) {
    super(`Invoice series ${seriesId} has reached its maximum range limit`)
    this.name = "SeriesExhaustedError"
  }
}

export interface IncrementSeriesCounterParams {
  docClient: DynamoDBDocumentClient
  seriesTableName: string
  issuanceTableName: string
  companyId: string
  seriesId: string
  invoiceId?: string
}

export interface IncrementSeriesCounterResult {
  seriesId: string
  issuedNumber: number
  formattedNumber: string
  issuanceId: string
  issuedAt: string
}

/**
 * Helper to zero-pad a numeric sequence
 */
export function formatSequenceNumber(
  prefix: string | undefined,
  num: number,
  padding: number = 6
): string {
  const padded = String(num).padStart(padding, "0")
  return prefix ? `${prefix}-${padded}` : padded
}

/**
 * Atomically increments the next_number on ph-tax-invoice-series table and
 * logs an entry in ph-tax-invoice-issuance table.
 */
export async function incrementSeriesCounter(
  params: IncrementSeriesCounterParams
): Promise<IncrementSeriesCounterResult> {
  const {
    docClient,
    seriesTableName,
    issuanceTableName,
    companyId,
    seriesId,
    invoiceId,
  } = params

  const pk = `COMPANY#${companyId}`
  const sk = `SERIES#${seriesId}`

  try {
    const updateResult = await docClient.send(
      new UpdateCommand({
        TableName: seriesTableName,
        Key: { PK: pk, SK: sk },
        UpdateExpression: "ADD next_number :inc SET updated_at = :now",
        ConditionExpression:
          "attribute_exists(PK) AND #status = :active AND next_number <= range_end",
        ExpressionAttributeNames: {
          "#status": "status",
        },
        ExpressionAttributeValues: {
          ":inc": 1,
          ":active": "ACTIVE",
          ":now": new Date().toISOString(),
        },
        ReturnValues: "ALL_OLD",
      })
    )

    const oldItem = updateResult.Attributes
    if (!oldItem) {
      throw new SeriesNotFoundError(seriesId)
    }

    const issuedNumber = oldItem.next_number as number
    const prefix = oldItem.series_prefix as string | undefined
    const formattedNumber = formatSequenceNumber(prefix, issuedNumber)
    const issuedAt = new Date().toISOString()
    const issuanceId = uuidv4()

    // Write issuance audit log
    const issuancePk = `SERIES#${seriesId}`
    const issuanceSk = `ISSUED#${String(issuedNumber).padStart(12, "0")}`

    await docClient.send(
      new PutCommand({
        TableName: issuanceTableName,
        Item: {
          PK: issuancePk,
          SK: issuanceSk,
          id: issuanceId,
          series_id: seriesId,
          issued_number: issuedNumber,
          invoice_id: invoiceId || null,
          issued_at: issuedAt,
          status: "ISSUED",
        },
      })
    )

    // Check if the series just reached exhaustion (issued total range)
    if (issuedNumber >= (oldItem.range_end as number)) {
      try {
        await docClient.send(
          new UpdateCommand({
            TableName: seriesTableName,
            Key: { PK: pk, SK: sk },
            UpdateExpression: "SET #status = :exhausted, updated_at = :now",
            ConditionExpression: "#status = :active",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: {
              ":exhausted": "EXHAUSTED",
              ":active": "ACTIVE",
              ":now": new Date().toISOString(),
            },
          })
        )
      } catch (err) {
        // Safe to swallow conditional failures if another call already marked it EXHAUSTED
      }
    }

    return {
      seriesId,
      issuedNumber,
      formattedNumber,
      issuanceId,
      issuedAt,
    }
  } catch (error) {
    if (error instanceof ConditionalCheckFailedException) {
      // Fetch current state to report accurate error
      const current = await docClient.send(
        new GetCommand({
          TableName: seriesTableName,
          Key: { PK: pk, SK: sk },
        })
      )

      if (!current.Item) {
        throw new SeriesNotFoundError(seriesId)
      }

      if (current.Item.status !== "ACTIVE") {
        throw new SeriesNotActiveError(seriesId, current.Item.status)
      }

      if (current.Item.next_number > current.Item.range_end) {
        throw new SeriesExhaustedError(seriesId)
      }
    }
    throw error
  }
}
