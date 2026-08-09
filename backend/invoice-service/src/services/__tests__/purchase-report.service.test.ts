import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  GetCommandInput,
  ScanCommandInput,
} from "@aws-sdk/lib-dynamodb"

type FakeItem = Record<string, unknown>

const { store, send, GetCommand, ScanCommand } = vi.hoisted(() => {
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

  const store = new Map<string, FakeItem>()

  const send = vi.fn(
    async (command: GetCommand | ScanCommand) => {
      if (command instanceof GetCommand) {
        const key = `${command.input.Key?.PK}#${command.input.Key?.SK}`
        const item = store.get(key)
        return { Item: item ? { ...item } : undefined }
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

  return { store, send, GetCommand, ScanCommand }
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
}))

import { PurchaseReportService } from "../purchase-report.service"

function invoice(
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
    supplierName: "Acme Suppliers",
    status: "POSTED",
    invoiceDate: "2026-08-15",
    dueDate: "2026-09-15",
    lineItems: [],
    subtotal: 100,
    totalVatAmount: 12,
    taxableSales: 100,
    zeroRatedSales: 0,
    vatExemptSales: 0,
    totalWithholdingTax: 2,
    totalAmountDue: 110,
    version: 1,
    createdAt: "2026-08-15T00:00:00.000Z",
    ...overrides,
  }
}

function supplier(id: string, isActive: boolean): FakeItem {
  return {
    PK: `SUPPLIER#${id}`,
    SK: `METADATA#${id}`,
    supplierId: id,
    isActive,
  }
}

describe("PurchaseReportService", () => {
  beforeEach(() => {
    store.clear()
    send.mockClear()
    store.set("SUPPLIER#supp-001#METADATA#supp-001", supplier("supp-001", true))
    store.set("SUPPLIER#supp-002#METADATA#supp-002", supplier("supp-002", false))
  })

  describe("date range filtering", () => {
    it("includes only invoices inside the reporting period", async () => {
      store.set(
        "PURCHASE_INVOICE#a#METADATA#a",
        invoice("a", { invoiceDate: "2026-08-01" })
      )
      store.set(
        "PURCHASE_INVOICE#b#METADATA#b",
        invoice("b", { invoiceDate: "2026-08-31" })
      )
      store.set(
        "PURCHASE_INVOICE#c#METADATA#c",
        invoice("c", { invoiceDate: "2026-07-01" })
      )

      const report = await PurchaseReportService.generate({
        dateFrom: "2026-08-01",
        dateTo: "2026-08-31",
      })

      expect(report.transactions.map((t) => t.purchaseInvoiceId).sort()).toEqual([
        "a",
        "b",
      ])
    })
  })

  describe("supplier filtering", () => {
    it("returns only invoices for the selected supplier", async () => {
      store.set(
        "PURCHASE_INVOICE#a#METADATA#a",
        invoice("a", { supplierId: "supp-001" })
      )
      store.set(
        "PURCHASE_INVOICE#b#METADATA#b",
        invoice("b", { supplierId: "supp-002" })
      )

      const report = await PurchaseReportService.generate({
        supplierId: "supp-002",
      })

      expect(report.transactions).toHaveLength(1)
      expect(report.transactions[0].supplierId).toBe("supp-002")
    })
  })

  describe("status filtering", () => {
    it("returns only invoices matching the status filter", async () => {
      store.set(
        "PURCHASE_INVOICE#a#METADATA#a",
        invoice("a", { status: "POSTED" })
      )
      store.set(
        "PURCHASE_INVOICE#b#METADATA#b",
        invoice("b", { status: "DRAFT" })
      )

      const report = await PurchaseReportService.generate({ status: "DRAFT" })

      expect(report.transactions).toHaveLength(1)
      expect(report.transactions[0].status).toBe("DRAFT")
    })
  })

  describe("aggregation", () => {
    it("aggregates purchases, taxable, input VAT and EWT from persisted values", async () => {
      store.set(
        "PURCHASE_INVOICE#a#METADATA#a",
        invoice("a", {
          subtotal: 100,
          totalVatAmount: 12,
          taxableSales: 100,
          totalWithholdingTax: 2,
          supplierNetPayable: 110,
        })
      )
      store.set(
        "PURCHASE_INVOICE#b#METADATA#b",
        invoice("b", {
          subtotal: 200,
          totalVatAmount: 24,
          taxableSales: 200,
          totalWithholdingTax: 4,
          supplierNetPayable: 220,
        })
      )

      const report = await PurchaseReportService.generate({})

      expect(report.summary.totalPurchases).toBe(336)
      expect(report.summary.taxablePurchases).toBe(300)
      expect(report.summary.inputVat).toBe(36)
      expect(report.summary.expandedWithholdingTax).toBe(6)
      expect(report.summary.netPayable).toBe(330)
      expect(report.summary.transactionCount).toBe(2)
    })

    it("uses persisted claimableInputVat when present and derives it otherwise", async () => {
      // Active VAT-registered supplier, persisted claimable figure present.
      store.set(
        "PURCHASE_INVOICE#a#METADATA#a",
        invoice("a", { claimableInputVat: 12, nonClaimableInputVat: 0 })
      )
      // Active VAT-registered supplier, no persisted figure => claimable = inputVat.
      store.set(
        "PURCHASE_INVOICE#b#METADATA#b",
        invoice("b")
      )

      const report = await PurchaseReportService.generate({})

      const byId = Object.fromEntries(
        report.transactions.map((t) => [t.purchaseInvoiceId, t])
      )
      expect(byId["a"].claimableInputVat).toBe(12)
      expect(byId["b"].claimableInputVat).toBe(12)
      expect(report.summary.claimableInputVat).toBe(24)
    })

    it("treats Input VAT as non-claimable for a non-VAT-registered supplier", async () => {
      store.set(
        "PURCHASE_INVOICE#b#METADATA#b",
        invoice("b", { supplierId: "supp-002" })
      )

      const report = await PurchaseReportService.generate({})

      expect(report.transactions[0].claimableInputVat).toBe(0)
      expect(report.summary.claimableInputVat).toBe(0)
    })
  })

  describe("transaction shape", () => {
    it("maps purchase invoice fields onto the report line", async () => {
      store.set("PURCHASE_INVOICE#a#METADATA#a", invoice("a"))

      const report = await PurchaseReportService.generate({})
      const line = report.transactions[0]

      expect(line.purchaseInvoiceId).toBe("a")
      expect(line.invoiceNumber).toBe("PI-a")
      expect(line.invoiceDate).toBe("2026-08-15")
      expect(line.supplierName).toBe("Acme Suppliers")
      expect(line.status).toBe("POSTED")
      expect(line.totalPurchases).toBe(112)
      expect(line.taxablePurchases).toBe(100)
      expect(line.inputVat).toBe(12)
      expect(line.expandedWithholdingTax).toBe(2)
      expect(line.netPayable).toBe(110)
    })

    it("falls back net payable to totalAmountDue when supplierNetPayable is absent", async () => {
      store.set(
        "PURCHASE_INVOICE#a#METADATA#a",
        invoice("a", { supplierNetPayable: undefined })
      )

      const report = await PurchaseReportService.generate({})
      expect(report.transactions[0].netPayable).toBe(110)
    })
  })
})