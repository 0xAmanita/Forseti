import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  GetCommandInput,
  ScanCommandInput,
  PutCommandInput,
  QueryCommandInput,
} from "@aws-sdk/lib-dynamodb"
import { AppError } from "../../types"

type FakeItem = Record<string, unknown>

const { store, send, GetCommand, ScanCommand, PutCommand, QueryCommand } =
  vi.hoisted(() => {
    class GetCommand {
      input: GetCommandInput
      constructor(input: GetCommandInput) {
        this.input = input
      }
    }
    class ScanCommand {
      input: ScanCommandInput
      constructor(input: ScanCommandInput) {
        this.input = input
      }
    }
    class PutCommand {
      input: PutCommandInput
      constructor(input: PutCommandInput) {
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

    const send = vi.fn(async (command: unknown) => {
      if (command instanceof PutCommand) {
        const c = command as PutCommand
        store.set(
          `${String(c.input.Item?.PK)}#${String(c.input.Item?.SK)}`,
          c.input.Item as FakeItem
        )
        return {}
      }
      if (command instanceof GetCommand) {
        const c = command as GetCommand
        const key = `${String(c.input.Key?.PK)}#${String(c.input.Key?.SK)}`
        const item = store.get(key)
        return { Item: item ? { ...item } : undefined }
      }
      if (command instanceof QueryCommand) {
        const c = command as QueryCommand
        const pk = c.input.ExpressionAttributeValues?.[":gsi1pk"] as string
        const items = Array.from(store.values())
          .filter((item) => item.GSI1PK === pk)
          .sort((a, b) => String(b.GSI1SK).localeCompare(String(a.GSI1SK)))
        return { Items: items }
      }
      if (command instanceof ScanCommand) {
        const c = command as ScanCommand
        const entityType = c.input.ExpressionAttributeValues?.[
          ":entityType"
        ] as string
        const items = Array.from(store.values()).filter(
          (item) => item.entityType === entityType
        )
        return { Items: items }
      }
      return {}
    })

    return { store, send, GetCommand, ScanCommand, PutCommand, QueryCommand }
  })

vi.mock("@aws-sdk/client-dynamodb", () => ({
  DynamoDBClient: vi.fn().mockImplementation(() => ({})),
}))

vi.mock("@aws-sdk/lib-dynamodb", () => ({
  DynamoDBDocumentClient: {
    from: () => ({ send }),
  },
  GetCommand,
  ScanCommand,
  PutCommand,
  QueryCommand,
}))

vi.mock("../invoice.service", async () => {
  const actual =
    await vi.importActual<typeof import("../invoice.service")>(
      "../invoice.service"
    )
  return {
    ...actual,
    InvoiceService: {
      list: vi.fn(async () => []),
    },
  }
})

vi.mock("../audit.service", () => ({
  AuditService: { log: vi.fn(async () => {}) },
}))

import { SlspService } from "../slsp.service"

function salesInvoice(id: string, overrides: Partial<FakeItem> = {}): FakeItem {
  return {
    invoiceId: id,
    invoiceNumber: `INV-260815-${id.toUpperCase()}`,
    status: "ISSUED",
    customerName: "Juan Dela Cruz",
    customerTin: "123-456-789-000",
    subtotal: 1000,
    taxableSales: 1000,
    zeroRatedSales: 0,
    vatExemptSales: 0,
    outputVat: 120,
    invoiceDate: "2026-02-15",
    createdBy: "user-1",
    createdAt: "2026-02-15T00:00:00.000Z",
    ...overrides,
  }
}

function purchaseInvoice(
  id: string,
  overrides: Partial<FakeItem> = {}
): FakeItem {
  return {
    PK: `PURCHASE_INVOICE#${id}`,
    SK: `METADATA#${id}`,
    entityType: "PURCHASE_INVOICE",
    purchaseInvoiceId: id,
    supplierId: "supp-001",
    supplierInvoiceNumber: `PI-${id}`,
    supplierName: "Acme Suppliers Inc.",
    supplierTin: "987-654-321-000",
    status: "POSTED",
    invoiceDate: "2026-02-20",
    dueDate: "2026-03-20",
    lineItems: [],
    subtotal: 500,
    taxableSales: 500,
    zeroRatedSales: 0,
    vatExemptSales: 0,
    totalVatAmount: 60,
    totalWithholdingTax: 0,
    totalAmountDue: 560,
    version: 1,
    createdAt: "2026-02-20T00:00:00.000Z",
    ...overrides,
  }
}

const user = {
  userId: "u-1",
  email: "a@b.c",
  groups: [],
  role: "Accountant",
} as never

async function captureError(fn: () => Promise<unknown>): Promise<AppError> {
  try {
    await fn()
  } catch (error) {
    return error as AppError
  }
  throw new Error("Expected generation to reject")
}

describe("SlspService", () => {
  beforeEach(() => {
    store.clear()
    send.mockClear()
  })

  describe("reporting period", () => {
    it("accepts a valid quarter and derives the period range", async () => {
      const report = await SlspService.generate("2026-Q1", user)
      expect(report.period).toBe("2026-Q1")
      expect(report.periodStart).toBe("2026-01-01")
      expect(report.periodEnd).toBe("2026-03-31")
    })

    it("accepts a valid month period", async () => {
      const report = await SlspService.generate("2026-02", user)
      expect(report.period).toBe("2026-02")
      expect(report.periodStart).toBe("2026-02-01")
      expect(report.periodEnd).toBe("2026-02-28")
    })

    it("rejects a missing period", async () => {
      const err = await captureError(() =>
        SlspService.generate(undefined, user)
      )
      expect(err).toBeInstanceOf(AppError)
      expect(err.statusCode).toBe(400)
    })

    it("rejects an invalid period format", async () => {
      const err = await captureError(() => SlspService.generate("2026Q1", user))
      expect(err.statusCode).toBe(400)
    })

    it("rejects an unsupported period", async () => {
      const err = await captureError(() => SlspService.generate("hello", user))
      expect(err.statusCode).toBe(400)
    })
  })

  describe("sales records", () => {
    it("includes only issued invoices inside the period", async () => {
      const { InvoiceService } = await import("../invoice.service")
      ;(InvoiceService.list as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
        salesInvoice("a", { invoiceDate: "2026-02-15" }),
        salesInvoice("b", { invoiceDate: "2026-04-01" }), // outside Q1
        salesInvoice("c", { status: "DRAFT", invoiceDate: "2026-02-01" }), // not issued
      ])
      store.set("PURCHASE_INVOICE#p#METADATA#p", purchaseInvoice("p"))

      const report = await SlspService.generate("2026-Q1", user)
      expect(report.summary.salesCount).toBe(1)
      const rec = report.salesRecords[0]
      expect(rec.invoiceId).toBe("a")
      expect(rec.customerTin).toBe("123-456-789-000")
      expect(rec.customerName).toBe("Juan Dela Cruz")
      expect(rec.invoiceNumber).toBe("INV-260815-A")
      expect(rec.invoiceDate).toBe("2026-02-15")
      expect(rec.grossSales).toBe(1000)
      expect(rec.outputVat).toBe(120)
    })

    it("preserves zero-rated and VAT-exempt-sales distinctions", async () => {
      const { InvoiceService } = await import("../invoice.service")
      ;(InvoiceService.list as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
        salesInvoice("a", {
          taxableSales: 500,
          zeroRatedSales: 300,
          vatExemptSales: 200,
          subtotal: 1000,
          outputVat: 60,
        }),
      ])

      const report = await SlspService.generate("2026-Q1", user)
      expect(report.salesRecords[0].taxableSales).toBe(500)
      expect(report.salesRecords[0].zeroRatedSales).toBe(300)
      expect(report.salesRecords[0].vatExemptSales).toBe(200)
    })
  })

  describe("purchase records", () => {
    it("includes only posted purchases inside the period with input VAT", async () => {
      store.set(
        "PURCHASE_INVOICE#p#METADATA#p",
        purchaseInvoice("p", { invoiceDate: "2026-02-20" })
      )
      store.set(
        "PURCHASE_INVOICE#q#METADATA#q",
        purchaseInvoice("q", { status: "DRAFT", invoiceDate: "2026-02-01" })
      )
      store.set(
        "PURCHASE_INVOICE#r#METADATA#r",
        purchaseInvoice("r", { invoiceDate: "2026-04-05" })
      )

      const report = await SlspService.generate("2026-Q1", user)
      expect(report.summary.purchaseCount).toBe(1)
      const rec = report.purchaseRecords[0]
      expect(rec.purchaseInvoiceId).toBe("p")
      expect(rec.supplierTin).toBe("987-654-321-000")
      expect(rec.supplierName).toBe("Acme Suppliers Inc.")
      expect(rec.supplierInvoiceNumber).toBe("PI-p")
      expect(rec.invoiceDate).toBe("2026-02-20")
      expect(rec.grossPurchases).toBe(500)
      expect(rec.inputVat).toBe(60)
      expect(rec.importationDocuments).toBeNull()
    })

    it("computes gross purchases exclusive of VAT from subtotal", async () => {
      store.set(
        "PURCHASE_INVOICE#p#METADATA#p",
        purchaseInvoice("p", {
          subtotal: 1000,
          totalVatAmount: 120,
          totalAmountDue: 1110,
        })
      )
      const report = await SlspService.generate("2026-Q1", user)
      expect(report.purchaseRecords[0].grossPurchases).toBe(1000)
      expect(report.purchaseRecords[0].inputVat).toBe(120)
    })
  })

  describe("required transaction data validation", () => {
    async function expectSalesIssue(
      overrides: Partial<FakeItem>,
      field: string
    ) {
      const { InvoiceService } = await import("../invoice.service")
      ;(InvoiceService.list as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
        salesInvoice("a", overrides),
      ])
      const err = await captureError(() =>
        SlspService.generate("2026-Q1", user)
      )
      expect(err).toBeInstanceOf(AppError)
      expect(err.statusCode).toBe(422)
      const errors = err.details?.errors as {
        type: string
        transactionNumber: string
        field: string
      }[]
      expect(errors).toHaveLength(1)
      expect(errors[0].type).toBe("SALES")
      expect(errors[0].field).toBe(field)
    }

    it.each([
      [{ customerTin: "" }, "customerTin"],
      [{ customerTin: "12" }, "customerTin"],
      [{ customerName: "" }, "customerName"],
      [{ invoiceNumber: "" }, "invoiceNumber"],
      [{ invoiceDate: "" }, "invoiceDate"],
      [{ subtotal: undefined }, "grossSales"],
      [{ outputVat: undefined }, "outputVat"],
    ])(
      "blocks generation on missing/invalid sales field %#",
      async (ov, field) => {
        await expectSalesIssue(ov as Partial<FakeItem>, field as string)
      }
    )

    it("surfaces the affected transaction number in validation errors", async () => {
      const { InvoiceService } = await import("../invoice.service")
      ;(InvoiceService.list as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
        salesInvoice("a", { customerTin: "" }),
      ])
      const err = await captureError(() =>
        SlspService.generate("2026-Q1", user)
      )
      const errors = err.details?.errors as {
        transactionNumber: string
        message: string
      }[]
      expect(errors[0].transactionNumber).toBe("INV-260815-A")
      expect(errors[0].message).toContain("customer TIN")
    })

    it("blocks generation on a missing supplier TIN for purchases", async () => {
      store.set(
        "PURCHASE_INVOICE#p#METADATA#p",
        purchaseInvoice("p", { supplierTin: "" })
      )
      const err = await captureError(() =>
        SlspService.generate("2026-Q1", user)
      )
      expect(err.statusCode).toBe(422)
      const errors = err.details?.errors as {
        type: string
        field: string
      }[]
      expect(errors[0].type).toBe("PURCHASE")
      expect(errors[0].field).toBe("supplierTin")
    })
  })

  describe("ordering", () => {
    it("orders sales records by date then invoice number ascending", async () => {
      const { InvoiceService } = await import("../invoice.service")
      ;(InvoiceService.list as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
        salesInvoice("a", {
          invoiceDate: "2026-03-01",
          invoiceNumber: "INV-Z",
        }),
        salesInvoice("b", {
          invoiceDate: "2026-01-10",
          invoiceNumber: "INV-B",
        }),
        salesInvoice("c", {
          invoiceDate: "2026-01-10",
          invoiceNumber: "INV-A",
        }),
      ])
      const report = await SlspService.generate("2026-Q1", user)
      expect(report.salesRecords.map((r) => r.invoiceId)).toEqual([
        "c",
        "b",
        "a",
      ])
    })
  })

  describe("summary", () => {
    it("sums gross sales and input VAT using persisted values", async () => {
      const { InvoiceService } = await import("../invoice.service")
      ;(InvoiceService.list as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
        salesInvoice("a", { subtotal: 1000, outputVat: 120 }),
        salesInvoice("b", { subtotal: 2000, outputVat: 240 }),
      ])
      store.set(
        "PURCHASE_INVOICE#p#METADATA#p",
        purchaseInvoice("p", { subtotal: 500, totalVatAmount: 60 })
      )

      const report = await SlspService.generate("2026-Q1", user)
      expect(report.summary.salesCount).toBe(2)
      expect(report.summary.purchaseCount).toBe(1)
      expect(report.summary.totalGrossSales).toBe(3000)
      expect(report.summary.totalOutputVat).toBe(360)
      expect(report.summary.totalGrossPurchases).toBe(500)
      expect(report.summary.totalInputVat).toBe(60)
    })
  })

  describe("persistence and retrieval", () => {
    it("persists and retrieves the generated report by period", async () => {
      const { InvoiceService } = await import("../invoice.service")
      ;(InvoiceService.list as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
        salesInvoice("a"),
      ])
      store.set("PURCHASE_INVOICE#p#METADATA#p", purchaseInvoice("p"))

      const generated = await SlspService.generate("2026-Q1", user)
      const retrieved = await SlspService.getByPeriod("2026-Q1")
      expect(retrieved).not.toBeNull()
      expect(retrieved?.period).toBe("2026-Q1")
      expect(retrieved?.summary.salesCount).toBe(generated.summary.salesCount)
    })

    it("returns null for a period without a generated report", async () => {
      const result = await SlspService.getByPeriod("2023-Q4")
      expect(result).toBeNull()
    })

    it("lists generated reports newest first", async () => {
      const { InvoiceService } = await import("../invoice.service")
      ;(InvoiceService.list as ReturnType<typeof vi.fn>).mockResolvedValue([])
      await SlspService.generate("2026-Q1", user)
      await SlspService.generate("2026-Q2", user)

      const list = await SlspService.list()
      expect(list).toHaveLength(2)
      // Newest GSI1SK (later generatedAt) sorts first.
      expect(list[0].period).toBe("2026-Q2")
    })
  })
})
