import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  PutCommandInput,
  GetCommandInput,
  UpdateCommandInput,
  QueryCommandInput,
  ScanCommandInput,
} from "@aws-sdk/lib-dynamodb"

type FakeItem = Record<string, unknown>

const {
  store,
  send,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
  ScanCommand,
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
  class QueryCommand {
    input: QueryCommandInput
    constructor(input: QueryCommandInput) {
      this.input = input
    }
  }
  class ScanCommand {
    input: ScanCommandInput
    constructor(input: ScanCommandInput) {
      this.input = input
    }
  }

  const store = new Map<string, FakeItem>()

  const send = vi.fn(
    async (
      command:
        PutCommand | GetCommand | UpdateCommand | QueryCommand | ScanCommand
    ) => {
      if (command instanceof PutCommand) {
        const item = command.input.Item as FakeItem
        store.set(item.PK as string, { ...item })
        return {}
      }

      if (command instanceof GetCommand) {
        const key = (command.input.Key as FakeItem).PK as string
        return { Item: store.get(key) || null }
      }

      if (command instanceof UpdateCommand) {
        const key = (command.input.Key as FakeItem).PK as string
        const item = store.get(key)
        const values = command.input.ExpressionAttributeValues as FakeItem
        const expectedVersion = values[":expectedVersion"]

        if (!item || item.version !== expectedVersion) {
          const { ConditionalCheckFailedException } =
            await import("@aws-sdk/client-dynamodb")
          throw new ConditionalCheckFailedException({
            message: "Conditional check failed",
            $metadata: {},
          })
        }

        const names = command.input.ExpressionAttributeNames as Record<
          string,
          string
        >
        const setClause = (command.input.UpdateExpression ?? "").replace(
          /^SET\s+/,
          ""
        )
        const updated: FakeItem = { ...item }

        for (const assignment of setClause.split(", ")) {
          const match = assignment.match(/(#\w+)\s*=\s*(:\w+)/)
          if (match) {
            const attrName = names[match[1]]
            const valueKey = match[2]
            if (attrName && valueKey in values) {
              updated[attrName] = values[valueKey]
            }
          }
        }

        store.set(key, updated)
        return { Attributes: { ...updated } }
      }

      if (command instanceof QueryCommand) {
        const items = Array.from(store.values())
        const values = command.input.ExpressionAttributeValues as Record<
          string,
          string
        >
        const gsi1pk = values?.[":gsi1pk"]
        if (gsi1pk) {
          const filtered = items.filter((i) => i.GSI1PK === gsi1pk)
          return { Items: filtered }
        }

        const pk = values?.[":pk"]
        if (pk) {
          const sk = values?.[":sk"]
          if (sk !== undefined) {
            const matched = items
              .filter((i) => i.PK === pk && (i.SK as string) <= sk)
              .sort((a, b) => ((a.SK as string) < (b.SK as string) ? 1 : -1))
            return { Items: matched.slice(0, 1) }
          }
          return { Items: items.filter((i) => i.PK === pk) }
        }

        return { Items: items }
      }

      if (command instanceof ScanCommand) {
        const values = command.input.ExpressionAttributeValues as
          Record<string, string> | undefined
        const entityType = values?.[":entityType"] ?? "INVOICE"
        const items = Array.from(store.values()).filter(
          (i) => i.entityType === entityType
        )

        return { Items: items }
      }

      throw new Error("Unhandled command in fake DynamoDB client")
    }
  )

  return {
    store,
    send,
    PutCommand,
    GetCommand,
    UpdateCommand,
    QueryCommand,
    ScanCommand,
  }
})

vi.mock("../../utils/config", () => ({
  config: {
    get: (key: string) => {
      const values: Record<string, string> = {
        REGION: "ap-southeast-1",
        APP_TABLE: "test-app-table",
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
  ScanCommand,
}))

vi.mock("@ph-tax/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@ph-tax/shared")>()
  return {
    ...actual,
    assertPeriodOpen: vi.fn().mockResolvedValue(undefined),
    assertPeriodsOpen: vi.fn().mockResolvedValue(undefined),
  }
})

import { InvoiceService } from "../invoice.service"
import { ArAgingService } from "../ar-aging.service"

const testUser = {
  userId: "user-1",
  email: "encoder@example.com",
  groups: ["Encoder"],
  role: "Encoder" as const,
}

const validCreateRequest = {
  customerName: "Acme Corp",
  customerAddress: "123 Main St, Makati City",
  customerTin: "123456789",
  lineItems: [{ description: "Widget A", quantity: 1, unitPrice: 1000.0 }],
  vatRate: 0.12,
  invoiceDate: "2024-07-01",
  dueDate: "2024-07-01",
  notes: "Test invoice",
}

function seedVatRate(overrides: Partial<FakeItem> = {}): void {
  store.set("TAXRATE#VAT", {
    PK: "TAXRATE#VAT",
    SK: "RATE#2020-01-01",
    entityType: "TAX_RATE",
    rateKey: "VAT",
    effectiveFrom: "2020-01-01",
    effectiveTo: null,
    rate: 0.12,
    createdBy: "system",
    createdAt: "2020-01-01T00:00:00.000Z",
    ...overrides,
  })
}

function seedSellerProfile(overrides: Partial<FakeItem> = {}): void {
  store.set("PROFILE#seller-1", {
    PK: "PROFILE#seller-1",
    SK: "PROFILE#METADATA",
    entityType: "PROFILE",
    profileId: "seller-1",
    registeredName: "Acme Trading Inc.",
    tin: "123456789",
    rdoCode: "123",
    registeredAddress: "123 Rizal St, Makati City",
    lineOfBusiness: "Retail",
    taxType: "VAT",
    taxpayerClassification: "Small",
    version: 1,
    createdBy: "user-1",
    createdAt: "2020-01-01T00:00:00.000Z",
    ...overrides,
  })
}

/** Calendar-accurate day offset, used to build test fixtures with an exact daysPastDue. */
function dateOffset(base: string, deltaDays: number): string {
  const [y, m, d] = base.split("-").map(Number)
  const ms = Date.UTC(y, m - 1, d) + deltaDays * 86_400_000
  return new Date(ms).toISOString().slice(0, 10)
}

async function createIssuedInvoice(
  dueDate: string,
  grandTotalOverride?: { quantity: number; unitPrice: number }
) {
  const created = await InvoiceService.create(
    {
      ...validCreateRequest,
      invoiceDate: dueDate,
      dueDate,
      lineItems: grandTotalOverride
        ? [{ description: "Widget A", ...grandTotalOverride }]
        : validCreateRequest.lineItems,
    },
    testUser
  )
  const issued = await InvoiceService.issue(
    created.invoiceId,
    created.version,
    testUser
  )
  if (!issued) throw new Error("Failed to issue invoice in test setup")
  return issued
}

describe("ArAgingService", () => {
  const asOf = "2024-09-30"

  beforeEach(() => {
    store.clear()
    seedVatRate()
    seedSellerProfile()
    send.mockClear()
  })

  describe("bucket boundaries", () => {
    it.each([
      { daysPastDue: 0, bucket: "current", description: "due today" },
      { daysPastDue: -5, bucket: "current", description: "not yet due" },
      { daysPastDue: 1, bucket: "days1To30" },
      { daysPastDue: 30, bucket: "days1To30" },
      { daysPastDue: 31, bucket: "days31To60" },
      { daysPastDue: 60, bucket: "days31To60" },
      { daysPastDue: 61, bucket: "days61To90" },
      { daysPastDue: 90, bucket: "days61To90" },
      { daysPastDue: 91, bucket: "over90" },
    ] as const)(
      "daysPastDue = $daysPastDue -> $bucket",
      async ({ daysPastDue, bucket }) => {
        const dueDate = dateOffset(asOf, -daysPastDue)
        const invoice = await createIssuedInvoice(dueDate)

        const report = await ArAgingService.generateReport({ asOf })
        const line = report.invoices.find(
          (i) => i.invoiceId === invoice.invoiceId
        )

        expect(line).toBeDefined()
        expect(line?.daysPastDue).toBe(daysPastDue)
        expect(line?.bucket).toBe(bucket)
      }
    )
  })

  it("only includes ISSUED invoices, excluding DRAFT and VOID", async () => {
    const draft = await InvoiceService.create(
      { ...validCreateRequest, dueDate: dateOffset(asOf, -10) },
      testUser
    )

    const issued = await createIssuedInvoice(dateOffset(asOf, -10))

    const toVoid = await createIssuedInvoice(dateOffset(asOf, -10))
    const voided = await InvoiceService.void(
      toVoid.invoiceId,
      "Cancelled",
      toVoid.version,
      testUser
    )
    if (!voided) throw new Error("Failed to void invoice in test setup")

    const report = await ArAgingService.generateReport({ asOf })

    const invoiceIds = report.invoices.map((i) => i.invoiceId)
    expect(invoiceIds).toContain(issued.invoiceId)
    expect(invoiceIds).not.toContain(draft.invoiceId)
    expect(invoiceIds).not.toContain(voided.invoiceId)
    expect(report.totalInvoiceCount).toBe(1)
  })

  it("always emits all 5 buckets, even when a bucket has no invoices", async () => {
    await createIssuedInvoice(dateOffset(asOf, 0))

    const report = await ArAgingService.generateReport({ asOf })

    expect(report.buckets.map((b) => b.key)).toEqual([
      "current",
      "days1To30",
      "days31To60",
      "days61To90",
      "over90",
    ])
    const emptyBuckets = report.buckets.filter((b) => b.key !== "current")
    for (const bucket of emptyBuckets) {
      expect(bucket.count).toBe(0)
      expect(bucket.totalOutstanding).toBe(0)
    }
  })

  it("changes bucket placement for the same invoice when asOf changes", async () => {
    const dueDate = "2024-01-01"
    const invoice = await createIssuedInvoice(dueDate)

    const asOfDueDate = await ArAgingService.generateReport({
      asOf: dueDate,
    })
    const lineAtDueDate = asOfDueDate.invoices.find(
      (i) => i.invoiceId === invoice.invoiceId
    )
    expect(lineAtDueDate?.bucket).toBe("current")

    const asOf45DaysLater = await ArAgingService.generateReport({
      asOf: "2024-02-15", // 31 (Jan) + 15 = 45 days after 2024-01-01
    })
    const lineLater = asOf45DaysLater.invoices.find(
      (i) => i.invoiceId === invoice.invoiceId
    )
    expect(lineLater?.daysPastDue).toBe(45)
    expect(lineLater?.bucket).toBe("days31To60")
  })

  it("rejects a malformed asOf with 400 INVALID_INPUT", async () => {
    await expect(
      ArAgingService.generateReport({ asOf: "not-a-date" })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_INPUT",
    })

    await expect(
      ArAgingService.generateReport({ asOf: "2024/09/30" })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_INPUT",
    })
  })

  it("defaults asOfDate to today (Asia/Manila) when asOf is omitted", async () => {
    const report = await ArAgingService.generateReport({})
    expect(report.asOfDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it("computes totalOutstanding as the sum of grandTotal, matching the sum of bucket totals", async () => {
    await createIssuedInvoice(dateOffset(asOf, 0), {
      quantity: 1,
      unitPrice: 1000,
    }) // current, grandTotal 1120
    await createIssuedInvoice(dateOffset(asOf, -15), {
      quantity: 1,
      unitPrice: 2000,
    }) // days1To30, grandTotal 2240
    await createIssuedInvoice(dateOffset(asOf, -75), {
      quantity: 1,
      unitPrice: 500,
    }) // days61To90, grandTotal 560

    const report = await ArAgingService.generateReport({ asOf })

    const expectedTotal = report.invoices.reduce(
      (sum, l) => sum + l.outstandingBalance,
      0
    )
    expect(report.totalOutstanding).toBeCloseTo(expectedTotal, 2)

    const bucketSum = report.buckets.reduce(
      (sum, b) => sum + b.totalOutstanding,
      0
    )
    expect(report.totalOutstanding).toBeCloseTo(bucketSum, 2)
    expect(report.totalOutstanding).toBeCloseTo(1120 + 2240 + 560, 2)
  })

  it("sorts invoices by daysPastDue descending (most overdue first)", async () => {
    const soonest = await createIssuedInvoice(dateOffset(asOf, -1))
    const mostOverdue = await createIssuedInvoice(dateOffset(asOf, -91))
    const middle = await createIssuedInvoice(dateOffset(asOf, -45))

    const report = await ArAgingService.generateReport({ asOf })

    expect(report.invoices.map((i) => i.invoiceId)).toEqual([
      mostOverdue.invoiceId,
      middle.invoiceId,
      soonest.invoiceId,
    ])
  })
})
