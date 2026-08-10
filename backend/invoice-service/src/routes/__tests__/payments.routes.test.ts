import { describe, it, expect, vi, beforeEach } from "vitest"
import { PeriodLockedError } from "@ph-tax/shared"

const mockVerify = vi.hoisted(() => vi.fn())
vi.mock("aws-jwt-verify", () => ({
  CognitoJwtVerifier: {
    create: vi.fn(() => ({ verify: mockVerify })),
  },
}))

vi.mock("../../utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "APP_TABLE") return "ph-tax-table"
      if (key === "USER_POOL_ID") return "mock-pool-id"
      if (key === "CLIENT_ID") return "mock-client-id"
      if (key === "TZ") return "Asia/Manila"
      return ""
    }),
    isDevelopment: () => true,
  },
}))

vi.mock("../../utils/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
  },
}))

vi.mock("../../services/invoice.service", () => ({
  InvoiceService: {
    getById: vi.fn(),
    recordPayment: vi.fn(),
    listPayments: vi.fn(),
  },
}))

vi.mock("../../services/audit.service", () => ({
  AuditService: {
    logPaymentRecorded: vi.fn(),
  },
}))

const { default: app } = await import("../../app")
const { InvoiceService } = await import("../../services/invoice.service")
const { AuditService } = await import("../../services/audit.service")

function authAs(role: string) {
  mockVerify.mockResolvedValue({
    sub: "user-1",
    email: "user@example.com",
    "cognito:groups": [role],
  })
}

const baseInvoice = {
  invoiceId: "invoice-1",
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
  invoiceDate: "2024-07-01",
  dueDate: "2024-07-15",
  version: 1,
  createdBy: "user-1",
  createdAt: "2024-07-01T00:00:00.000Z",
  appliedAmount: 0,
  outstandingAmount: 112,
  paymentStatus: "UNPAID",
}

const basePayment = {
  paymentId: "payment-1",
  invoiceId: "invoice-1",
  paymentDate: "2024-07-10",
  amount: 50,
  appliedAmount: 50,
  ewtAmount: 0,
  paymentMethod: "BANK_TRANSFER",
  referenceNumber: "PAY-001",
  createdBy: "user-1",
  createdAt: "2024-07-10T00:00:00.000Z",
}

beforeEach(() => {
  mockVerify.mockReset()
  vi.mocked(InvoiceService.getById).mockReset()
  vi.mocked(InvoiceService.recordPayment).mockReset()
  vi.mocked(InvoiceService.listPayments).mockReset()
  vi.mocked(AuditService.logPaymentRecorded).mockReset()
})

describe("POST /sales-invoices/:invoiceId/payments", () => {
  it("returns 201 with the payment and updated invoice on success", async () => {
    authAs("Accountant")
    vi.mocked(InvoiceService.recordPayment).mockResolvedValue({
      payment: basePayment,
      invoice: {
        ...baseInvoice,
        appliedAmount: 50,
        outstandingAmount: 62,
        paymentStatus: "PARTIALLY_PAID",
        version: 2,
      },
    })

    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        paymentDate: "2024-07-10",
        amount: 50,
        paymentMethod: "BANK_TRANSFER",
        referenceNumber: "PAY-001",
      }),
    })

    expect(res.status).toBe(201)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.data.payment.paymentId).toBe("payment-1")
    expect(json.data.invoice.paymentStatus).toBe("PARTIALLY_PAID")
    expect(InvoiceService.recordPayment).toHaveBeenCalledWith(
      "invoice-1",
      expect.objectContaining({ amount: 50, paymentMethod: "BANK_TRANSFER" }),
      expect.objectContaining({ userId: "user-1", email: "user@example.com" })
    )
    expect(AuditService.logPaymentRecorded).toHaveBeenCalledWith(
      "payment-1",
      "invoice-1",
      50,
      0,
      "user-1",
      "user@example.com"
    )
  })

  it("returns 401 without an Authorization header", async () => {
    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paymentDate: "2024-07-10",
        amount: 50,
        paymentMethod: "CASH",
      }),
    })

    expect(res.status).toBe(401)
    expect(InvoiceService.recordPayment).not.toHaveBeenCalled()
  })

  it("returns 400 when required fields are missing", async () => {
    authAs("Accountant")

    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({ paymentDate: "2024-07-10" }),
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
    expect(InvoiceService.recordPayment).not.toHaveBeenCalled()
  })

  it("returns 400 for a zero or negative payment amount", async () => {
    authAs("Accountant")

    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        paymentDate: "2024-07-10",
        amount: 0,
        paymentMethod: "CASH",
      }),
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
    expect(InvoiceService.recordPayment).not.toHaveBeenCalled()
  })

  it("returns 400 for an invalid payment method", async () => {
    authAs("Accountant")

    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        paymentDate: "2024-07-10",
        amount: 50,
        paymentMethod: "PAYPAL",
      }),
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
  })

  it("returns 404 when the invoice does not exist", async () => {
    authAs("Accountant")
    const { AppError, ErrorCode } = await import("../../types")
    vi.mocked(InvoiceService.recordPayment).mockRejectedValue(
      new AppError(404, ErrorCode.NOT_FOUND, "Invoice not found")
    )

    const res = await app.request("/sales-invoices/unknown/payments", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        paymentDate: "2024-07-10",
        amount: 50,
        paymentMethod: "CASH",
      }),
    })

    expect(res.status).toBe(404)
    const json = await res.json()
    expect(json.code).toBe("NOT_FOUND")
  })

  it("returns 422 when the payment exceeds the outstanding balance", async () => {
    authAs("Accountant")
    const { AppError, ErrorCode } = await import("../../types")
    vi.mocked(InvoiceService.recordPayment).mockRejectedValue(
      new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "Payment exceeds the outstanding balance of 62.00"
      )
    )

    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        paymentDate: "2024-07-10",
        amount: 500,
        paymentMethod: "CASH",
      }),
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("UNPROCESSABLE_ENTITY")
    expect(AuditService.logPaymentRecorded).not.toHaveBeenCalled()
  })

  it("returns 409 on an optimistic lock conflict", async () => {
    authAs("Accountant")
    vi.mocked(InvoiceService.recordPayment).mockResolvedValue(null)

    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        paymentDate: "2024-07-10",
        amount: 50,
        paymentMethod: "CASH",
      }),
    })

    expect(res.status).toBe(409)
    const json = await res.json()
    expect(json.code).toBe("CONFLICT")
    expect(AuditService.logPaymentRecorded).not.toHaveBeenCalled()
  })

  it("returns 423 when the invoice's period is locked", async () => {
    authAs("Accountant")
    vi.mocked(InvoiceService.recordPayment).mockRejectedValue(
      new PeriodLockedError({
        period: "2024-07",
        attemptedDate: "2024-07-10",
        action: "record customer payment",
      })
    )

    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({
        paymentDate: "2024-07-10",
        amount: 50,
        paymentMethod: "CASH",
      }),
    })

    expect(res.status).toBe(423)
    const json = await res.json()
    expect(json.code).toBe("PERIOD_LOCKED")
    expect(json.details.period).toBe("2024-07")
  })
})

describe("GET /sales-invoices/:invoiceId/payments", () => {
  it("returns the payment history for the invoice", async () => {
    authAs("ReadOnly")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    vi.mocked(InvoiceService.listPayments).mockResolvedValue([basePayment])

    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "GET",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.data.payments).toHaveLength(1)
    expect(json.data.payments[0].paymentId).toBe("payment-1")
    expect(InvoiceService.listPayments).toHaveBeenCalledWith("invoice-1")
  })

  it("returns an empty list when the invoice has no collections", async () => {
    authAs("ReadOnly")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    vi.mocked(InvoiceService.listPayments).mockResolvedValue([])

    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "GET",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.data.payments).toEqual([])
  })

  it("returns 404 when the invoice does not exist", async () => {
    authAs("ReadOnly")
    vi.mocked(InvoiceService.getById).mockResolvedValue(null)

    const res = await app.request("/sales-invoices/unknown/payments", {
      method: "GET",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(404)
    const json = await res.json()
    expect(json.code).toBe("NOT_FOUND")
    expect(InvoiceService.listPayments).not.toHaveBeenCalled()
  })

  it("returns 401 without an Authorization header", async () => {
    const res = await app.request("/sales-invoices/invoice-1/payments", {
      method: "GET",
    })

    expect(res.status).toBe(401)
    expect(InvoiceService.listPayments).not.toHaveBeenCalled()
  })
})
