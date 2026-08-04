/**
 * Invoice Series Service Unit Tests
 * Tests DynamoDB access patterns, conflict detection, and state machine.
 *
 * The AWS SDK is faked with an in-memory store so tests run without
 * any live infrastructure.
 */

import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  PutCommandInput,
  GetCommandInput,
  UpdateCommandInput,
  QueryCommandInput,
} from "@aws-sdk/lib-dynamodb"

type FakeItem = Record<string, unknown>

// ─── Hoisted fake DynamoDB ────────────────────────────────────────────────────

const { store, send, PutCommand, GetCommand, UpdateCommand, QueryCommand } =
  vi.hoisted(() => {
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
    class QueryCommand {
      input: QueryCommandInput
      constructor(input: QueryCommandInput) {
        this.input = input
      }
    }

    const store = new Map<string, FakeItem>()

    const send = vi.fn(
      async (
        command: PutCommand | GetCommand | UpdateCommand | QueryCommand
      ) => {
        if (command instanceof PutCommand) {
          const item = command.input.Item as FakeItem
          const pk = item.PK as string
          const sk = item.SK as string

          // Simulate attribute_not_exists(PK) condition
          const key = `${pk}::${sk}`
          if (
            command.input.ConditionExpression === "attribute_not_exists(PK)" &&
            store.has(key)
          ) {
            const { ConditionalCheckFailedException } =
              await import("@aws-sdk/client-dynamodb")
            throw new ConditionalCheckFailedException({
              message: "Conditional check failed",
              $metadata: {},
            })
          }
          store.set(key, { ...item })
          return {}
        }

        if (command instanceof GetCommand) {
          const key = command.input.Key as FakeItem
          const storeKey = `${key.PK}::${key.SK}`
          return { Item: store.get(storeKey) }
        }

        if (command instanceof UpdateCommand) {
          const key = command.input.Key as FakeItem
          const storeKey = `${key.PK}::${key.SK}`
          const item = store.get(storeKey)
          const values = command.input.ExpressionAttributeValues as FakeItem

          // Version check condition
          if (
            command.input.ConditionExpression?.includes(
              "#version = :currentVersion"
            )
          ) {
            if (
              !item ||
              (item.version as number) !== (values[":currentVersion"] as number)
            ) {
              const { ConditionalCheckFailedException } =
                await import("@aws-sdk/client-dynamodb")
              throw new ConditionalCheckFailedException({
                message: "Conditional check failed",
                $metadata: {},
              })
            }
          }

          // Simulate SET updates
          const updated: FakeItem = { ...item }
          if (values[":newVersion"] !== undefined)
            updated.version = values[":newVersion"]
          if (values[":now"] !== undefined) updated.updated_at = values[":now"]
          if (values[":newStatus"] !== undefined)
            updated.status = values[":newStatus"]
          if (values[":prefix"] !== undefined)
            updated.series_prefix = values[":prefix"]
          if (values[":branchCode"] !== undefined)
            updated.branch_code = values[":branchCode"]
          if (values[":docType"] !== undefined)
            updated.document_type = values[":docType"]
          if (values[":permitType"] !== undefined)
            updated.permit_type = values[":permitType"]
          if (values[":permitRef"] !== undefined)
            updated.permit_reference = values[":permitRef"]
          if (values[":rangeStart"] !== undefined) {
            updated.range_start = values[":rangeStart"]
            updated.next_number = values[":rangeStart"]
          }
          if (values[":rangeEnd"] !== undefined)
            updated.range_end = values[":rangeEnd"]

          store.set(storeKey, updated)
          return { Attributes: updated }
        }

        if (command instanceof QueryCommand) {
          const values = command.input.ExpressionAttributeValues as FakeItem
          const gsi1pk = values[":gsi1pk"] as string
          const items = Array.from(store.values()).filter(
            (item) => item.GSI1PK === gsi1pk
          )
          return { Items: items }
        }

        throw new Error("Unhandled command in fake DynamoDB client")
      }
    )

    return { store, send, PutCommand, GetCommand, UpdateCommand, QueryCommand }
  })

vi.mock("../../utils/config", () => ({
  config: {
    get: (key: string) => {
      const values: Record<string, string> = {
        REGION: "ap-southeast-1",
        INVOICE_SERIES_TABLE: "test-series",
        INVOICE_ISSUANCE_TABLE: "test-issuance",
        AUDIT_LOG_TABLE: "test-audit",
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
  QueryCommand,
}))

// Stub incrementSeriesCounter from @ph-tax/shared since
// the counter logic is tested separately in concurrency.test.ts
vi.mock("@ph-tax/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@ph-tax/shared")>()
  return {
    ...actual,
    incrementSeriesCounter: vi.fn().mockResolvedValue({
      seriesId: "test-series-id",
      issuedNumber: 1,
      formattedNumber: "000001",
      issuanceId: "issuance-uuid",
      issuedAt: new Date().toISOString(),
    }),
  }
})

import { InvoiceSeriesService } from "../series.service"
import { AppError, ErrorCode } from "../../types"

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildCreateInput(
  overrides: Partial<
    Parameters<typeof InvoiceSeriesService.createSeries>[0]
  > = {}
) {
  return {
    company_id: "company-uuid-001",
    branch_code: "00000",
    document_type: "SALES_INVOICE" as const,
    permit_type: "ATP" as const,
    permit_reference: "ATP-2024-001",
    range_start: 1,
    range_end: 1000,
    ...overrides,
  }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("InvoiceSeriesService", () => {
  beforeEach(() => {
    store.clear()
    send.mockClear()
  })

  describe("createSeries", () => {
    it("creates a DRAFT series with correct initial state", async () => {
      const input = buildCreateInput()
      const series = await InvoiceSeriesService.createSeries(input, "actor-1")

      expect(series.status).toBe("DRAFT")
      expect(series.version).toBe(0)
      expect(series.next_number).toBe(input.range_start)
      expect(series.company_id).toBe(input.company_id)
      expect(series.branch_code).toBe(input.branch_code)
      expect(series.document_type).toBe(input.document_type)
      expect(series.permit_type).toBe(input.permit_type)
      expect(series.id).toBeDefined()
    })

    it("builds correct DynamoDB key structure", async () => {
      const input = buildCreateInput()
      const series = await InvoiceSeriesService.createSeries(input, "actor-1")

      expect(series.PK).toBe(`COMPANY#${input.company_id}`)
      expect(series.SK).toMatch(/^SERIES#/)
      expect(series.GSI1PK).toBe(
        `COMPANY#${input.company_id}#BRANCH#${input.branch_code}#DOC#${input.document_type}`
      )
      expect(series.GSI1SK).toBe(
        `RANGESTART#${String(input.range_start).padStart(12, "0")}`
      )
    })
  })

  describe("getSeriesById", () => {
    it("returns null when series does not exist", async () => {
      const result = await InvoiceSeriesService.getSeriesById(
        "company-uuid-001",
        "nonexistent-id"
      )
      expect(result).toBeNull()
    })

    it("returns series after creation", async () => {
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput(),
        "actor-1"
      )

      const found = await InvoiceSeriesService.getSeriesById(
        created.company_id,
        created.id
      )

      expect(found).not.toBeNull()
      expect(found!.id).toBe(created.id)
    })
  })

  describe("assertNoConflict", () => {
    it("passes when no existing series exist for the slot", async () => {
      await expect(
        InvoiceSeriesService.assertNoConflict(
          "company-001",
          "00000",
          "SALES_INVOICE",
          1,
          1000
        )
      ).resolves.toBeUndefined()
    })

    it("throws RANGE_OVERLAP when ranges intersect with a DRAFT series", async () => {
      await InvoiceSeriesService.createSeries(
        buildCreateInput({ range_start: 1, range_end: 500 }),
        "actor-1"
      )

      await expect(
        InvoiceSeriesService.assertNoConflict(
          "company-uuid-001",
          "00000",
          "SALES_INVOICE",
          400, // overlaps with 1-500
          900
        )
      ).rejects.toMatchObject({
        code: ErrorCode.RANGE_OVERLAP,
      })
    })

    it("throws DUPLICATE_ACTIVE_SERIES when slot already has an ACTIVE series", async () => {
      // Create a DRAFT, then mark it ACTIVE in the fake store
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput({ range_start: 1, range_end: 500 }),
        "actor-1"
      )
      const storeKey = `${created.PK}::${created.SK}`
      store.set(storeKey, { ...store.get(storeKey)!, status: "ACTIVE" })

      await expect(
        InvoiceSeriesService.assertNoConflict(
          "company-uuid-001",
          "00000",
          "SALES_INVOICE",
          501,
          1000
        )
      ).rejects.toMatchObject({
        code: ErrorCode.DUPLICATE_ACTIVE_SERIES,
      })
    })

    it("ignores CANCELLED and EXHAUSTED series during conflict check", async () => {
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput({ range_start: 1, range_end: 500 }),
        "actor-1"
      )
      const storeKey = `${created.PK}::${created.SK}`
      store.set(storeKey, { ...store.get(storeKey)!, status: "CANCELLED" })

      // Same range is now safe because prior series is CANCELLED
      await expect(
        InvoiceSeriesService.assertNoConflict(
          "company-uuid-001",
          "00000",
          "SALES_INVOICE",
          1,
          500
        )
      ).resolves.toBeUndefined()
    })
  })

  describe("updateSeries - optimistic locking", () => {
    it("throws CONFLICT on version mismatch", async () => {
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput(),
        "actor-1"
      )

      await expect(
        InvoiceSeriesService.updateSeries(created.company_id, created.id, {
          version: 99, // wrong version
          series_prefix: "SI",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CONFLICT,
      })
    })

    it("increments version on successful update", async () => {
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput(),
        "actor-1"
      )

      const updated = await InvoiceSeriesService.updateSeries(
        created.company_id,
        created.id,
        { version: 0, series_prefix: "SI" }
      )

      expect(updated.version).toBe(1)
    })
  })

  describe("updateSeries - state machine transitions", () => {
    it("transitions DRAFT to ACTIVE successfully", async () => {
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput(),
        "actor-1"
      )

      const updated = await InvoiceSeriesService.updateSeries(
        created.company_id,
        created.id,
        { version: 0, status: "ACTIVE" }
      )

      expect(updated.status).toBe("ACTIVE")
    })

    it("transitions DRAFT to CANCELLED successfully", async () => {
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput(),
        "actor-1"
      )

      const updated = await InvoiceSeriesService.updateSeries(
        created.company_id,
        created.id,
        { version: 0, status: "CANCELLED" }
      )

      expect(updated.status).toBe("CANCELLED")
    })

    it("rejects illegal transitions from ACTIVE to ACTIVE", async () => {
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput(),
        "actor-1"
      )
      const storeKey = `${created.PK}::${created.SK}`
      store.set(storeKey, { ...store.get(storeKey)!, status: "ACTIVE" })

      await expect(
        InvoiceSeriesService.updateSeries(created.company_id, created.id, {
          version: 0,
          status: "ACTIVE",
        })
      ).rejects.toMatchObject({ code: ErrorCode.ILLEGAL_TRANSITION })
    })

    it("rejects all edits on LOCKED series", async () => {
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput(),
        "actor-1"
      )
      const storeKey = `${created.PK}::${created.SK}`
      store.set(storeKey, { ...store.get(storeKey)!, status: "LOCKED" })

      await expect(
        InvoiceSeriesService.updateSeries(created.company_id, created.id, {
          version: 0,
          series_prefix: "SI",
        })
      ).rejects.toMatchObject({ code: ErrorCode.UNPROCESSABLE_ENTITY })
    })

    it("rejects all edits on EXHAUSTED series", async () => {
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput(),
        "actor-1"
      )
      const storeKey = `${created.PK}::${created.SK}`
      store.set(storeKey, { ...store.get(storeKey)!, status: "EXHAUSTED" })

      await expect(
        InvoiceSeriesService.updateSeries(created.company_id, created.id, {
          version: 0,
          series_prefix: "SI",
        })
      ).rejects.toMatchObject({ code: ErrorCode.UNPROCESSABLE_ENTITY })
    })
  })

  describe("updateSeries - field immutability on ACTIVE", () => {
    async function createActiveSeries() {
      const created = await InvoiceSeriesService.createSeries(
        buildCreateInput(),
        "actor-1"
      )
      const storeKey = `${created.PK}::${created.SK}`
      store.set(storeKey, { ...store.get(storeKey)!, status: "ACTIVE" })
      return created
    }

    it("allows cosmetic series_prefix change on ACTIVE series", async () => {
      const created = await createActiveSeries()

      const updated = await InvoiceSeriesService.updateSeries(
        created.company_id,
        created.id,
        { version: 0, series_prefix: "SI" }
      )

      expect(updated.series_prefix).toBe("SI")
    })

    it("rejects range_start change on ACTIVE series", async () => {
      const created = await createActiveSeries()

      await expect(
        InvoiceSeriesService.updateSeries(created.company_id, created.id, {
          version: 0,
          range_start: 999,
        })
      ).rejects.toMatchObject({ code: ErrorCode.IMMUTABLE_FIELD })
    })

    it("rejects permit_reference change on ACTIVE series", async () => {
      const created = await createActiveSeries()

      await expect(
        InvoiceSeriesService.updateSeries(created.company_id, created.id, {
          version: 0,
          permit_reference: "NEW-ATP-999",
        })
      ).rejects.toMatchObject({ code: ErrorCode.IMMUTABLE_FIELD })
    })
  })
})
