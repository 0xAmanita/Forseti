import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  PutCommandInput,
  GetCommandInput,
  UpdateCommandInput,
  QueryCommandInput,
  ScanCommandInput,
} from "@aws-sdk/lib-dynamodb"

type FakeItem = Record<string, unknown>

const { store, send, PutCommand, GetCommand, UpdateCommand, QueryCommand, ScanCommand } =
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
    class ScanCommand {
      input: ScanCommandInput
      constructor(input: ScanCommandInput) {
        this.input = input
      }
    }

    const store = new Map<string, FakeItem>()

    const send = vi.fn(
      async (
        command: PutCommand | GetCommand | UpdateCommand | QueryCommand | ScanCommand
      ) => {
        if (command instanceof PutCommand) {
          const item = command.input.Item as FakeItem
          store.set(item.invoiceId as string, { ...item })
          return {}
        }

        if (command instanceof GetCommand) {
          const key = (command.input.Key as FakeItem).invoiceId as string
          return { Item: store.get(key) || null }
        }

        if (command instanceof UpdateCommand) {
          const key = (command.input.Key as FakeItem).invoiceId as string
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

          const names = command.input.ExpressionAttributeNames as Record<string, string>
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
          const status = (
            command.input.ExpressionAttributeValues as Record<string, string>
          )?.[":status"]
          const filtered = status
            ? items.filter((i) => i.status === status)
            : items
          return { Items: filtered }
        }

        if (command instanceof ScanCommand) {
          let items = Array.from(store.values())
          const values = command.input.ExpressionAttributeValues as Record<string, string> | undefined

          if (values) {
            if (values[":customerName"]) {
              const search = values[":customerName"].toLowerCase()
              items = items.filter(
                (i) =>
                  typeof i.customerName === "string" &&
                  i.customerName.toLowerCase().includes(search)
              )
            }
            if (values[":invoiceNumber"]) {
              items = items.filter((i) => i.invoiceNumber === values[":invoiceNumber"])
            }
          }

          return { Items: items }
        }

        throw new Error("Unhandled command in fake DynamoDB client")
      }
    )

    return { store, send, PutCommand, GetCommand, UpdateCommand, QueryCommand, ScanCommand }
  }
)

vi.mock("../../utils/config", () => ({
  config: {
    get: (key: string) => {
      const values: Record<string, string> = {
        REGION: "ap-southeast-1",
        INVOICES_TABLE: "test-invoices",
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
    { description: "Widget A", quantity: 2, unitPrice: 150.0 },
    { description: "Widget B", quantity: 1, unitPrice: 300.0 },
  ],
  vatRate: 0.12,
  invoiceDate: "2024-07-01",
  dueDate: "2024-07-15",
  notes: "Test invoice",
}

describe("InvoiceService", () => {
  beforeEach(() => {
    store.clear()
    send.mockClear()
  })

  describe("create", () => {
    it("creates a draft invoice with auto-calculated totals", async () => {
      const invoice = await InvoiceService.create(validCreateRequest, testUser)

      expect(invoice.invoiceId).toBeDefined()
      expect(invoice.invoiceNumber).toMatch(/^INV-\d{6}-[A-Z0-9]{4}$/)
      expect(invoice.status).toBe("DRAFT")
      expect(invoice.version).toBe(1)
      expect(invoice.createdBy).toBe("user-1")
      expect(invoice.createdAt).toBeDefined()

      expect(invoice.subtotal).toBe(600.0) // 2*150 + 1*300
      expect(invoice.vatRate).toBe(0.12)
      expect(invoice.vatAmount).toBe(72.0) // 600 * 0.12
      expect(invoice.grandTotal).toBe(672.0) // 600 + 72

      expect(invoice.lineItems).toHaveLength(2)
      expect(invoice.lineItems[0].amount).toBe(300.0)
      expect(invoice.lineItems[1].amount).toBe(300.0)
    })

    it("stores zero VAT correctly", async () => {
      const invoice = await InvoiceService.create(
        { ...validCreateRequest, vatRate: 0 },
        testUser
      )

      expect(invoice.vatAmount).toBe(0)
      expect(invoice.grandTotal).toBe(invoice.subtotal)
    })
  })

  describe("getById", () => {
    it("retrieves an invoice by ID", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const fetched = await InvoiceService.getById(created.invoiceId)

      expect(fetched).not.toBeNull()
      expect(fetched?.invoiceId).toBe(created.invoiceId)
      expect(fetched?.customerName).toBe("Acme Corp")
    })

    it("returns null when invoice is not found", async () => {
      const result = await InvoiceService.getById("nonexistent-id")
      expect(result).toBeNull()
    })
  })

  describe("update", () => {
    it("updates invoice fields and recalculates totals when line items change", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const updated = await InvoiceService.update(
        created.invoiceId,
        {
          lineItems: [
            { description: "Widget A", quantity: 3, unitPrice: 100.0 },
          ],
        },
        created.version,
        testUser
      )

      expect(updated).not.toBeNull()
      expect(updated?.version).toBe(2)
      expect(updated?.updatedBy).toBe("user-1")
      expect(updated?.subtotal).toBe(300.0)
      expect(updated?.vatAmount).toBe(36.0)
      expect(updated?.grandTotal).toBe(336.0)
    })

    it("rejects update when version does not match", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const result = await InvoiceService.update(
        created.invoiceId,
        { customerName: "Should Fail" },
        99,
        testUser
      )

      expect(result).toBeNull()
    })

    it("returns null when there are no fields to update", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const result = await InvoiceService.update(
        created.invoiceId,
        {},
        created.version,
        testUser
      )

      expect(result).toBeNull()
    })

    it("does not recalculate totals when line items are unchanged", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const updated = await InvoiceService.update(
        created.invoiceId,
        { customerName: "Acme Corp Renamed" },
        created.version,
        testUser
      )

      expect(updated?.customerName).toBe("Acme Corp Renamed")
      expect(updated?.subtotal).toBe(600.0)
      expect(updated?.grandTotal).toBe(672.0)
    })
  })

  describe("list", () => {
    it("returns all invoices when no filter is provided", async () => {
      await InvoiceService.create(validCreateRequest, testUser)
      await InvoiceService.create(
        { ...validCreateRequest, customerName: "Beta Corp" },
        testUser
      )

      const result = await InvoiceService.list({})
      expect(result).toHaveLength(2)
    })

    it("filters by status using StatusIndex", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const drafts = await InvoiceService.list({ status: "DRAFT" })
      expect(drafts).toHaveLength(1)
      expect(drafts[0].status).toBe("DRAFT")

      const issued = await InvoiceService.list({ status: "ISSUED" })
      expect(issued).toHaveLength(0)
    })

    it("filters by customer name using scan", async () => {
      await InvoiceService.create(validCreateRequest, testUser)
      await InvoiceService.create(
        { ...validCreateRequest, customerName: "Beta Corp" },
        testUser
      )

      const result = await InvoiceService.list({ customerName: "Acme" })
      expect(result).toHaveLength(1)
      expect(result[0].customerName).toBe("Acme Corp")
    })
  })
})
