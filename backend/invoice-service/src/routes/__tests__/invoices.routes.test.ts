import { describe, it, expect, vi, beforeEach } from "vitest"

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
    computeVat: vi.fn(),
    issue: vi.fn(),
    update: vi.fn(),
  },
}))

vi.mock("../../services/audit.service", () => ({
  AuditService: {
    logInvoiceComputed: vi.fn(),
    logInvoiceIssued: vi.fn(),
    logInvoiceUpdated: vi.fn(),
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
  status: "DRAFT",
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
}

beforeEach(() => {
  mockVerify.mockReset()
  vi.mocked(InvoiceService.getById).mockReset()
  vi.mocked(InvoiceService.computeVat).mockReset()
  vi.mocked(InvoiceService.issue).mockReset()
  vi.mocked(InvoiceService.update).mockReset()
  vi.mocked(AuditService.logInvoiceComputed).mockReset()
  vi.mocked(AuditService.logInvoiceIssued).mockReset()
  vi.mocked(AuditService.logInvoiceUpdated).mockReset()
})

describe("POST /sales-invoices/:invoiceId/compute", () => {
  it("returns 200 with the full response envelope on success", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    const computed = {
      ...baseInvoice,
      version: 2,
      computedAt: "2024-07-02T00:00:00.000Z",
      computedBy: "user-1",
    }
    vi.mocked(InvoiceService.computeVat).mockResolvedValue(computed)

    const res = await app.request("/sales-invoices/invoice-1/compute", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toEqual({ success: true, data: computed })
    expect(InvoiceService.computeVat).toHaveBeenCalledWith(
      "invoice-1",
      1,
      expect.objectContaining({ userId: "user-1", email: "user@example.com" })
    )
    expect(AuditService.logInvoiceComputed).toHaveBeenCalledWith(
      "invoice-1",
      computed.outputVat,
      computed.grandTotal,
      "user-1",
      "user@example.com"
    )
  })

  it("returns 401 without an Authorization header", async () => {
    const res = await app.request("/sales-invoices/invoice-1/compute", {
      method: "POST",
      headers: { "If-Match": "1" },
    })

    expect(res.status).toBe(401)
    expect(InvoiceService.computeVat).not.toHaveBeenCalled()
  })

  it("returns 400 when the If-Match header is missing", async () => {
    authAs("Encoder")

    const res = await app.request("/sales-invoices/invoice-1/compute", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
    expect(InvoiceService.getById).not.toHaveBeenCalled()
  })

  it("returns 400 when the If-Match header is not a valid positive integer", async () => {
    authAs("Encoder")

    const res = await app.request("/sales-invoices/invoice-1/compute", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "not-a-number" },
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
  })

  it("returns 404 when the invoice does not exist", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(null)

    const res = await app.request("/sales-invoices/unknown-id/compute", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(404)
    const json = await res.json()
    expect(json.code).toBe("NOT_FOUND")
    expect(InvoiceService.computeVat).not.toHaveBeenCalled()
  })

  it("returns 422 UNPROCESSABLE_ENTITY when the invoice is not DRAFT", async () => {
    authAs("Encoder")
    const { AppError, ErrorCode } = await import("../../types")
    vi.mocked(InvoiceService.getById).mockResolvedValue({
      ...baseInvoice,
      status: "ISSUED",
    })
    vi.mocked(InvoiceService.computeVat).mockRejectedValue(
      new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "Cannot compute VAT for a non-draft invoice"
      )
    )

    const res = await app.request("/sales-invoices/invoice-1/compute", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("UNPROCESSABLE_ENTITY")
    expect(AuditService.logInvoiceComputed).not.toHaveBeenCalled()
  })

  it("returns 422 UNPROCESSABLE_ENTITY when the invoice has no line items", async () => {
    authAs("Encoder")
    const { AppError, ErrorCode } = await import("../../types")
    vi.mocked(InvoiceService.getById).mockResolvedValue({
      ...baseInvoice,
      lineItems: [],
    })
    vi.mocked(InvoiceService.computeVat).mockRejectedValue(
      new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "At least one line item is required to compute VAT"
      )
    )

    const res = await app.request("/sales-invoices/invoice-1/compute", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("UNPROCESSABLE_ENTITY")
  })

  it("returns 422 TAX_RATE_NOT_CONFIGURED when no VAT rate covers the invoice date", async () => {
    authAs("Encoder")
    const { AppError, ErrorCode } = await import("../../types")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    vi.mocked(InvoiceService.computeVat).mockRejectedValue(
      new AppError(
        422,
        ErrorCode.TAX_RATE_NOT_CONFIGURED,
        "No VAT rate is configured for invoice date 2024-07-01"
      )
    )

    const res = await app.request("/sales-invoices/invoice-1/compute", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("TAX_RATE_NOT_CONFIGURED")
  })

  it("returns 409 CONFLICT on a stale version (optimistic lock failure)", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    vi.mocked(InvoiceService.computeVat).mockResolvedValue(null)

    const res = await app.request("/sales-invoices/invoice-1/compute", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(409)
    const json = await res.json()
    expect(json.code).toBe("CONFLICT")
    expect(AuditService.logInvoiceComputed).not.toHaveBeenCalled()
  })
})

describe("POST /sales-invoices/:invoiceId/issue", () => {
  it("returns 200 with the full response envelope on success", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    const issued = {
      ...baseInvoice,
      status: "ISSUED",
      version: 2,
      issuedAt: "2024-07-02T00:00:00.000Z",
      issuedBy: "user-1",
    }
    vi.mocked(InvoiceService.issue).mockResolvedValue(issued)

    const res = await app.request("/sales-invoices/invoice-1/issue", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toEqual({ success: true, data: issued })
    expect(InvoiceService.issue).toHaveBeenCalledWith(
      "invoice-1",
      1,
      expect.objectContaining({ userId: "user-1", email: "user@example.com" })
    )
    expect(AuditService.logInvoiceIssued).toHaveBeenCalledWith(
      "invoice-1",
      issued.invoiceNumber,
      "user-1",
      "user@example.com"
    )
  })

  it("returns 401 without an Authorization header", async () => {
    const res = await app.request("/sales-invoices/invoice-1/issue", {
      method: "POST",
      headers: { "If-Match": "1" },
    })

    expect(res.status).toBe(401)
    expect(InvoiceService.issue).not.toHaveBeenCalled()
  })

  it("returns 400 when the If-Match header is missing", async () => {
    authAs("Encoder")

    const res = await app.request("/sales-invoices/invoice-1/issue", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
    expect(InvoiceService.getById).not.toHaveBeenCalled()
  })

  it("returns 400 when the If-Match header is not a valid positive integer", async () => {
    authAs("Encoder")

    const res = await app.request("/sales-invoices/invoice-1/issue", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "not-a-number" },
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
  })

  it("returns 404 when the invoice does not exist", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(null)

    const res = await app.request("/sales-invoices/unknown-id/issue", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(404)
    const json = await res.json()
    expect(json.code).toBe("NOT_FOUND")
    expect(InvoiceService.issue).not.toHaveBeenCalled()
  })

  it("returns 422 UNPROCESSABLE_ENTITY when the invoice is not DRAFT", async () => {
    authAs("Encoder")
    const { AppError, ErrorCode } = await import("../../types")
    vi.mocked(InvoiceService.getById).mockResolvedValue({
      ...baseInvoice,
      status: "ISSUED",
    })
    vi.mocked(InvoiceService.issue).mockRejectedValue(
      new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "Cannot issue invoice in ISSUED status; only DRAFT invoices can be issued"
      )
    )

    const res = await app.request("/sales-invoices/invoice-1/issue", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("UNPROCESSABLE_ENTITY")
    expect(AuditService.logInvoiceIssued).not.toHaveBeenCalled()
  })

  it("returns 422 with the validation errors payload when validation fails", async () => {
    authAs("Encoder")
    const { AppError, ErrorCode } = await import("../../types")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    vi.mocked(InvoiceService.issue).mockRejectedValue(
      new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "Cannot issue invoice: validation failed",
        {
          errors: [
            { field: "seller", message: "Seller profile is not configured" },
          ],
        }
      )
    )

    const res = await app.request("/sales-invoices/invoice-1/issue", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("UNPROCESSABLE_ENTITY")
    expect(json.details.errors).toEqual([
      expect.objectContaining({ field: "seller" }),
    ])
    expect(AuditService.logInvoiceIssued).not.toHaveBeenCalled()
  })

  it("returns 409 CONFLICT on a stale version (optimistic lock failure)", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    vi.mocked(InvoiceService.issue).mockResolvedValue(null)

    const res = await app.request("/sales-invoices/invoice-1/issue", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(409)
    const json = await res.json()
    expect(json.code).toBe("CONFLICT")
    expect(AuditService.logInvoiceIssued).not.toHaveBeenCalled()
  })
})

describe("PATCH /sales-invoices/:invoiceId (edit-lock)", () => {
  it("returns 422 when the invoice is ISSUED", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue({
      ...baseInvoice,
      status: "ISSUED",
    })

    const res = await app.request("/sales-invoices/invoice-1", {
      method: "PATCH",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ customerName: "Should Be Rejected" }),
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("UNPROCESSABLE_ENTITY")
    expect(json.error).toBe("Cannot edit invoice in ISSUED status")
    expect(InvoiceService.update).not.toHaveBeenCalled()
  })
})
