import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  PutCommandInput,
  GetCommandInput,
  UpdateCommandInput,
  QueryCommandInput,
  ScanCommandInput,
} from "@aws-sdk/lib-dynamodb"
import { AppError, ErrorCode, ContextUser } from "../../types"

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
        const key = `${item.PK}#${item.SK}`
        store.set(key, { ...item })
        return {}
      }

      if (command instanceof GetCommand) {
        const key = `${command.input.Key?.PK}#${command.input.Key?.SK}`
        const item = store.get(key)
        return { Item: item ? { ...item } : undefined }
      }

      if (command instanceof UpdateCommand) {
        const key = `${command.input.Key?.PK}#${command.input.Key?.SK}`
        const existing = store.get(key) || {}

        const values = command.input.ExpressionAttributeValues || {}
        const names = command.input.ExpressionAttributeNames || {}

        const updated = { ...existing }

        if (command.input.UpdateExpression?.includes("SET")) {
          Object.entries(names).forEach(([alias, realName]) => {
            const valKey = alias.replace("#", ":")
            if (values[valKey] !== undefined) {
              updated[realName] = values[valKey]
            }
          })
        }

        if (values[":inc"]) {
          updated.version = ((existing.version as number) || 1) + 1
        }

        store.set(key, updated)
        return { Attributes: updated }
      }

      if (command instanceof QueryCommand) {
        const items = Array.from(store.values()).filter((item) => {
          if (item.entityType !== "PURCHASE_INVOICE") return false
          const gsi1sk = command.input.ExpressionAttributeValues?.[
            ":gsi1sk"
          ] as string | undefined
          const gsi2sk = command.input.ExpressionAttributeValues?.[
            ":gsi2sk"
          ] as string | undefined
          if (
            gsi1sk &&
            typeof item.GSI1SK === "string" &&
            item.GSI1SK.startsWith(gsi1sk)
          )
            return true
          if (
            gsi2sk &&
            typeof item.GSI2SK === "string" &&
            item.GSI2SK.startsWith(gsi2sk)
          )
            return true
          return false
        })
        return { Items: items }
      }

      if (command instanceof ScanCommand) {
        const items = Array.from(store.values()).filter(
          (item) => item.entityType === "PURCHASE_INVOICE"
        )
        return { Items: items }
      }

      return {}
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

vi.mock("@aws-sdk/client-dynamodb", () => ({
  DynamoDBClient: vi.fn().mockImplementation(() => ({})),
  ConditionalCheckFailedException: class ConditionalCheckFailedException extends Error {},
}))

vi.mock("@aws-sdk/lib-dynamodb", () => ({
  DynamoDBDocumentClient: {
    from: () => ({ send }),
  },
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
  ScanCommand,
}))

vi.mock("../audit.service", () => ({
  AuditService: {
    log: vi.fn(),
  },
}))

import { PurchaseInvoiceService } from "../purchase-invoice.service"

const mockUser: ContextUser = {
  userId: "user-123",
  email: "accountant@example.com",
  groups: ["Accountants"],
  role: "Accountant",
}

describe("PurchaseInvoiceService", () => {
  beforeEach(() => {
    store.clear()
    send.mockClear()

    // Add active supplier in store
    store.set("SUPPLIER#supp-001#METADATA#supp-001", {
      PK: "SUPPLIER#supp-001",
      SK: "METADATA#supp-001",
      supplierId: "supp-001",
      name: "Acme Supplies Corp",
      registeredName: "Acme Supplies Corporation",
      tin: "123456789000",
      defaultEwtRate: 0.01,
      defaultAtcCode: "WC160",
      isActive: true,
    })

    // Add inactive supplier in store
    store.set("SUPPLIER#supp-inactive#METADATA#supp-inactive", {
      PK: "SUPPLIER#supp-inactive",
      SK: "METADATA#supp-inactive",
      supplierId: "supp-inactive",
      name: "Inactive Vendor Inc",
      tin: "987654321000",
      isActive: false,
    })
  })

  describe("create", () => {
    it("creates a draft purchase invoice with correct Input VAT & EWT calculations", async () => {
      const invoice = await PurchaseInvoiceService.create(
        {
          supplierId: "supp-001",
          supplierInvoiceNumber: "INV-2026-001",
          supplierName: "Acme Supplies Corp",
          supplierTin: "123456789000",
          invoiceDate: "2026-08-01",
          dueDate: "2026-08-31",
          lineItems: [
            {
              description: "Office Supplies",
              quantity: 10,
              unitPrice: 100,
              vatType: "VATABLE",
            },
            {
              description: "Exempt Books",
              quantity: 2,
              unitPrice: 500,
              vatType: "EXEMPT",
            },
          ],
        },
        mockUser
      )

      expect(invoice.purchaseInvoiceId).toBeDefined()
      expect(invoice.status).toBe("DRAFT")
      expect(invoice.supplierInvoiceNumber).toBe("INV-2026-001")
      expect(invoice.taxableSales).toBe(1000)
      expect(invoice.vatExemptSales).toBe(1000)
      expect(invoice.subtotal).toBe(2000)
      expect(invoice.totalVatAmount).toBe(120) // 12% of 1000
      expect(invoice.totalWithholdingTax).toBe(20) // 1% of 2000 (from supplier default EWT 0.01)
      expect(invoice.totalAmountDue).toBe(2100) // 2000 + 120 - 20
    })

    it("rejects creation if supplier is inactive", async () => {
      await expect(
        PurchaseInvoiceService.create(
          {
            supplierId: "supp-inactive",
            supplierInvoiceNumber: "INV-999",
            supplierName: "Inactive Vendor Inc",
            supplierTin: "987654321000",
            invoiceDate: "2026-08-01",
            dueDate: "2026-08-31",
            lineItems: [{ description: "Paper", quantity: 1, unitPrice: 100 }],
          },
          mockUser
        )
      ).rejects.toThrow("inactive")
    })

    it("rejects invalid TIN", async () => {
      await expect(
        PurchaseInvoiceService.create(
          {
            supplierId: "supp-001",
            supplierInvoiceNumber: "INV-2026-001",
            supplierName: "Acme Supplies Corp",
            supplierTin: "invalid-tin",
            invoiceDate: "2026-08-01",
            dueDate: "2026-08-31",
            lineItems: [{ description: "Paper", quantity: 1, unitPrice: 100 }],
          },
          mockUser
        )
      ).rejects.toThrow()
    })
  })

  describe("getById", () => {
    it("returns purchase invoice by ID", async () => {
      const created = await PurchaseInvoiceService.create(
        {
          supplierId: "supp-001",
          supplierInvoiceNumber: "INV-100",
          supplierName: "Acme Supplies Corp",
          supplierTin: "123456789000",
          invoiceDate: "2026-08-01",
          dueDate: "2026-08-31",
          lineItems: [{ description: "Item 1", quantity: 1, unitPrice: 500 }],
        },
        mockUser
      )

      const fetched = await PurchaseInvoiceService.getById(
        created.purchaseInvoiceId
      )
      expect(fetched).not.toBeNull()
      expect(fetched?.purchaseInvoiceId).toBe(created.purchaseInvoiceId)
    })

    it("returns null for non-existent invoice", async () => {
      const fetched = await PurchaseInvoiceService.getById("non-existent-id")
      expect(fetched).toBeNull()
    })
  })

  describe("update & status guards", () => {
    it("updates a draft purchase invoice", async () => {
      const created = await PurchaseInvoiceService.create(
        {
          supplierId: "supp-001",
          supplierInvoiceNumber: "INV-100",
          supplierName: "Acme Supplies Corp",
          supplierTin: "123456789000",
          invoiceDate: "2026-08-01",
          dueDate: "2026-08-31",
          lineItems: [{ description: "Item 1", quantity: 1, unitPrice: 500 }],
        },
        mockUser
      )

      const updated = await PurchaseInvoiceService.update(
        created.purchaseInvoiceId,
        {
          notes: "Updated purchase notes",
          lineItems: [
            { description: "Item 1 Updated", quantity: 2, unitPrice: 500 },
          ],
        },
        mockUser
      )

      expect(updated.notes).toBe("Updated purchase notes")
      expect(updated.subtotal).toBe(1000)
    })

    it("prevents editing of posted purchase invoices", async () => {
      const created = await PurchaseInvoiceService.create(
        {
          supplierId: "supp-001",
          supplierInvoiceNumber: "INV-100",
          supplierName: "Acme Supplies Corp",
          supplierTin: "123456789000",
          invoiceDate: "2026-08-01",
          dueDate: "2026-08-31",
          lineItems: [{ description: "Item 1", quantity: 1, unitPrice: 500 }],
        },
        mockUser
      )

      // Post the invoice
      await PurchaseInvoiceService.update(
        created.purchaseInvoiceId,
        { status: "POSTED" },
        mockUser
      )

      // Attempt to edit posted invoice
      await expect(
        PurchaseInvoiceService.update(
          created.purchaseInvoiceId,
          { notes: "Try to edit posted invoice" },
          mockUser
        )
      ).rejects.toThrow("Posted purchase invoices cannot be modified")
    })
  })

  describe("search", () => {
    it("searches by supplier ID", async () => {
      await PurchaseInvoiceService.create(
        {
          supplierId: "supp-001",
          supplierInvoiceNumber: "INV-SER-001",
          supplierName: "Acme Supplies Corp",
          supplierTin: "123456789000",
          invoiceDate: "2026-08-01",
          dueDate: "2026-08-31",
          lineItems: [{ description: "Item A", quantity: 1, unitPrice: 100 }],
        },
        mockUser
      )

      const result = await PurchaseInvoiceService.search({
        supplierId: "supp-001",
      })
      expect(result.count).toBe(1)
      expect(result.items[0].supplierId).toBe("supp-001")
    })

    it("searches by invoice number", async () => {
      await PurchaseInvoiceService.create(
        {
          supplierId: "supp-001",
          supplierInvoiceNumber: "INV-UNIQUE-888",
          supplierName: "Acme Supplies Corp",
          supplierTin: "123456789000",
          invoiceDate: "2026-08-01",
          dueDate: "2026-08-31",
          lineItems: [{ description: "Item B", quantity: 1, unitPrice: 200 }],
        },
        mockUser
      )

      const result = await PurchaseInvoiceService.search({
        invoiceNumber: "INV-UNIQUE-888",
      })
      expect(result.count).toBe(1)
      expect(result.items[0].supplierInvoiceNumber).toBe("INV-UNIQUE-888")
    })
  })
})
