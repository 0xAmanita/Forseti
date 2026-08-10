import { describe, it, expect, beforeEach, vi } from "vitest"
import {
  GetCommand,
  PutCommand,
  UpdateCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb"
import type { ContextUser } from "../../types"

type FakeItem = Record<string, unknown>

const store = new Map<string, FakeItem>()

function keyOf(pk: unknown, sk: unknown): string {
  return `${pk}#${sk}`
}

function seed(item: FakeItem & { PK: string; SK: string }): FakeItem {
  store.set(keyOf(item.PK, item.SK), item)
  return item
}

const mockSend = vi.fn(async (command: unknown) => {
  if (command instanceof GetCommand) {
    const key = command.input.Key as { PK?: string; SK?: string }
    return { Item: store.get(keyOf(key.PK, key.SK)) }
  }
  if (command instanceof PutCommand) {
    const item = command.input.Item as FakeItem & { PK: string; SK: string }
    store.set(keyOf(item.PK, item.SK), item)
    return {}
  }
  if (command instanceof UpdateCommand) {
    return { Attributes: {} }
  }
  if (command instanceof TransactWriteCommand) {
    return {}
  }
  if (command instanceof QueryCommand) {
    return { Items: [] }
  }
  if (command instanceof ScanCommand) {
    return { Items: [] }
  }
  return {}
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

vi.mock("../../utils/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock("../audit.service", () => ({
  AuditService: {
    log: vi.fn().mockResolvedValue(undefined),
    logEvent: vi.fn().mockResolvedValue(undefined),
  },
}))

vi.mock("@aws-sdk/client-dynamodb", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@aws-sdk/client-dynamodb")>()
  return { ...actual, DynamoDBClient: vi.fn() }
})

vi.mock("@aws-sdk/lib-dynamodb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/lib-dynamodb")>()
  return {
    ...actual,
    DynamoDBDocumentClient: { from: () => ({ send: mockSend }) },
  }
})

// The guard itself is covered by shared/src/periods/__tests__/guard.test.ts.
// Here we only verify each write path calls it with the right dates/action,
// in the right order, and that a rejection stops the write before it happens.
vi.mock("@ph-tax/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@ph-tax/shared")>()
  return {
    ...actual,
    assertPeriodOpen: vi.fn(),
    assertPeriodsOpen: vi.fn(),
  }
})

const { InvoiceService } = await import("../invoice.service")
const { PurchaseInvoiceService } = await import("../purchase-invoice.service")
const { SupplierPaymentService } = await import("../supplier-payment.service")
const { MemoService } = await import("../memo.service")
const { ArAgingService } = await import("../ar-aging.service")
const { SalesReportService } = await import("../sales-report.service")
const { assertPeriodOpen, assertPeriodsOpen, PeriodLockedError } =
  await import("@ph-tax/shared")

const testUser: ContextUser = {
  userId: "user-1",
  email: "user@example.com",
  groups: ["Encoder"],
  role: "Encoder",
}

function lockedError(period: string, action: string) {
  return new PeriodLockedError({
    period,
    attemptedDate: `${period}-15`,
    action,
  })
}

function seedInvoice(overrides: Partial<FakeItem> = {}): FakeItem {
  return seed({
    PK: "INVOICE#inv-1",
    SK: "INVOICE#inv-1",
    entityType: "INVOICE",
    invoiceId: "inv-1",
    invoiceNumber: "INV-260101-AAAA",
    status: "ISSUED",
    customerName: "Acme Corp",
    customerAddress: "123 Main St",
    customerTin: "123456789",
    lineItems: [
      {
        description: "Widget",
        quantity: 1,
        unitPrice: 100,
        amount: 100,
        vatType: "VATABLE",
      },
    ],
    subtotal: 100,
    vatRate: 0.12,
    vatAmount: 12,
    grandTotal: 112,
    taxableSales: 100,
    zeroRatedSales: 0,
    vatExemptSales: 0,
    outputVat: 12,
    invoiceDate: "2026-01-15",
    dueDate: "2026-01-30",
    version: 1,
    createdBy: "user-1",
    createdAt: "2026-01-15T00:00:00.000Z",
    appliedAmount: 0,
    outstandingAmount: 112,
    paymentStatus: "UNPAID",
    ...overrides,
  })
}

function seedInvoiceForMemo(overrides: Partial<FakeItem> = {}): FakeItem {
  return seed({
    PK: "INVOICE#inv-1",
    SK: "METADATA#inv-1",
    invoiceId: "inv-1",
    invoiceNumber: "INV-260101-AAAA",
    status: "ISSUED",
    customerTin: "123456789",
    customerName: "Acme Corp",
    invoiceDate: "2026-01-15",
    vatRate: 0.12,
    subtotal: 100,
    vatAmount: 12,
    grandTotal: 112,
    ...overrides,
  })
}

function seedPurchaseInvoice(overrides: Partial<FakeItem> = {}): FakeItem {
  return seed({
    PK: "PURCHASE_INVOICE#pi-1",
    SK: "METADATA#pi-1",
    entityType: "PURCHASE_INVOICE",
    purchaseInvoiceId: "pi-1",
    supplierId: "supp-1",
    supplierInvoiceNumber: "SINV-001",
    supplierName: "Acme Supplies",
    supplierTin: "123456789000",
    status: "DRAFT",
    invoiceDate: "2026-01-15",
    dueDate: "2026-01-30",
    lineItems: [
      {
        description: "Paper",
        quantity: 1,
        unitPrice: 100,
        amount: 100,
        vatType: "VATABLE",
        vatAmount: 12,
      },
    ],
    subtotal: 100,
    taxableSales: 100,
    zeroRatedSales: 0,
    vatExemptSales: 0,
    totalVatAmount: 12,
    totalWithholdingTax: 0,
    totalAmountDue: 112,
    version: 1,
    createdBy: "user-1",
    createdAt: "2026-01-15T00:00:00.000Z",
    ...overrides,
  })
}

beforeEach(() => {
  store.clear()
  mockSend.mockClear()
  vi.mocked(assertPeriodOpen).mockReset().mockResolvedValue(undefined)
  vi.mocked(assertPeriodsOpen).mockReset().mockResolvedValue(undefined)
})

describe("Period-lock enforcement (TX-05)", () => {
  describe("InvoiceService.create", () => {
    it("calls assertPeriodOpen with the invoice date before any write", async () => {
      await InvoiceService.create(
        {
          customerName: "Acme Corp",
          customerAddress: "123 Main St",
          customerTin: "123456789",
          lineItems: [{ description: "Widget", quantity: 1, unitPrice: 100 }],
          vatRate: 0.12,
          invoiceDate: "2026-01-15",
          dueDate: "2026-01-30",
        },
        testUser
      )

      expect(assertPeriodOpen).toHaveBeenCalledWith(
        "2026-01-15",
        "create sales invoice"
      )
      const guardOrder = vi.mocked(assertPeriodOpen).mock.invocationCallOrder[0]
      const writeOrder = mockSend.mock.invocationCallOrder[0]
      expect(guardOrder).toBeLessThan(writeOrder)
    })

    it("rejects and never touches DynamoDB when the guard rejects", async () => {
      vi.mocked(assertPeriodOpen).mockRejectedValueOnce(
        lockedError("2026-01", "create sales invoice")
      )

      await expect(
        InvoiceService.create(
          {
            customerName: "Acme Corp",
            customerAddress: "123 Main St",
            customerTin: "123456789",
            lineItems: [{ description: "Widget", quantity: 1, unitPrice: 100 }],
            vatRate: 0.12,
            invoiceDate: "2026-01-15",
            dueDate: "2026-01-30",
          },
          testUser
        )
      ).rejects.toBeInstanceOf(PeriodLockedError)

      expect(mockSend).not.toHaveBeenCalled()
    })
  })

  describe("InvoiceService.update", () => {
    it("passes [existing, undefined] when the body omits invoiceDate", async () => {
      seedInvoice({ status: "DRAFT" })

      await InvoiceService.update(
        "inv-1",
        { notes: "updated" },
        1,
        testUser
      ).catch(() => {})

      expect(assertPeriodsOpen).toHaveBeenCalledWith(
        ["2026-01-15", undefined],
        "update sales invoice"
      )
    })

    it("passes [existing, new] in that order when the invoice is moved", async () => {
      seedInvoice({ status: "DRAFT" })

      await InvoiceService.update(
        "inv-1",
        { invoiceDate: "2026-02-10" },
        1,
        testUser
      ).catch(() => {})

      expect(assertPeriodsOpen).toHaveBeenCalledWith(
        ["2026-01-15", "2026-02-10"],
        "update sales invoice"
      )
    })
  })

  describe("InvoiceService.computeVat", () => {
    it("rejects before issuing an UpdateCommand", async () => {
      seedInvoice({ status: "DRAFT" })
      vi.mocked(assertPeriodOpen).mockRejectedValueOnce(
        lockedError("2026-01", "compute VAT")
      )

      await expect(
        InvoiceService.computeVat("inv-1", 1, testUser)
      ).rejects.toBeInstanceOf(PeriodLockedError)

      expect(mockSend).not.toHaveBeenCalledWith(expect.any(UpdateCommand))
    })
  })

  describe("InvoiceService.issue", () => {
    it("rejects before issuing an UpdateCommand", async () => {
      seedInvoice({ status: "DRAFT" })
      vi.mocked(assertPeriodOpen).mockRejectedValueOnce(
        lockedError("2026-01", "issue sales invoice")
      )

      await expect(
        InvoiceService.issue("inv-1", 1, testUser)
      ).rejects.toBeInstanceOf(PeriodLockedError)

      expect(
        mockSend.mock.calls.some(([cmd]) => cmd instanceof UpdateCommand)
      ).toBe(false)
    })
  })

  describe("InvoiceService.void", () => {
    it("rejects before issuing an UpdateCommand", async () => {
      seedInvoice({ status: "ISSUED" })
      vi.mocked(assertPeriodOpen).mockRejectedValueOnce(
        lockedError("2026-01", "void sales invoice")
      )

      await expect(
        InvoiceService.void("inv-1", "customer request", 1, testUser)
      ).rejects.toBeInstanceOf(PeriodLockedError)

      expect(
        mockSend.mock.calls.some(([cmd]) => cmd instanceof UpdateCommand)
      ).toBe(false)
    })
  })

  describe("InvoiceService.classifyInvoice", () => {
    it("rejects before issuing an UpdateCommand when the invoice exists", async () => {
      seedInvoice({ status: "DRAFT" })
      vi.mocked(assertPeriodOpen).mockRejectedValueOnce(
        lockedError("2026-01", "reclassify sales invoice")
      )

      await expect(
        InvoiceService.classifyInvoice("inv-1", {}, testUser)
      ).rejects.toBeInstanceOf(PeriodLockedError)

      expect(
        mockSend.mock.calls.some(([cmd]) => cmd instanceof UpdateCommand)
      ).toBe(false)
    })
  })

  describe("InvoiceService.recordPayment", () => {
    it("passes both the payment date and the invoice's date", async () => {
      seedInvoice({ status: "ISSUED" })

      await InvoiceService.recordPayment(
        "inv-1",
        { paymentDate: "2026-01-20", amount: 50, paymentMethod: "CASH" },
        testUser
      ).catch(() => {})

      expect(assertPeriodsOpen).toHaveBeenCalledWith(
        ["2026-01-20", "2026-01-15"],
        "record customer payment"
      )
    })
  })

  describe("PurchaseInvoiceService.create", () => {
    it("calls assertPeriodOpen with the invoice date", async () => {
      await PurchaseInvoiceService.create(
        {
          supplierId: "supp-1",
          supplierInvoiceNumber: "SINV-002",
          supplierTin: "123456789000",
          lineItems: [{ description: "Paper", quantity: 1, unitPrice: 100 }],
          invoiceDate: "2026-01-15",
          dueDate: "2026-01-30",
        },
        testUser
      ).catch(() => {})

      expect(assertPeriodOpen).toHaveBeenCalledWith(
        "2026-01-15",
        "create purchase invoice"
      )
    })
  })

  describe("PurchaseInvoiceService.update", () => {
    it("passes [existing, new] dates", async () => {
      seedPurchaseInvoice()

      await PurchaseInvoiceService.update(
        "pi-1",
        { invoiceDate: "2026-02-10" },
        testUser
      ).catch(() => {})

      expect(assertPeriodsOpen).toHaveBeenCalledWith(
        ["2026-01-15", "2026-02-10"],
        "update purchase invoice"
      )
    })
  })

  describe("PurchaseInvoiceService.computeEwt", () => {
    it("rejects before issuing an UpdateCommand", async () => {
      seedPurchaseInvoice()
      vi.mocked(assertPeriodOpen).mockRejectedValueOnce(
        lockedError("2026-01", "compute EWT")
      )

      await expect(
        PurchaseInvoiceService.computeEwt("pi-1", testUser)
      ).rejects.toBeInstanceOf(PeriodLockedError)

      expect(
        mockSend.mock.calls.some(([cmd]) => cmd instanceof UpdateCommand)
      ).toBe(false)
    })
  })

  describe("PurchaseInvoiceService.validateVat", () => {
    it("rejects before issuing an UpdateCommand", async () => {
      seedPurchaseInvoice()
      vi.mocked(assertPeriodOpen).mockRejectedValueOnce(
        lockedError("2026-01", "validate input VAT")
      )

      await expect(
        PurchaseInvoiceService.validateVat("pi-1", testUser)
      ).rejects.toBeInstanceOf(PeriodLockedError)

      expect(
        mockSend.mock.calls.some(([cmd]) => cmd instanceof UpdateCommand)
      ).toBe(false)
    })
  })

  describe("SupplierPaymentService.recordPayment", () => {
    it("passes both the payment date and the purchase invoice's date", async () => {
      seedPurchaseInvoice({ status: "POSTED" })

      await SupplierPaymentService.recordPayment(
        "pi-1",
        {
          paymentDate: "2026-01-20",
          amount: 50,
          paymentMethod: "BANK_TRANSFER",
        },
        "user-1",
        "user1@company.com",
        "Accountant"
      ).catch(() => {})

      expect(assertPeriodsOpen).toHaveBeenCalledWith(
        ["2026-01-20", "2026-01-15"],
        "record supplier payment"
      )
    })
  })

  describe("MemoService.createCreditMemo", () => {
    it("passes the issued date and the original invoice's date", async () => {
      seedInvoiceForMemo()

      await MemoService.createCreditMemo(
        {
          originalInvoiceId: "inv-1",
          adjustedBaseAmount: 10,
          reasonCode: "SALES_RETURN",
          reasonDescription: "Damaged item returned",
          issuedDate: "2026-01-20",
        },
        "user-1",
        "user1@company.com",
        "Accountant"
      ).catch(() => {})

      expect(assertPeriodsOpen).toHaveBeenCalledWith(
        ["2026-01-20", "2026-01-15"],
        "create credit memo"
      )
    })
  })

  describe("MemoService.createDebitMemo", () => {
    it("passes the issued date and the original invoice's date", async () => {
      seedInvoiceForMemo()

      await MemoService.createDebitMemo(
        {
          originalInvoiceId: "inv-1",
          adjustedBaseAmount: 10,
          reasonCode: "UNDERBILLING",
          reasonDescription: "Additional charges apply",
          issuedDate: "2026-01-20",
        },
        "user-1",
        "user1@company.com",
        "Accountant"
      ).catch(() => {})

      expect(assertPeriodsOpen).toHaveBeenCalledWith(
        ["2026-01-20", "2026-01-15"],
        "create debit memo"
      )
    })
  })

  describe("Read-only paths never call the guard", () => {
    it("InvoiceService.getById / list never call the guard", async () => {
      seedInvoice()

      await InvoiceService.getById("inv-1")
      await InvoiceService.list({})

      expect(assertPeriodOpen).not.toHaveBeenCalled()
      expect(assertPeriodsOpen).not.toHaveBeenCalled()
    })

    it("InvoiceService.validate never calls the guard", async () => {
      seedInvoice()

      await InvoiceService.validate("inv-1")

      expect(assertPeriodOpen).not.toHaveBeenCalled()
      expect(assertPeriodsOpen).not.toHaveBeenCalled()
    })

    it("SalesReportService and ArAgingService never call the guard", async () => {
      await SalesReportService.generate({})
      await ArAgingService.generateReport({})

      expect(assertPeriodOpen).not.toHaveBeenCalled()
      expect(assertPeriodsOpen).not.toHaveBeenCalled()
    })
  })
})
