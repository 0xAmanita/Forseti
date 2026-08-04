/**
 * Concurrency Tests for Atomic Series Counter
 *
 * Fires >= 50 simultaneous counter increment requests against a shared
 * in-memory DynamoDB fake with real conditional-update semantics.
 * Asserts: zero duplicate numbers, strict sequential allocation,
 * and a matching InvoiceNumberIssuance record for every issued number.
 */

import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  PutCommandInput,
  GetCommandInput,
  UpdateCommandInput,
} from "@aws-sdk/lib-dynamodb"

type FakeItem = Record<string, unknown>

// ─── Atomic in-memory store ───────────────────────────────────────────────────
// Uses a Mutex-style counter update to simulate DynamoDB's atomic ADD.
// ConditionalCheckFailedException is thrown when the series is ACTIVE but
// exhausted (next_number > range_end), mirroring the real table behaviour.

const {
  seriesStore,
  issuanceStore,
  send,
  PutCommand,
  GetCommand,
  UpdateCommand,
} = vi.hoisted(() => {
  class PutCommand {
    input: PutCommandInput
    constructor(input: PutCommandInput) {
      this.input = input
    }
  }
  class GetCommand {
    input: GetCommandInput
    constructor(input: GetCommandInput) {
      this.input = input
    }
  }
  class UpdateCommand {
    input: UpdateCommandInput
    constructor(input: UpdateCommandInput) {
      this.input = input
    }
  }

  // Separate stores for series and issuance tables
  const seriesStore = new Map<string, FakeItem>()
  const issuanceStore = new Map<string, FakeItem>()

  const send = vi.fn(
    async (command: PutCommand | GetCommand | UpdateCommand) => {
      if (command instanceof PutCommand) {
        const item = command.input.Item as FakeItem
        const table = command.input.TableName as string

        if (table === "test-issuance") {
          const pk = item.PK as string
          const sk = item.SK as string
          issuanceStore.set(`${pk}::${sk}`, { ...item })
          return {}
        }

        // Series put
        const pk = item.PK as string
        const sk = item.SK as string
        seriesStore.set(`${pk}::${sk}`, { ...item })
        return {}
      }

      if (command instanceof GetCommand) {
        const key = command.input.Key as FakeItem
        const storeKey = `${key.PK}::${key.SK}`
        return { Item: seriesStore.get(storeKey) }
      }

      if (command instanceof UpdateCommand) {
        const table = command.input.TableName as string
        const key = command.input.Key as FakeItem
        const storeKey = `${key.PK}::${key.SK}`
        const values = command.input.ExpressionAttributeValues as FakeItem

        if (table === "test-series") {
          const item = seriesStore.get(storeKey)

          if (!item) {
            const { ConditionalCheckFailedException } =
              await import("@aws-sdk/client-dynamodb")
            throw new ConditionalCheckFailedException({
              message: "No item",
              $metadata: {},
            })
          }

          const currentStatus = item.status as string
          const currentNext = item.next_number as number
          const rangeEnd = item.range_end as number

          // Simulate: attribute_exists(PK) AND #status = :active AND next_number <= range_end
          if (currentStatus !== "ACTIVE" || currentNext > rangeEnd) {
            const { ConditionalCheckFailedException } =
              await import("@aws-sdk/client-dynamodb")
            throw new ConditionalCheckFailedException({
              message: "Condition failed",
              $metadata: {},
            })
          }

          // Atomically increment
          const oldNext = currentNext
          const updated: FakeItem = {
            ...item,
            next_number: currentNext + (values[":inc"] as number),
            updated_at: values[":now"],
          }
          seriesStore.set(storeKey, updated)

          // Return OLD_ATTRIBUTES (old item)
          return { Attributes: { ...item, next_number: oldNext } }
        }

        // Status-only updates (EXHAUSTED transition)
        if (table === "test-series") {
          const item = seriesStore.get(storeKey)
          if (item) {
            seriesStore.set(storeKey, {
              ...item,
              status: values[":exhausted"] || item.status,
            })
          }
          return {}
        }

        return {}
      }

      throw new Error(
        `Unhandled command for table ${(command as UpdateCommand).input.TableName}`
      )
    }
  )

  return {
    seriesStore,
    issuanceStore,
    send,
    PutCommand,
    GetCommand,
    UpdateCommand,
  }
})

vi.mock("../../utils/config", () => ({
  config: {
    get: (key: string) => {
      const values: Record<string, string> = {
        REGION: "ap-southeast-1",
        INVOICE_SERIES_TABLE: "test-series",
        INVOICE_ISSUANCE_TABLE: "test-issuance",
      }
      return values[key] ?? ""
    },
    isDevelopment: () => false,
    isProduction: () => true,
  },
}))

vi.mock("@aws-sdk/client-dynamodb", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@aws-sdk/client-dynamodb")>()
  return { ...actual, DynamoDBClient: vi.fn() }
})

vi.mock("@aws-sdk/lib-dynamodb", () => ({
  DynamoDBDocumentClient: { from: () => ({ send }) },
  PutCommand,
  GetCommand,
  UpdateCommand,
}))

import { incrementSeriesCounter } from "@ph-tax/shared"
import { getDynamoDocumentClient } from "@ph-tax/shared"

const SERIES_TABLE = "test-series"
const ISSUANCE_TABLE = "test-issuance"
const COMPANY_ID = "company-concurrency-test"
const SERIES_ID = "series-concurrency-test"
const RANGE_START = 1
const CONCURRENT_CALLERS = 50

// ─── Helpers ──────────────────────────────────────────────────────────────────

function seedActiveSeries(rangeEnd: number) {
  const pk = `COMPANY#${COMPANY_ID}`
  const sk = `SERIES#${SERIES_ID}`
  seriesStore.set(`${pk}::${sk}`, {
    PK: pk,
    SK: sk,
    id: SERIES_ID,
    company_id: COMPANY_ID,
    branch_code: "00000",
    document_type: "SALES_INVOICE",
    permit_type: "ATP",
    permit_reference: "ATP-2024-001",
    range_start: RANGE_START,
    range_end: rangeEnd,
    next_number: RANGE_START,
    status: "ACTIVE",
    version: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("Atomic Counter Concurrency", () => {
  beforeEach(() => {
    seriesStore.clear()
    issuanceStore.clear()
    send.mockClear()
  })

  it(`fires ${CONCURRENT_CALLERS} parallel callers and produces zero duplicate numbers`, async () => {
    seedActiveSeries(RANGE_START + CONCURRENT_CALLERS - 1)

    // Stub getDynamoDocumentClient to return our fake docClient
    const fakeDocClient = { send } as unknown as ReturnType<
      typeof getDynamoDocumentClient
    >

    const results = await Promise.all(
      Array.from({ length: CONCURRENT_CALLERS }, () =>
        incrementSeriesCounter({
          docClient: fakeDocClient,
          seriesTableName: SERIES_TABLE,
          issuanceTableName: ISSUANCE_TABLE,
          companyId: COMPANY_ID,
          seriesId: SERIES_ID,
        })
      )
    )

    const issuedNumbers = results.map((r) => r.issuedNumber)

    // Zero duplicates
    const unique = new Set(issuedNumbers)
    expect(unique.size).toBe(CONCURRENT_CALLERS)

    // All numbers are within range
    issuedNumbers.forEach((n) => {
      expect(n).toBeGreaterThanOrEqual(RANGE_START)
      expect(n).toBeLessThanOrEqual(RANGE_START + CONCURRENT_CALLERS - 1)
    })
  })

  it("produces a matching issuance log entry for every issued number", async () => {
    seedActiveSeries(RANGE_START + CONCURRENT_CALLERS - 1)

    const fakeDocClient = { send } as unknown as ReturnType<
      typeof getDynamoDocumentClient
    >

    const results = await Promise.all(
      Array.from({ length: CONCURRENT_CALLERS }, () =>
        incrementSeriesCounter({
          docClient: fakeDocClient,
          seriesTableName: SERIES_TABLE,
          issuanceTableName: ISSUANCE_TABLE,
          companyId: COMPANY_ID,
          seriesId: SERIES_ID,
        })
      )
    )

    // Each result must have an issuanceId
    results.forEach((r) => {
      expect(r.issuanceId).toBeTruthy()
    })

    // Issuance table must have exactly CONCURRENT_CALLERS entries
    expect(issuanceStore.size).toBe(CONCURRENT_CALLERS)
  })

  it("rejects requests once the series range is exhausted", async () => {
    // Range of only 5
    const SMALL_RANGE = 5
    seedActiveSeries(RANGE_START + SMALL_RANGE - 1)

    const fakeDocClient = { send } as unknown as ReturnType<
      typeof getDynamoDocumentClient
    >

    const settled = await Promise.allSettled(
      Array.from({ length: CONCURRENT_CALLERS }, () =>
        incrementSeriesCounter({
          docClient: fakeDocClient,
          seriesTableName: SERIES_TABLE,
          issuanceTableName: ISSUANCE_TABLE,
          companyId: COMPANY_ID,
          seriesId: SERIES_ID,
        })
      )
    )

    const fulfilled = settled.filter((r) => r.status === "fulfilled")
    const rejected = settled.filter((r) => r.status === "rejected")

    // Only SMALL_RANGE numbers can succeed
    expect(fulfilled).toHaveLength(SMALL_RANGE)
    // The remaining callers must be rejected
    expect(rejected).toHaveLength(CONCURRENT_CALLERS - SMALL_RANGE)
  })

  it("produces strictly sequential formatted numbers", async () => {
    seedActiveSeries(RANGE_START + CONCURRENT_CALLERS - 1)

    const fakeDocClient = { send } as unknown as ReturnType<
      typeof getDynamoDocumentClient
    >

    const results = await Promise.all(
      Array.from({ length: CONCURRENT_CALLERS }, () =>
        incrementSeriesCounter({
          docClient: fakeDocClient,
          seriesTableName: SERIES_TABLE,
          issuanceTableName: ISSUANCE_TABLE,
          companyId: COMPANY_ID,
          seriesId: SERIES_ID,
        })
      )
    )

    const sorted = [...results].sort((a, b) => a.issuedNumber - b.issuedNumber)

    sorted.forEach((r, i) => {
      expect(r.issuedNumber).toBe(RANGE_START + i)
      expect(r.formattedNumber).toBe(String(RANGE_START + i).padStart(6, "0"))
    })
  })
})
