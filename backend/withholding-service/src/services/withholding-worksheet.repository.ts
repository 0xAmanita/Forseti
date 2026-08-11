/**
 * Withholding Worksheet Repository
 * DynamoDB access for WITHHOLDING_WORKSHEET / WITHHOLDING_WORKSHEET_REVISION
 * rows, stored in the shared single-table ph-tax-table (AD-1, AD-12). Keys
 * are built locally here rather than in @ph-tax/shared - no other service
 * reads withholding worksheets (AD-12).
 */

import {
  DynamoDBClient,
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  AppError,
  ErrorCode,
  WithholdingFormType,
  WithholdingWorksheet,
  WithholdingWorksheetItem,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
// removeUndefinedValues is mandatory: `month`, `payeeSchedule` and
// `monthlyBreakdown` are legitimately undefined on one of the two form types.
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})

const APP_TABLE = config.get("APP_TABLE")

const CURRENT_SK = "WORKSHEET#METADATA"
const GSI1PK_WORKSHEET = "WHTAX_WORKSHEET"

// DynamoDB's hard item limit is 400 KB; leave headroom below it.
const ITEM_SIZE_LIMIT_BYTES = 380_000

function buildPK(formType: WithholdingFormType, periodCode: string): string {
  return `WHTAX#${formType}#${periodCode}`
}

function buildRevisionSK(revision: number): string {
  return `REVISION#${String(revision).padStart(6, "0")}`
}

/**
 * `periodStart` (an ISO date), not `periodCode`, because "2026-Q1" sorts
 * *after* "2026-12" lexicographically ("Q" > "1"). Keying on periodStart
 * keeps GSI1 chronological, which the list endpoint's BETWEEN query depends
 * on. The `#<formType>` suffix disambiguates the month-1 0619-E from the
 * quarter's 1601-EQ, which share a periodStart.
 */
function buildGSI1SK(
  periodStart: string,
  formType: WithholdingFormType
): string {
  return `${periodStart}#${formType}`
}

function itemSizeBytes(item: unknown): number {
  return Buffer.byteLength(JSON.stringify(item), "utf8")
}

/**
 * Shed the largest optional payload first, then the next, and record why.
 * Order: sourceTransactionIds -> payeeSchedule. atcGroups/summary/formLines
 * are never shed - they *are* the worksheet.
 */
function applySizeGuard(
  item: WithholdingWorksheetItem
): WithholdingWorksheetItem {
  let bytes = itemSizeBytes(item)
  if (bytes <= ITEM_SIZE_LIMIT_BYTES) {
    return item
  }

  const shed: string[] = []

  if (item.sourceTransactionIds.length > 0) {
    item.sourceTransactionIds = []
    shed.push("sourceTransactionIds")
    bytes = itemSizeBytes(item)
  }

  if (
    bytes > ITEM_SIZE_LIMIT_BYTES &&
    item.payeeSchedule &&
    item.payeeSchedule.length > 0
  ) {
    item.payeeSchedule = undefined
    shed.push("payeeSchedule")
    bytes = itemSizeBytes(item)
  }

  if (shed.length > 0) {
    item.truncated = true
    item.truncationReason = `${shed.join(", ")} omitted: worksheet payload exceeded 380KB`
    logger.warn(
      "Worksheet payload exceeded the item-size guard; shedding optional fields",
      {
        formType: item.formType,
        periodCode: item.periodCode,
        shed,
        bytes,
      }
    )
  }

  if (bytes > ITEM_SIZE_LIMIT_BYTES) {
    throw new AppError(
      422,
      ErrorCode.UNPROCESSABLE_ENTITY,
      `Worksheet for ${item.periodCode} (${item.formType}) exceeds the DynamoDB item size limit even after shedding optional payloads: ${bytes} bytes`,
      { periodCode: item.periodCode, formType: item.formType, bytes }
    )
  }

  return item
}

/**
 * Fields the repository computes itself; a caller-supplied `revision` is
 * ignored and always recomputed from `previous` (0 for first generation).
 */
export type WorksheetToPersist = Omit<
  WithholdingWorksheet,
  "version" | "createdAt" | "updatedAt"
>

export class WithholdingWorksheetRepository {
  static async getCurrent(
    formType: WithholdingFormType,
    periodCode: string
  ): Promise<WithholdingWorksheetItem | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: APP_TABLE,
        Key: { PK: buildPK(formType, periodCode), SK: CURRENT_SK },
      })
    )

    return (result.Item as WithholdingWorksheetItem) ?? null
  }

  static async getRevision(
    formType: WithholdingFormType,
    periodCode: string,
    revision: number
  ): Promise<WithholdingWorksheetItem | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: APP_TABLE,
        Key: {
          PK: buildPK(formType, periodCode),
          SK: buildRevisionSK(revision),
        },
      })
    )

    return (result.Item as WithholdingWorksheetItem) ?? null
  }

  static async listRevisions(
    formType: WithholdingFormType,
    periodCode: string
  ): Promise<WithholdingWorksheetItem[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: APP_TABLE,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": buildPK(formType, periodCode),
          ":prefix": "REVISION#",
        },
      })
    )

    return (result.Items as WithholdingWorksheetItem[]) ?? []
  }

  /** Query GSI1 for a chronological window of current worksheet rows only -
   *  revision rows carry no GSI1 keys, so this never needs to filter them out. */
  static async listByRange(
    fromDate: string,
    toDate: string,
    limit?: number
  ): Promise<WithholdingWorksheetItem[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: APP_TABLE,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND GSI1SK BETWEEN :from AND :to",
        ExpressionAttributeValues: {
          ":pk": GSI1PK_WORKSHEET,
          ":from": `${fromDate}#`,
          ":to": `${toDate}#￿`,
        },
        ScanIndexForward: true,
        ...(limit !== undefined ? { Limit: limit } : {}),
      })
    )

    return (result.Items as WithholdingWorksheetItem[]) ?? []
  }

  /**
   * First generation: a single conditional Put. Regeneration: a two-item
   * transaction that demotes the previous current row to a REVISION#
   * snapshot and writes the new current row under an optimistic-lock
   * ConditionExpression, atomically.
   */
  static async save(
    worksheet: WorksheetToPersist,
    previous: WithholdingWorksheetItem | null
  ): Promise<WithholdingWorksheetItem> {
    const now = new Date().toISOString()

    const item = applySizeGuard({
      ...worksheet,
      revision: previous ? previous.revision + 1 : 1,
      version: previous ? previous.version + 1 : 1,
      createdAt: previous ? previous.createdAt : now,
      updatedAt: now,
      PK: buildPK(worksheet.formType, worksheet.periodCode),
      SK: CURRENT_SK,
      GSI1PK: GSI1PK_WORKSHEET,
      GSI1SK: buildGSI1SK(worksheet.periodStart, worksheet.formType),
      entityType: "WITHHOLDING_WORKSHEET",
    })

    if (!previous) {
      try {
        await docClient.send(
          new PutCommand({
            TableName: APP_TABLE,
            Item: item,
            ConditionExpression: "attribute_not_exists(PK)",
          })
        )
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) {
          throw new AppError(
            409,
            ErrorCode.CONFLICT,
            "Concurrent modification error. Please refresh and try again."
          )
        }
        throw error
      }

      return item
    }

    // Sparse-index trick: the demoted revision row carries no GSI1 keys, so
    // GSI1 always projects exactly one row per worksheet.
    const {
      GSI1PK: _prevGSI1PK,
      GSI1SK: _prevGSI1SK,
      ...previousWithoutGSI1
    } = previous
    const revisionItem: WithholdingWorksheetItem = {
      ...previousWithoutGSI1,
      SK: buildRevisionSK(previous.revision),
      entityType: "WITHHOLDING_WORKSHEET_REVISION",
      status: "SUPERSEDED",
    }

    try {
      await docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: APP_TABLE,
                Item: revisionItem,
                ConditionExpression: "attribute_not_exists(SK)",
              },
            },
            {
              Put: {
                TableName: APP_TABLE,
                Item: item,
                ConditionExpression: "#version = :previousVersion",
                ExpressionAttributeNames: { "#version": "version" },
                ExpressionAttributeValues: {
                  ":previousVersion": previous.version,
                },
              },
            },
          ],
        })
      )
    } catch (error) {
      if (error instanceof TransactionCanceledException) {
        throw new AppError(
          409,
          ErrorCode.CONFLICT,
          "Concurrent modification error. Please refresh and try again."
        )
      }
      throw error
    }

    return item
  }
}
