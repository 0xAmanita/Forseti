/**
 * Invoice Series HTTP API Integration Tests
 * Tests full HTTP endpoints via Hono app.request()
 */

import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  PutCommandInput,
  GetCommandInput,
  UpdateCommandInput,
  QueryCommandInput,
} from "@aws-sdk/lib-dynamodb"
import type { Context, Next } from "hono"
import type { HonoVariables } from "../../types"

type FakeItem = Record<string, unknown>

// ─── Hoisted Fake DynamoDB & Auth ─────────────────────────────────────────────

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
          const storeKey = `${pk}::${sk}`
          if (
            command.input.ConditionExpression === "attribute_not_exists(PK)" &&
            store.has(storeKey)
          ) {
            const { ConditionalCheckFailedException } =
              await import("@aws-sdk/client-dynamodb")
            throw new ConditionalCheckFailedException({
              message: "Conditional check failed",
              $metadata: {},
            })
          }
          store.set(storeKey, { ...item })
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

          const updated: FakeItem = { ...item }
          if (values[":newVersion"] !== undefined)
            updated.version = values[":newVersion"]
          if (values[":now"] !== undefined) updated.updated_at = values[":now"]
          if (values[":newStatus"] !== undefined)
            updated.status = values[":newStatus"]
          if (values[":prefix"] !== undefined)
            updated.series_prefix = values[":prefix"]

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

        return {}
      }
    )

    return { store, send, PutCommand, GetCommand, UpdateCommand, QueryCommand }
  })

// Mock AWS Config
vi.mock("../../utils/config", () => ({
  config: {
    get: (key: string) => {
      const values: Record<string, string> = {
        USER_POOL_ID: "us-east-1_test",
        CLIENT_ID: "test-client-id",
        INVOICE_SERIES_TABLE: "test-series",
        INVOICE_ISSUANCE_TABLE: "test-issuance",
        AUDIT_LOG_TABLE: "test-audit",
        REGION: "ap-southeast-1",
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

// Mock auth middleware to bypass JWT network calls during integration testing
vi.mock("../../middleware/auth.middleware", async () => {
  return {
    requireAuth: async (
      c: Context<{ Variables: HonoVariables }>,
      next: Next
    ) => {
      c.set("user", {
        userId: "user-admin-001",
        email: "admin@company.com",
        groups: ["Admin"],
        role: "Admin",
      })
      c.set("userId", "user-admin-001")
      c.set("email", "admin@company.com")
      c.set("role", "Admin")
      c.set("groups", ["Admin"])
      return await next()
    },
    requireRole: (...allowedRoles: string[]) => {
      return async (c: Context<{ Variables: HonoVariables }>, next: Next) => {
        const role = c.get("role") || "Admin"
        if (!allowedRoles.includes(role)) {
          return c.json({ success: false, error: "Forbidden" }, 403)
        }
        return await next()
      }
    },
  }
})

// Mock shared atomic counter logic for HTTP endpoint test
vi.mock("@ph-tax/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@ph-tax/shared")>()
  return {
    ...actual,
    incrementSeriesCounter: vi.fn().mockResolvedValue({
      seriesId: "series-uuid-123",
      issuedNumber: 1,
      formattedNumber: "000001",
      issuanceId: "issuance-uuid-456",
      issuedAt: new Date().toISOString(),
    }),
  }
})

import app from "../../app"

describe("Invoice Series API Endpoints", () => {
  beforeEach(() => {
    store.clear()
    send.mockClear()
  })

  it("GET /health returns 200 with service health info", async () => {
    const res = await app.request("/health")
    expect(res.status).toBe(200)

    const json = await res.json()
    expect(json.status).toBe("healthy")
    expect(json.service).toBe("ph-tax-invoice-series-service")
  })

  it("returns 404 for unknown endpoints", async () => {
    const res = await app.request("/unknown-route")
    expect(res.status).toBe(404)

    const json = await res.json()
    expect(json.success).toBe(false)
    expect(json.code).toBe("NOT_FOUND")
  })

  it("POST /invoice-series creates a DRAFT series", async () => {
    const res = await app.request("/invoice-series", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer mock-token",
      },
      body: JSON.stringify({
        company_id: "company-001",
        branch_code: "00000",
        document_type: "SALES_INVOICE",
        permit_type: "ATP",
        permit_reference: "ATP-2024-999",
        range_start: 1,
        range_end: 1000,
        series_prefix: "SI",
      }),
    })

    expect(res.status).toBe(201)
    const json = await res.json()

    expect(json.success).toBe(true)
    expect(json.data.status).toBe("DRAFT")
    expect(json.data.next_number).toBe(1)
    expect(json.data.branch_code).toBe("00000")
    expect(json.data.document_type).toBe("SALES_INVOICE")
  })

  it("GET /invoice-series/:id returns series with remaining/issued counts", async () => {
    // 1. Create series first
    const createRes = await app.request("/invoice-series", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer mock-token",
      },
      body: JSON.stringify({
        company_id: "company-001",
        branch_code: "00001",
        document_type: "SERVICE_INVOICE",
        permit_type: "CAS",
        permit_reference: "CAS-2024-001",
        range_start: 101,
        range_end: 500,
      }),
    })

    const createJson = await createRes.json()
    const seriesId = createJson.data.id

    // 2. Fetch created series
    const getRes = await app.request(
      `/invoice-series/${seriesId}?company_id=company-001`,
      {
        headers: { Authorization: "Bearer mock-token" },
      }
    )

    expect(getRes.status).toBe(200)
    const getJson = await getRes.json()

    expect(getJson.success).toBe(true)
    expect(getJson.data.id).toBe(seriesId)
    expect(getJson.data.issued_count).toBe(0)
    expect(getJson.data.remaining_count).toBe(400) // 500 - 101 + 1
  })

  it("PATCH /invoice-series/:id transitions DRAFT to ACTIVE", async () => {
    // 1. Create series
    const createRes = await app.request("/invoice-series", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer mock-token",
      },
      body: JSON.stringify({
        company_id: "company-001",
        branch_code: "00002",
        document_type: "CHARGE_INVOICE",
        permit_type: "PTU",
        permit_reference: "PTU-2024-888",
        range_start: 1,
        range_end: 200,
      }),
    })

    const createJson = await createRes.json()
    const seriesId = createJson.data.id

    // 2. Activate series
    const patchRes = await app.request(
      `/invoice-series/${seriesId}?company_id=company-001`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer mock-token",
        },
        body: JSON.stringify({
          version: 0,
          status: "ACTIVE",
        }),
      }
    )

    expect(patchRes.status).toBe(200)
    const patchJson = await patchRes.json()

    expect(patchJson.success).toBe(true)
    expect(patchJson.data.status).toBe("ACTIVE")
    expect(patchJson.data.version).toBe(1)
  })

  it("POST /invoice-series/:id/issue calls atomic counter issuance", async () => {
    const res = await app.request(`/invoice-series/series-uuid-123/issue`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer mock-token",
      },
      body: JSON.stringify({
        company_id: "company-001",
        invoice_id: "inv-uuid-999",
      }),
    })

    expect(res.status).toBe(201)
    const json = await res.json()

    expect(json.success).toBe(true)
    expect(json.data.issuedNumber).toBe(1)
    expect(json.data.formattedNumber).toBe("000001")
  })
})
