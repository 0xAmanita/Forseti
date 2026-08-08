/**
 * Tax Rate Service
 * DynamoDB access for versioned, effective-dated tax rates (CP-03),
 * stored in the shared single-table ph-tax-table.
 */

import {
  DynamoDBClient,
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  QueryCommand,
  PutCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { isValidIsoDate } from "../utils/validators"
import {
  AppError,
  ErrorCode,
  CreateTaxRateInput,
  TaxRate,
  TaxRateItem,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const APP_TABLE = config.get("APP_TABLE")

// Sentinel used only for range-overlap comparisons; never persisted.
const OPEN_ENDED_SENTINEL = "9999-12-31"

/**
 * Single-table key scheme for TaxRate items (see SPECIFICATIONS.md):
 *   PK = "TAXRATE#<rateKey>"     e.g. "TAXRATE#VAT", "TAXRATE#EWT#WC160"
 *   SK = "RATE#<effectiveFrom>"  e.g. "RATE#2024-01-01"
 * All TaxRate sort keys share this exact prefix, so lexicographic
 * comparison (<=, <, >) behaves identically to comparing the raw dates.
 */
function buildPK(rateKey: string): string {
  return `TAXRATE#${rateKey}`
}

function buildSK(effectiveFrom: string): string {
  return `RATE#${effectiveFrom}`
}

/** Strip the storage-only PK/SK/entityType fields before returning to callers. */
function toTaxRate(item: TaxRateItem): TaxRate {
  return {
    rateKey: item.rateKey,
    effectiveFrom: item.effectiveFrom,
    effectiveTo: item.effectiveTo,
    rate: item.rate,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
    ...(item.description !== undefined
      ? { description: item.description }
      : {}),
  }
}

/**
 * Half-open interval overlap check: [aFrom, aTo) intersects [bFrom, bTo).
 * A null end date is treated as open-ended (unbounded future).
 */
function rangesOverlap(
  aFrom: string,
  aTo: string | null,
  bFrom: string,
  bTo: string | null
): boolean {
  const aEnd = aTo ?? OPEN_ENDED_SENTINEL
  const bEnd = bTo ?? OPEN_ENDED_SENTINEL
  return aFrom < bEnd && bFrom < aEnd
}

export class TaxRateService {
  /**
   * Resolve the version of `rateKey` active on `asOfDate`. Returns null
   * when no version covers that date - "no rate exists" is a valid,
   * non-error outcome per the acceptance criteria.
   */
  static async resolveRate(
    rateKey: string,
    asOfDate: string
  ): Promise<TaxRate | null> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: APP_TABLE,
        KeyConditionExpression: "PK = :pk AND SK <= :sk",
        ExpressionAttributeValues: {
          ":pk": buildPK(rateKey),
          ":sk": buildSK(asOfDate),
        },
        ScanIndexForward: false,
        Limit: 1,
      })
    )

    const item = result.Items?.[0] as TaxRateItem | undefined
    if (!item) {
      return null
    }

    // effectiveTo is exclusive - a version that already closed on/before
    // asOfDate no longer covers it.
    if (item.effectiveTo !== null && item.effectiveTo <= asOfDate) {
      return null
    }

    return toTaxRate(item)
  }

  /**
   * Create a new rate version for a rateKey.
   *
   * - Rejects with 409 if [effectiveFrom, effectiveTo) overlaps any
   *   existing version, with one exception: a new open-ended version that
   *   starts after the currently-open version isn't an overlap, it's a
   *   version rollover (see auto-close below).
   * - Auto-closes the currently-open version (sets its effectiveTo to the
   *   new version's effectiveFrom) when the new version is itself
   *   open-ended. The close + insert run in a single TransactWriteItems so
   *   they can't race or partially apply.
   */
  static async createRate(input: CreateTaxRateInput): Promise<TaxRate> {
    this.validateInput(input)

    const newItem: TaxRateItem = {
      PK: buildPK(input.rateKey),
      SK: buildSK(input.effectiveFrom),
      entityType: "TAX_RATE",
      rateKey: input.rateKey,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo ?? null,
      rate: input.rate,
      createdBy: input.createdBy,
      createdAt: new Date().toISOString(),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
    }

    const existingVersions = await this.listVersions(input.rateKey)

    const isAutoCloseTarget = (version: TaxRateItem): boolean =>
      version.effectiveTo === null &&
      newItem.effectiveTo === null &&
      newItem.effectiveFrom > version.effectiveFrom

    for (const existing of existingVersions) {
      if (isAutoCloseTarget(existing)) {
        continue
      }

      if (
        rangesOverlap(
          newItem.effectiveFrom,
          newItem.effectiveTo,
          existing.effectiveFrom,
          existing.effectiveTo
        )
      ) {
        throw new AppError(
          409,
          ErrorCode.CONFLICT,
          `New rate period overlaps an existing version of "${input.rateKey}" ` +
            `(${existing.effectiveFrom} to ${existing.effectiveTo ?? "present"})`,
          { rateKey: input.rateKey, conflictingVersion: toTaxRate(existing) }
        )
      }
    }

    const closeTarget = existingVersions.find(isAutoCloseTarget)

    try {
      if (closeTarget) {
        await docClient.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: APP_TABLE,
                  Key: { PK: closeTarget.PK, SK: closeTarget.SK },
                  UpdateExpression: "SET effectiveTo = :newEffectiveTo",
                  ConditionExpression:
                    "effectiveTo = :expectedCurrentEffectiveTo",
                  ExpressionAttributeValues: {
                    ":newEffectiveTo": newItem.effectiveFrom,
                    ":expectedCurrentEffectiveTo": null,
                  },
                },
              },
              {
                Put: {
                  TableName: APP_TABLE,
                  Item: newItem,
                  ConditionExpression: "attribute_not_exists(PK)",
                },
              },
            ],
          })
        )

        logger.info(
          "Tax rate version created and previous version auto-closed",
          {
            rateKey: newItem.rateKey,
            effectiveFrom: newItem.effectiveFrom,
            closedVersionEffectiveFrom: closeTarget.effectiveFrom,
          }
        )
      } else {
        await docClient.send(
          new PutCommand({
            TableName: APP_TABLE,
            Item: newItem,
            ConditionExpression: "attribute_not_exists(PK)",
          })
        )

        logger.info("Tax rate version created", {
          rateKey: newItem.rateKey,
          effectiveFrom: newItem.effectiveFrom,
        })
      }
    } catch (error) {
      if (
        error instanceof ConditionalCheckFailedException ||
        error instanceof TransactionCanceledException
      ) {
        throw new AppError(
          409,
          ErrorCode.CONFLICT,
          `A version of "${input.rateKey}" starting ${input.effectiveFrom} already exists, ` +
            "or the version being auto-closed changed concurrently",
          { rateKey: input.rateKey, effectiveFrom: input.effectiveFrom }
        )
      }
      throw error
    }

    return toTaxRate(newItem)
  }

  /**
   * Fetch every version for a rateKey (no date filter) as clean TaxRate domain objects,
   * sorted chronologically by effectiveFrom.
   */
  static async listAllVersions(rateKey: string): Promise<TaxRate[]> {
    const items = await this.listVersions(rateKey)
    return items.map(toTaxRate)
  }

  /**
   * Fetch every version for a rateKey (no date filter), as raw storage
   * items (PK/SK intact) since callers use them to build the auto-close
   * Update's Key. Rate changes are infrequent - a handful of versions per
   * tax type/ATC code over the years - so a single unpaginated Query is
   * sufficient.
   */
  private static async listVersions(rateKey: string): Promise<TaxRateItem[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: APP_TABLE,
        KeyConditionExpression: "PK = :pk",
        ExpressionAttributeValues: { ":pk": buildPK(rateKey) },
      })
    )

    return (result.Items as TaxRateItem[]) || []
  }

  private static validateInput(input: CreateTaxRateInput): void {
    if (!input.rateKey || typeof input.rateKey !== "string") {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "rateKey is required")
    }

    if (
      typeof input.rate !== "number" ||
      !Number.isFinite(input.rate) ||
      input.rate < 0
    ) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "rate must be a non-negative number"
      )
    }

    if (!isValidIsoDate(input.effectiveFrom)) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "effectiveFrom must be a valid ISO date (YYYY-MM-DD)"
      )
    }

    if (input.effectiveTo !== undefined && input.effectiveTo !== null) {
      if (!isValidIsoDate(input.effectiveTo)) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "effectiveTo must be a valid ISO date (YYYY-MM-DD)"
        )
      }

      if (input.effectiveFrom >= input.effectiveTo) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "effectiveFrom must be before effectiveTo"
        )
      }
    }
  }
}
