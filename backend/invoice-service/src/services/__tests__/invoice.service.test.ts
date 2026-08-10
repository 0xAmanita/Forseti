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
        let items = Array.from(store.values()).filter(
          (i) => i.entityType === entityType
        )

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
            items = items.filter(
              (i) => i.invoiceNumber === values[":invoiceNumber"]
            )
          }
        }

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

  beforeEach(() => {
    store.clear()
    seedVatRate()
    seedSellerProfile()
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
      await InvoiceService.create(validCreateRequest, testUser)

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

  describe("validate", () => {
    async function stored(invoiceId: string): Promise<FakeItem> {
      const item = store.get(`INVOICE#${invoiceId}`)
      if (!item) throw new Error("Invoice not found in store")
      return item
    }

    it("returns no errors for a complete draft invoice", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const errors = await InvoiceService.validate(created.invoiceId)
      expect(errors).toEqual([])
    })

    it("rejects invoice with missing mandatory fields", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.customerName = ""
      item.customerAddress = ""
      item.customerTin = ""
      item.invoiceNumber = ""

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "invoiceNumber" }),
          expect.objectContaining({ field: "customerName" }),
          expect.objectContaining({ field: "customerAddress" }),
          expect.objectContaining({ field: "customerTin" }),
        ])
      )
    })

    it("rejects invoice with an invalid customer TIN", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.customerTin = "12345A789"

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "customerTin",
            message: "TIN must contain digits only.",
          }),
        ])
      )
    })

    it("rejects invoice with an all-zeros customer TIN", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.customerTin = "000000000"

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "customerTin",
            message: "TIN cannot contain all zeros.",
          }),
        ])
      )
    })

    it("rejects invoice without line items", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.lineItems = []

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "lineItems",
            message: "At least one line item is required",
          }),
        ])
      )
    })

    it("rejects line items with invalid quantity or unit price", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.lineItems = [
        { description: "Bad", quantity: 0, unitPrice: -5, amount: 0 },
      ]

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "lineItems[0].quantity" }),
          expect.objectContaining({ field: "lineItems[0].unitPrice" }),
        ])
      )
    })

    it("rejects line item with a mismatched amount", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      const lineItems = item.lineItems as FakeItem[]
      lineItems[0].amount = 999

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "lineItems[0].amount" }),
        ])
      )
    })

    it("rejects invoice when due date precedes invoice date", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.dueDate = "2024-06-30"

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "dueDate",
            message: "Due date must be on or after the invoice date",
          }),
        ])
      )
    })

    it("rejects invoice with an invalid VAT rate", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.vatRate = 1.5

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: "vatRate" })])
      )
    })

    it("rejects invoice whose VAT rate does not match the configured rate", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.vatRate = 0.1

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "vatRate",
            message: expect.stringMatching(/configured rate/),
          }),
        ])
      )
    })

    it("rejects invoice when no VAT rate is configured for the date", async () => {
      store.delete("TAXRATE#VAT")
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "vatRate",
            message: "No VAT rate is configured for the invoice date",
          }),
        ])
      )
    })

    it("uses the version of the VAT rate active on the invoice date", async () => {
      store.set("TAXRATE#VAT", {
        PK: "TAXRATE#VAT",
        SK: "RATE#2024-06-01",
        entityType: "TAX_RATE",
        rateKey: "VAT",
        effectiveFrom: "2024-06-01",
        effectiveTo: null,
        rate: 0.15,
        createdBy: "system",
        createdAt: "2024-06-01T00:00:00.000Z",
      })
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.vatRate = 0.15
      item.vatAmount = 90.0
      item.grandTotal = 690.0

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual([])
    })

    it("rejects invoice when no seller profile is configured", async () => {
      store.delete("PROFILE#seller-1")
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "seller",
            message: expect.stringMatching(/profile/i),
          }),
        ])
      )
    })

    it("rejects invoice with an incomplete seller profile", async () => {
      seedSellerProfile({ registeredName: "", tin: "", registeredAddress: "" })
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "seller.registeredName" }),
          expect.objectContaining({ field: "seller.tin" }),
          expect.objectContaining({ field: "seller.registeredAddress" }),
        ])
      )
    })

    it("rejects invoice with an invalid seller TIN", async () => {
      seedSellerProfile({ tin: "ABC" })
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "seller.tin" }),
        ])
      )
    })

    it("rejects invoice without VAT when the seller is VAT-registered", async () => {
      seedSellerProfile({ taxType: "VAT" })
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.vatRate = 0
      item.vatAmount = 0
      item.grandTotal = item.subtotal

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "vatRate",
            message: expect.stringMatching(/VAT-registered/),
          }),
        ])
      )
    })

    it("rejects invoice with VAT when the seller is non-VAT", async () => {
      seedSellerProfile({ taxType: "Non-VAT" })
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "vatRate",
            message: expect.stringMatching(/non-VAT/),
          }),
        ])
      )
    })

    it("rejects an incorrect subtotal", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.subtotal = 999

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "subtotal",
            message: "Subtotal does not match line item totals",
          }),
        ])
      )
    })

    it("rejects an incorrect VAT amount", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.vatAmount = 1

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "vatAmount",
            message: "VAT amount should be 72.00",
          }),
        ])
      )
    })

    it("rejects an incorrect grand total", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.grandTotal = 1

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "grandTotal" }),
        ])
      )
    })

    it("rejects a line-item amount mismatch and a tampered subtotal", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.subtotal = 900
      item.vatAmount = 5
      item.grandTotal = 905

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "subtotal" }),
          expect.objectContaining({ field: "vatAmount" }),
          expect.objectContaining({ field: "grandTotal" }),
        ])
      )
    })

    it("rejects invoice with a non-DRAFT status", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.status = "ISSUED"

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "status",
            message: "Only DRAFT invoices can be validated",
          }),
        ])
      )
    })

    it("rejects invoice with an invalid invoice number format", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.invoiceNumber = "not-a-number"

      const errors = await InvoiceService.validate(created.invoiceId)

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "invoiceNumber" }),
        ])
      )
    })

    it("returns a not found error for a missing invoice", async () => {
      const errors = await InvoiceService.validate("nonexistent-id")
      expect(errors).toEqual([
        { field: "invoiceId", message: "Invoice not found" },
      ])
    })
  })

  describe("computeVat", () => {
    async function stored(invoiceId: string): Promise<FakeItem> {
      const item = store.get(`INVOICE#${invoiceId}`)
      if (!item) throw new Error("Invoice not found in store")
      return item
    }

    it("computes VAT for a DRAFT invoice, persists the breakdown, and increments the version", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const computed = await InvoiceService.computeVat(
        created.invoiceId,
        created.version,
        testUser
      )

      expect(computed).not.toBeNull()
      expect(computed?.version).toBe(created.version + 1)
      expect(computed?.taxableSales).toBe(600.0)
      expect(computed?.outputVat).toBe(72.0)
      expect(computed?.zeroRatedSales).toBe(0)
      expect(computed?.vatExemptSales).toBe(0)
      expect(computed?.grandTotal).toBe(672.0)
      expect(computed?.vatRateEffectiveFrom).toBe("2020-01-01")
      expect(computed?.computedBy).toBe(testUser.userId)
      expect(computed?.computedAt).toBeDefined()

      const persisted = await stored(created.invoiceId)
      expect(persisted.taxableSales).toBe(600.0)
      expect(persisted.version).toBe(created.version + 1)
    })

    it("throws TAX_RATE_NOT_CONFIGURED when no VAT rate covers the invoice date", async () => {
      store.delete("TAXRATE#VAT")
      const created = await InvoiceService.create(validCreateRequest, testUser)

      await expect(
        InvoiceService.computeVat(created.invoiceId, created.version, testUser)
      ).rejects.toMatchObject({
        statusCode: 422,
        code: "TAX_RATE_NOT_CONFIGURED",
      })
    })

    it("treats an expired VAT rate (effectiveTo <= invoiceDate) as not configured", async () => {
      store.set("TAXRATE#VAT", {
        PK: "TAXRATE#VAT",
        SK: "RATE#2020-01-01",
        entityType: "TAX_RATE",
        rateKey: "VAT",
        effectiveFrom: "2020-01-01",
        effectiveTo: "2024-07-01", // expires on the invoice's own date
        rate: 0.12,
        createdBy: "system",
        createdAt: "2020-01-01T00:00:00.000Z",
      })
      const created = await InvoiceService.create(validCreateRequest, testUser)

      await expect(
        InvoiceService.computeVat(created.invoiceId, created.version, testUser)
      ).rejects.toMatchObject({
        statusCode: 422,
        code: "TAX_RATE_NOT_CONFIGURED",
      })
    })

    it("rejects computing VAT for a non-DRAFT invoice", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.status = "ISSUED"

      await expect(
        InvoiceService.computeVat(created.invoiceId, created.version, testUser)
      ).rejects.toMatchObject({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
      })
    })

    it("returns null on a version mismatch (optimistic lock conflict)", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const result = await InvoiceService.computeVat(
        created.invoiceId,
        created.version + 1,
        testUser
      )

      expect(result).toBeNull()
    })

    it("picks the VAT rate version active on the invoice date when multiple rates exist", async () => {
      // Rate active from 2020, then a rate change effective mid-2024.
      store.set("TAXRATE#VAT#OLD", {
        PK: "TAXRATE#VAT",
        SK: "RATE#2020-01-01",
        entityType: "TAX_RATE",
        rateKey: "VAT",
        effectiveFrom: "2020-01-01",
        effectiveTo: "2024-06-01",
        rate: 0.12,
        createdBy: "system",
        createdAt: "2020-01-01T00:00:00.000Z",
      })
      store.set("TAXRATE#VAT", {
        PK: "TAXRATE#VAT",
        SK: "RATE#2024-06-01",
        entityType: "TAX_RATE",
        rateKey: "VAT",
        effectiveFrom: "2024-06-01",
        effectiveTo: null,
        rate: 0.15,
        createdBy: "system",
        createdAt: "2024-06-01T00:00:00.000Z",
      })

      // Invoice dated after the rate change (validCreateRequest.invoiceDate = "2024-07-01").
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const computed = await InvoiceService.computeVat(
        created.invoiceId,
        created.version,
        testUser
      )

      expect(computed?.vatRate).toBe(0.15)
      expect(computed?.vatRateEffectiveFrom).toBe("2024-06-01")
      expect(computed?.outputVat).toBe(90.0) // 600 * 0.15
    })
  })

  describe("issue", () => {
    async function stored(invoiceId: string): Promise<FakeItem> {
      const item = store.get(`INVOICE#${invoiceId}`)
      if (!item) throw new Error("Invoice not found in store")
      return item
    }

    it("issues a valid DRAFT invoice, sets issuedAt/issuedBy/GSI1PK, and bumps the version", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const issued = await InvoiceService.issue(
        created.invoiceId,
        created.version,
        testUser
      )

      expect(issued).not.toBeNull()
      expect(issued?.status).toBe("ISSUED")
      expect(issued?.issuedBy).toBe(testUser.userId)
      expect(issued?.issuedAt).toBeDefined()
      expect(issued?.version).toBe(created.version + 1)

      const persisted = await stored(created.invoiceId)
      expect(persisted.status).toBe("ISSUED")
      expect(persisted.GSI1PK).toBe("INVOICE#STATUS#ISSUED")
      expect(persisted.version).toBe(created.version + 1)
    })

    it("rejects issuing an invoice that is already ISSUED", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const item = await stored(created.invoiceId)
      item.status = "ISSUED"

      await expect(
        InvoiceService.issue(created.invoiceId, created.version, testUser)
      ).rejects.toMatchObject({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
      })
    })

    it("rejects issuing an invoice that fails validation, and leaves it in DRAFT", async () => {
      store.delete("PROFILE#seller-1")
      const created = await InvoiceService.create(validCreateRequest, testUser)

      await expect(
        InvoiceService.issue(created.invoiceId, created.version, testUser)
      ).rejects.toMatchObject({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
        message: "Cannot issue invoice: validation failed",
        details: {
          errors: expect.arrayContaining([
            expect.objectContaining({ field: "seller" }),
          ]),
        },
      })

      const persisted = await stored(created.invoiceId)
      expect(persisted.status).toBe("DRAFT")
    })

    it("returns null when the invoice does not exist", async () => {
      const result = await InvoiceService.issue("nonexistent-id", 1, testUser)
      expect(result).toBeNull()
    })

    it("returns null on a version mismatch (optimistic lock conflict)", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)

      const result = await InvoiceService.issue(
        created.invoiceId,
        created.version + 1,
        testUser
      )

      expect(result).toBeNull()

      const persisted = await stored(created.invoiceId)
      expect(persisted.status).toBe("DRAFT")
    })
  })

  describe("void", () => {
    async function stored(invoiceId: string): Promise<FakeItem> {
      const item = store.get(`INVOICE#${invoiceId}`)
      if (!item) throw new Error("Invoice not found in store")
      return item
    }

    async function issuedInvoice() {
      const created = await InvoiceService.create(validCreateRequest, testUser)
      const issued = await InvoiceService.issue(
        created.invoiceId,
        created.version,
        testUser
      )
      if (!issued) throw new Error("Failed to issue invoice in test setup")
      return issued
    }

    it("voids a valid ISSUED invoice, sets voidReason/voidedAt/voidedBy/GSI1PK, and bumps the version", async () => {
      const issued = await issuedInvoice()

      const voided = await InvoiceService.void(
        issued.invoiceId,
        "Duplicate billing, cancelled per customer request",
        issued.version,
        testUser
      )

      expect(voided).not.toBeNull()
      expect(voided?.status).toBe("VOID")
      expect(voided?.voidReason).toBe(
        "Duplicate billing, cancelled per customer request"
      )
      expect(voided?.voidedBy).toBe(testUser.userId)
      expect(voided?.voidedAt).toBeDefined()
      expect(voided?.version).toBe(issued.version + 1)

      const persisted = await stored(issued.invoiceId)
      expect(persisted.status).toBe("VOID")
      expect(persisted.GSI1PK).toBe("INVOICE#STATUS#VOID")
      expect(persisted.version).toBe(issued.version + 1)
    })

    it("trims the void reason before persisting it", async () => {
      const issued = await issuedInvoice()

      const voided = await InvoiceService.void(
        issued.invoiceId,
        "  Cancelled by customer  ",
        issued.version,
        testUser
      )

      expect(voided?.voidReason).toBe("Cancelled by customer")
    })

    it("rejects voiding a DRAFT invoice", async () => {
      const created = await InvoiceService.create(validCreateRequest, testUser)

      await expect(
        InvoiceService.void(
          created.invoiceId,
          "Should fail",
          created.version,
          testUser
        )
      ).rejects.toMatchObject({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
      })

      const persisted = await stored(created.invoiceId)
      expect(persisted.status).toBe("DRAFT")
    })

    it("rejects voiding an invoice that is already VOID", async () => {
      const issued = await issuedInvoice()
      const voided = await InvoiceService.void(
        issued.invoiceId,
        "First void",
        issued.version,
        testUser
      )
      if (!voided) throw new Error("Failed to void invoice in test setup")

      await expect(
        InvoiceService.void(
          issued.invoiceId,
          "Second void attempt",
          voided.version,
          testUser
        )
      ).rejects.toMatchObject({
        statusCode: 422,
        code: "UNPROCESSABLE_ENTITY",
      })
    })

    it("returns null when the invoice does not exist", async () => {
      const result = await InvoiceService.void(
        "nonexistent-id",
        "Reason",
        1,
        testUser
      )
      expect(result).toBeNull()
    })

    it("returns null on a version mismatch (optimistic lock conflict)", async () => {
      const issued = await issuedInvoice()

      const result = await InvoiceService.void(
        issued.invoiceId,
        "Reason",
        issued.version + 1,
        testUser
      )

      expect(result).toBeNull()

      const persisted = await stored(issued.invoiceId)
      expect(persisted.status).toBe("ISSUED")
    })
  })
})
