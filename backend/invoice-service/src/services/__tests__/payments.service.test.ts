import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  PutCommandInput,
  GetCommandInput,
  UpdateCommandInput,
  QueryCommandInput,
  ScanCommandInput,
  TransactWriteCommandInput,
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
  TransactWriteCommand,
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
  class TransactWriteCommand {
    input: TransactWriteCommandInput
    constructor(input: TransactWriteCommandInput) {
      this.input = input
    }
  }

  const store = new Map<string, FakeItem>()

  function compositeKey(item: { PK: string; SK: string }): string {
    return `${item.PK}##${item.SK}`
  }

  async function throwConditionalFailed(): Promise<never> {
    const { ConditionalCheckFailedException } =
      await import("@aws-sdk/client-dynamodb")
    throw new ConditionalCheckFailedException({
      message: "Conditional check failed",
      $metadata: {},
    })
  }

  async function throwTransactionCanceled(): Promise<never> {
    const { TransactionCanceledException } =
      await import("@aws-sdk/client-dynamodb")
    throw new TransactionCanceledException({
      message: "Transaction canceled",
      $metadata: {},
    })
  }

  function applySetClause(
    updated: FakeItem,
    updateExpression: string,
    names: Record<string, string>,
    values: Record<string, unknown>
  ): void {
    const clauses = (updateExpression ?? "").replace(/^SET\s+/, "")
    for (const assignment of clauses.split(", ")) {
      const match = assignment.match(/(#\w+)\s*=\s*(:\w+)/)
      if (match) {
        const attrName = names[match[1]]
        const valueKey = match[2]
        if (attrName && valueKey in values) {
          updated[attrName] = values[valueKey]
        }
      }
    }
  }

  const send = vi.fn(
    async (
      command:
        | PutCommand
        | GetCommand
        | UpdateCommand
        | QueryCommand
        | ScanCommand
        | TransactWriteCommand
    ) => {
      if (command instanceof TransactWriteCommand) {
        const items = command.input.TransactItems || []
        const staged = new Map<string, FakeItem>()

        for (const op of items) {
          if (op.Put) {
            const item = op.Put.Item as FakeItem & { PK: string; SK: string }
            const key = compositeKey(item)
            if (store.has(key) || staged.has(key)) {
              await throwTransactionCanceled()
            }
            staged.set(key, { ...item })
          } else if (op.Update) {
            const key = compositeKey(
              op.Update.Key as FakeItem & {
                PK: string
                SK: string
              }
            )
            const existing = store.get(key) ?? staged.get(key)
            const values = op.Update.ExpressionAttributeValues as Record<
              string,
              unknown
            >
            const names = op.Update.ExpressionAttributeNames as Record<
              string,
              string
            >
            const condition = op.Update.ConditionExpression ?? ""

            if (!existing) {
              await throwTransactionCanceled()
            }

            if (condition.includes("#version = :expectedVersion")) {
              if (existing.version !== values[":expectedVersion"]) {
                await throwTransactionCanceled()
              }
            }
            if (condition.includes("attribute_not_exists")) {
              if (store.has(key) || staged.has(key)) {
                await throwTransactionCanceled()
              }
            }

            const updated: FakeItem = { ...existing }
            applySetClause(
              updated,
              op.Update.UpdateExpression || "",
              names,
              values
            )
            staged.set(key, updated)
          }
        }

        for (const [key, value] of staged) {
          store.set(key, value)
        }
        return {}
      }

      if (command instanceof PutCommand) {
        const item = command.input.Item as FakeItem & { PK: string; SK: string }
        store.set(compositeKey(item), { ...item })
        return {}
      }

      if (command instanceof GetCommand) {
        const key = compositeKey(
          command.input.Key as FakeItem & {
            PK: string
            SK: string
          }
        )
        return { Item: store.get(key) || null }
      }

      if (command instanceof UpdateCommand) {
        const key = compositeKey(
          command.input.Key as FakeItem & {
            PK: string
            SK: string
          }
        )
        const item = store.get(key)
        const values = command.input.ExpressionAttributeValues as Record<
          string,
          unknown
        >
        if (!item || item.version !== values[":expectedVersion"]) {
          await throwConditionalFailed()
        }
        const names = command.input.ExpressionAttributeNames as Record<
          string,
          string
        >
        const updated: FakeItem = { ...item }
        applySetClause(
          updated,
          command.input.UpdateExpression || "",
          names,
          values
        )
        store.set(key, updated)
        return { Attributes: { ...updated } }
      }

      if (command instanceof QueryCommand) {
        const items = Array.from(store.values())
        const values = command.input.ExpressionAttributeValues as Record<
          string,
          string
        >
        const pk = values?.[":pk"]
        if (pk) {
          const prefix = values[":skPrefix"]
          if (prefix !== undefined) {
            const matched = items
              .filter(
                (i) =>
                  i.PK === pk &&
                  typeof i.SK === "string" &&
                  (i.SK as string).startsWith(prefix)
              )
              .sort((a, b) => ((a.SK as string) < (b.SK as string) ? 1 : -1))
            return { Items: matched }
          }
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
        return {
          Items: Array.from(store.values()).filter(
            (i) => i.entityType === entityType
          ),
        }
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
    TransactWriteCommand,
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
  TransactWriteCommand,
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
  lineItems: [
    { description: "Consulting Services", quantity: 1, unitPrice: 100000.0 },
  ],
  vatRate: 0.12,
  invoiceDate: "2026-08-01",
  dueDate: "2026-09-01",
  notes: "Test invoice",
}

describe("InvoiceService payments", () => {
  beforeEach(() => {
    store.clear()
    send.mockClear()
  })

  async function createInvoice(
    overrides: Partial<typeof validCreateRequest> = {}
  ): Promise<{ invoiceId: string; version: number; grandTotal: number }> {
    const invoice = await InvoiceService.create(
      { ...validCreateRequest, ...overrides },
      testUser
    )
    return {
      invoiceId: invoice.invoiceId,
      version: invoice.version,
      grandTotal: invoice.grandTotal,
    }
  }

  function paymentPayload(overrides: Record<string, unknown> = {}) {
    return {
      paymentDate: "2026-08-05",
      amount: 40000,
      paymentMethod: "BANK_TRANSFER",
      referenceNumber: "PAY-001",
      ...overrides,
    }
  }

  describe("recordPayment - partial/full/multiple", () => {
    it("records a partial payment, reduces the outstanding balance, and marks the invoice PARTIALLY_PAID", async () => {
      const { invoiceId, grandTotal } = await createInvoice()

      const result = await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload(),
        testUser
      )

      expect(result).not.toBeNull()
      expect(result?.payment.amount).toBe(40000)
      expect(result?.payment.appliedAmount).toBe(40000)
      expect(result?.payment.ewtAmount).toBe(0)
      expect(result?.payment.paymentMethod).toBe("BANK_TRANSFER")
      expect(result?.invoice.appliedAmount).toBe(40000)
      expect(result?.invoice.outstandingAmount).toBe(grandTotal - 40000)
      expect(result?.invoice.paymentStatus).toBe("PARTIALLY_PAID")
      expect(result?.invoice.version).toBe(2)

      const persisted = await InvoiceService.getById(invoiceId)
      expect(persisted?.appliedAmount).toBe(40000)
      expect(persisted?.outstandingAmount).toBe(grandTotal - 40000)
      expect(persisted?.paymentStatus).toBe("PARTIALLY_PAID")
    })

    it("records a full payment that settles the invoice", async () => {
      const { invoiceId, grandTotal } = await createInvoice()

      const result = await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload({ amount: grandTotal }),
        testUser
      )

      expect(result?.invoice.outstandingAmount).toBe(0)
      expect(result?.invoice.paymentStatus).toBe("PAID")
      expect(result?.invoice.appliedAmount).toBe(grandTotal)
    })

    it("accumulates multiple partial payments and reaches PAID on the final one", async () => {
      const { invoiceId, grandTotal } = await createInvoice()

      const p1 = await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload({ amount: 40000, referenceNumber: "PAY-1" }),
        testUser
      )
      expect(p1?.invoice.paymentStatus).toBe("PARTIALLY_PAID")
      expect(p1?.invoice.outstandingAmount).toBe(grandTotal - 40000)

      const p2 = await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload({ amount: 30000, referenceNumber: "PAY-2" }),
        testUser
      )
      expect(p2?.invoice.outstandingAmount).toBe(grandTotal - 70000)
      expect(p2?.invoice.paymentStatus).toBe("PARTIALLY_PAID")

      const p3 = await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload({
          amount: grandTotal - 70000,
          referenceNumber: "PAY-3",
        }),
        testUser
      )
      expect(p3?.invoice.outstandingAmount).toBe(0)
      expect(p3?.invoice.paymentStatus).toBe("PAID")

      const payments = await InvoiceService.listPayments(invoiceId)
      expect(payments).toHaveLength(3)
      expect(payments.map((p) => p.referenceNumber).sort()).toEqual([
        "PAY-1",
        "PAY-2",
        "PAY-3",
      ])
    })

    it("rejects a payment that exceeds the outstanding balance", async () => {
      const { invoiceId, grandTotal } = await createInvoice()

      await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload({ amount: 40000 }),
        testUser
      )

      await expect(
        InvoiceService.recordPayment(
          invoiceId,
          paymentPayload({ amount: grandTotal - 30000 }),
          testUser
        )
      ).rejects.toMatchObject({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
      })
    })

    it("rejects a payment against a non-existent invoice", async () => {
      await expect(
        InvoiceService.recordPayment(
          "missing-invoice",
          paymentPayload(),
          testUser
        )
      ).rejects.toMatchObject({ statusCode: 404, code: "NOT_FOUND" })
    })

    it("returns null when a concurrent write changes the invoice version", async () => {
      const { invoiceId } = await createInvoice()

      // Apply one payment so the stored invoice version advances to 2.
      await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload({ amount: 5000, referenceNumber: "PAY-1" }),
        testUser
      )

      // Simulate a stale read: the service reads version 1, but a concurrent
      // writer has already bumped the stored version to 2 by commit time.
      const current = await InvoiceService.getById(invoiceId)
      expect(current).not.toBeNull()
      const staleRead = {
        ...(current as NonNullable<typeof current>),
        version: 1,
      }
      const spy = vi
        .spyOn(InvoiceService, "getById")
        .mockResolvedValueOnce(staleRead)

      const stale = await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload({ amount: 5000, referenceNumber: "PAY-2" }),
        testUser
      )
      expect(stale).toBeNull()
      spy.mockRestore()
    })
  })

  describe("recordPayment - EWT and BIR 2307", () => {
    it("applies EWT toward the balance: cash + EWT settles the invoice", async () => {
      const { invoiceId, grandTotal } = await createInvoice()

      const result = await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload({
          amount: grandTotal - 2000,
          ewtAmount: 2000,
          ewtRate: 0.02,
        }),
        testUser
      )

      expect(result?.payment.amount).toBe(grandTotal - 2000)
      expect(result?.payment.ewtAmount).toBe(2000)
      expect(result?.payment.appliedAmount).toBe(grandTotal)
      expect(result?.payment.ewtRate).toBe(0.02)
      // No 2307 details supplied - defaults to EXPECTED.
      expect(result?.payment.bir2307).toEqual({ status: "EXPECTED" })
      expect(result?.invoice.outstandingAmount).toBe(0)
      expect(result?.invoice.paymentStatus).toBe("PAID")
    })

    it("records a RECEIVED 2307 with its reference number", async () => {
      const { invoiceId } = await createInvoice()

      const result = await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload({
          amount: 90000,
          ewtAmount: 2000,
          bir2307Status: "RECEIVED",
          bir2307ReferenceNumber: "2307-2026-0001",
          bir2307TaxPeriod: "2026-07",
          bir2307IssuedAt: "2026-08-04",
        }),
        testUser
      )

      expect(result?.payment.bir2307).toEqual({
        status: "RECEIVED",
        referenceNumber: "2307-2026-0001",
        taxPeriod: "2026-07",
        issuedAt: "2026-08-04",
      })
    })

    it("records an EXPECTED 2307 when the customer has not yet provided it", async () => {
      const { invoiceId } = await createInvoice()

      const result = await InvoiceService.recordPayment(
        invoiceId,
        paymentPayload({
          amount: 90000,
          ewtAmount: 2000,
          bir2307Status: "EXPECTED",
        }),
        testUser
      )

      expect(result?.payment.bir2307).toEqual({ status: "EXPECTED" })
    })

    it("rejects 2307 information when no EWT was withheld", async () => {
      const { invoiceId } = await createInvoice()

      await expect(
        InvoiceService.recordPayment(
          invoiceId,
          paymentPayload({ bir2307Status: "EXPECTED" }),
          testUser
        )
      ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
    })

    it("rejects a RECEIVED 2307 without a reference number", async () => {
      const { invoiceId } = await createInvoice()

      await expect(
        InvoiceService.recordPayment(
          invoiceId,
          paymentPayload({
            amount: 90000,
            ewtAmount: 2000,
            bir2307Status: "RECEIVED",
          }),
          testUser
        )
      ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
    })

    it("rejects a reference number on an EXPECTED 2307", async () => {
      const { invoiceId } = await createInvoice()

      await expect(
        InvoiceService.recordPayment(
          invoiceId,
          paymentPayload({
            amount: 90000,
            ewtAmount: 2000,
            bir2307Status: "EXPECTED",
            bir2307ReferenceNumber: "2307-2026-0001",
          }),
          testUser
        )
      ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
    })

    it("rejects an EWT amount that exceeds the cash received", async () => {
      const { invoiceId } = await createInvoice()

      await expect(
        InvoiceService.recordPayment(
          invoiceId,
          paymentPayload({ amount: 1000, ewtAmount: 2000 }),
          testUser
        )
      ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
    })
  })

  describe("listPayments", () => {
    it("returns an empty list for an invoice with no collections", async () => {
      const { invoiceId } = await createInvoice()
      const payments = await InvoiceService.listPayments(invoiceId)
      expect(payments).toEqual([])
    })

    it("only returns payments for the requested invoice", async () => {
      const a = await createInvoice({ customerName: "Alpha Corp" })
      const b = await createInvoice({ customerName: "Beta Corp" })

      await InvoiceService.recordPayment(
        a.invoiceId,
        paymentPayload({ referenceNumber: "PAY-A" }),
        testUser
      )
      await InvoiceService.recordPayment(
        a.invoiceId,
        paymentPayload({ amount: 5000, referenceNumber: "PAY-A2" }),
        testUser
      )
      await InvoiceService.recordPayment(
        b.invoiceId,
        paymentPayload({ referenceNumber: "PAY-B" }),
        testUser
      )

      const paymentsA = await InvoiceService.listPayments(a.invoiceId)
      expect(paymentsA).toHaveLength(2)
      expect(paymentsA.map((p) => p.invoiceId)).toEqual([
        a.invoiceId,
        a.invoiceId,
      ])

      const paymentsB = await InvoiceService.listPayments(b.invoiceId)
      expect(paymentsB).toHaveLength(1)
      expect(paymentsB[0].referenceNumber).toBe("PAY-B")
    })
  })
})
