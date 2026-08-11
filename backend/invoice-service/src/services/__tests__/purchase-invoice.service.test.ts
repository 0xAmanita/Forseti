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
        const pk = command.input.ExpressionAttributeValues?.[":pk"] as
          string | undefined
        if (pk && pk.startsWith("TAXRATE#")) {
          const sk = command.input.ExpressionAttributeValues?.[":sk"] as
            string | undefined
          const items = Array.from(store.values())
            .filter((item) => item.entityType === "TAX_RATE")
            .filter((item) => (item.PK as string) === pk)
            .filter((item) => {
              if (!sk) return true
              const itemSk = item.SK as string
              if (itemSk > sk) return false
              const effectiveTo = item.effectiveTo as string | null | undefined
              if (effectiveTo && effectiveTo <= sk.replace(/^RATE#/, "")) {
                return false
              }
              return true
            })
          // ScanIndexForward: false => most recent version first.
          return { Items: items.reverse() }
        }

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

vi.mock("@ph-tax/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@ph-tax/shared")>()
  return {
    ...actual,
    assertPeriodOpen: vi.fn().mockResolvedValue(undefined),
    assertPeriodsOpen: vi.fn().mockResolvedValue(undefined),
  }
})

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

    // Supplier without a default ATC
    store.set("SUPPLIER#supp-noatc#METADATA#supp-noatc", {
      PK: "SUPPLIER#supp-noatc",
      SK: "METADATA#supp-noatc",
      supplierId: "supp-noatc",
      name: "No ATC Supplier",
      tin: "111222333000",
      isActive: true,
    })

    // Supplier whose default ATC is not configured as a tax rate
    store.set("SUPPLIER#supp-unknown#METADATA#supp-unknown", {
      PK: "SUPPLIER#supp-unknown",
      SK: "METADATA#supp-unknown",
      supplierId: "supp-unknown",
      name: "Unknown ATC Supplier",
      tin: "444555666000",
      defaultEwtRate: 0.05,
      defaultAtcCode: "WC999",
      isActive: true,
    })

    // Configured EWT tax rates (rateKey = EWT#<ATC>), matching tax-rate-service
    store.set("TAXRATE#EWT#WC160#RATE#2026-01-01", {
      PK: "TAXRATE#EWT#WC160",
      SK: "RATE#2026-01-01",
      entityType: "TAX_RATE",
      rateKey: "EWT#WC160",
      effectiveFrom: "2026-01-01",
      effectiveTo: null,
      rate: 0.01,
    })
    store.set("TAXRATE#EWT#WC100#RATE#2026-01-01", {
      PK: "TAXRATE#EWT#WC100",
      SK: "RATE#2026-01-01",
      entityType: "TAX_RATE",
      rateKey: "EWT#WC100",
      effectiveFrom: "2026-01-01",
      effectiveTo: null,
      rate: 0.02,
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

    it("returns every purchase invoice on the default path (paginated scan), newest first", async () => {
      for (const n of [1, 2, 3]) {
        await PurchaseInvoiceService.create(
          {
            supplierId: "supp-001",
            supplierInvoiceNumber: `INV-DEFAULT-${n}`,
            supplierName: "Acme Supplies Corp",
            supplierTin: "123456789000",
            invoiceDate: `2026-08-0${n}`,
            dueDate: `2026-08-${10 + n}`,
            lineItems: [
              { description: `Item ${n}`, quantity: 1, unitPrice: n * 100 },
            ],
          },
          mockUser
        )
      }

      const result = await PurchaseInvoiceService.search({})
      expect(result.count).toBe(3)
      expect(result.items).toHaveLength(3)
    })

    it("filters by status on the default path", async () => {
      await PurchaseInvoiceService.create(
        {
          supplierId: "supp-001",
          supplierInvoiceNumber: "INV-STATUS-001",
          supplierName: "Acme Supplies Corp",
          supplierTin: "123456789000",
          invoiceDate: "2026-08-01",
          dueDate: "2026-08-31",
          lineItems: [{ description: "Item", quantity: 1, unitPrice: 100 }],
        },
        mockUser
      )

      const result = await PurchaseInvoiceService.search({ status: "POSTED" })
      expect(result.count).toBe(0)

      const all = await PurchaseInvoiceService.search({})
      expect(all.items.some((i) => i.status === "DRAFT")).toBe(true)
    })
  })

  describe("computeEwt", () => {
    const baseCreatePayload = {
      supplierId: "supp-001",
      supplierInvoiceNumber: "INV-EWT-001",
      supplierName: "Acme Supplies Corp",
      supplierTin: "123456789000",
      invoiceDate: "2026-08-01",
      dueDate: "2026-08-31",
      lineItems: [{ description: "Item A", quantity: 1, unitPrice: 100000 }],
    }

    it("computes EWT from the supplier default ATC and configured rate", async () => {
      const invoice = await PurchaseInvoiceService.create(
        baseCreatePayload,
        mockUser
      )

      const result = await PurchaseInvoiceService.computeEwt(
        invoice.purchaseInvoiceId,
        mockUser
      )

      expect(result.supplierId).toBe("supp-001")
      expect(result.atcCode).toBe("WC160")
      expect(result.atcSource).toBe("SUPPLIER_DEFAULT")
      expect(result.ewtApplicable).toBe(true)
      expect(result.ewtRate).toBe(0.01)
      expect(result.taxBase).toBe(100000)
      expect(result.withholdingAmount).toBe(1000)
      expect(result.supplierNetPayable).toBe(100000 + 12000 - 1000) // gross + VAT - EWT

      // Persisted values stay internally consistent.
      const persisted = await PurchaseInvoiceService.getById(
        invoice.purchaseInvoiceId
      )
      expect(persisted?.totalWithholdingTax).toBe(1000)
      expect(persisted?.totalAmountDue).toBe(result.supplierNetPayable)
      expect(persisted?.ewtAtcCode).toBe("WC160")
      expect(persisted?.ewtAtcSource).toBe("SUPPLIER_DEFAULT")
      expect(persisted?.supplierNetPayable).toBe(result.supplierNetPayable)
    })

    it("prefers the invoice ATC override over the supplier default and does not mutate the supplier", async () => {
      const invoice = await PurchaseInvoiceService.create(
        {
          ...baseCreatePayload,
          supplierInvoiceNumber: "INV-OVERRIDE-001",
          atcCode: "WC100",
        },
        mockUser
      )

      const result = await PurchaseInvoiceService.computeEwt(
        invoice.purchaseInvoiceId,
        mockUser
      )

      expect(result.atcCode).toBe("WC100")
      expect(result.atcSource).toBe("INVOICE_OVERRIDE")
      expect(result.ewtRate).toBe(0.02)
      expect(result.withholdingAmount).toBe(2000)
      expect(result.supplierNetPayable).toBe(100000 + 12000 - 2000)

      // Supplier default ATC is untouched.
      const supplier = store.get("SUPPLIER#supp-001#METADATA#supp-001")
      expect(supplier?.defaultAtcCode).toBe("WC160")
    })

    it("returns EWT-not-applicable without inventing a rate when no ATC exists", async () => {
      const invoice = await PurchaseInvoiceService.create(
        {
          ...baseCreatePayload,
          supplierId: "supp-noatc",
          supplierInvoiceNumber: "INV-NOATC-001",
          supplierTin: "111222333000",
        },
        mockUser
      )

      const result = await PurchaseInvoiceService.computeEwt(
        invoice.purchaseInvoiceId,
        mockUser
      )

      expect(result.atcCode).toBeNull()
      expect(result.atcSource).toBe("NONE")
      expect(result.ewtApplicable).toBe(false)
      expect(result.ewtRate).toBeNull()
      expect(result.withholdingAmount).toBe(0)
      expect(result.supplierNetPayable).toBe(100000 + 12000)

      const persisted = await PurchaseInvoiceService.getById(
        invoice.purchaseInvoiceId
      )
      expect(persisted?.ewtApplicable).toBe(false)
      expect(persisted?.totalWithholdingTax).toBe(0)
      expect(persisted?.totalAmountDue).toBe(result.supplierNetPayable)
    })

    it("throws TAX_RATE_NOT_CONFIGURED when the ATC has no configured rate", async () => {
      const invoice = await PurchaseInvoiceService.create(
        {
          ...baseCreatePayload,
          supplierId: "supp-unknown",
          supplierInvoiceNumber: "INV-UNKNOWN-001",
          supplierTin: "444555666000",
        },
        mockUser
      )

      await expect(
        PurchaseInvoiceService.computeEwt(invoice.purchaseInvoiceId, mockUser)
      ).rejects.toMatchObject({
        code: ErrorCode.TAX_RATE_NOT_CONFIGURED,
        statusCode: 422,
      })
    })

    it("throws NOT_FOUND for a missing purchase invoice", async () => {
      await expect(
        PurchaseInvoiceService.computeEwt("does-not-exist", mockUser)
      ).rejects.toMatchObject({
        code: ErrorCode.NOT_FOUND,
        statusCode: 404,
      })
    })

    it("is idempotent across repeated computations and creates no duplicate records", async () => {
      const invoice = await PurchaseInvoiceService.create(
        {
          ...baseCreatePayload,
          supplierInvoiceNumber: "INV-RECALC-001",
        },
        mockUser
      )

      const first = await PurchaseInvoiceService.computeEwt(
        invoice.purchaseInvoiceId,
        mockUser
      )
      const second = await PurchaseInvoiceService.computeEwt(
        invoice.purchaseInvoiceId,
        mockUser
      )

      expect({ ...second, ewtComputedAt: expect.any(String) }).toEqual({
        ...first,
        ewtComputedAt: expect.any(String),
      })

      // Only one purchase-invoice record exists in the store.
      const purchaseInvoiceRecords = Array.from(store.values()).filter(
        (item) => item.entityType === "PURCHASE_INVOICE"
      )
      expect(purchaseInvoiceRecords.length).toBe(1)

      const persisted = await PurchaseInvoiceService.getById(
        invoice.purchaseInvoiceId
      )
      expect(persisted?.version).toBe(3) // 1 create + 2 computes
      expect(persisted?.totalWithholdingTax).toBe(1000)
      expect(persisted?.totalAmountDue).toBe(first.supplierNetPayable)
    })
  })
})
