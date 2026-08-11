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
    computeVat: vi.fn(),
    issue: vi.fn(),
    void: vi.fn(),
    update: vi.fn(),
  },
}))

vi.mock("../../services/audit.service", () => ({
  AuditService: {
    logInvoiceComputed: vi.fn(),
    logInvoiceIssued: vi.fn(),
    logInvoiceVoided: vi.fn(),
    logInvoiceUpdated: vi.fn(),
    logInvoicePdfGenerated: vi.fn(),
  },
}))

vi.mock("../../services/company-profile.service", () => ({
  CompanyProfileService: {
    getActive: vi.fn(),
  },
}))

vi.mock("../../services/pdf-generation.service", () => ({
  PdfGenerationService: {
    generate: vi.fn(),
  },
}))

vi.mock("../../services/pdf-storage.service", () => ({
  PdfStorageService: {
    getCachedVersions: vi.fn(),
    putGeneratedPdf: vi.fn(),
    createPresignedDownloadUrl: vi.fn(),
  },
}))

const { default: app } = await import("../../app")
const { InvoiceService } = await import("../../services/invoice.service")
const { AuditService } = await import("../../services/audit.service")
const { CompanyProfileService } =
  await import("../../services/company-profile.service")
const { PdfGenerationService } =
  await import("../../services/pdf-generation.service")
const { PdfStorageService } = await import("../../services/pdf-storage.service")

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
  vi.mocked(InvoiceService.void).mockReset()
  vi.mocked(InvoiceService.update).mockReset()
  vi.mocked(AuditService.logInvoiceComputed).mockReset()
  vi.mocked(AuditService.logInvoiceIssued).mockReset()
  vi.mocked(AuditService.logInvoiceVoided).mockReset()
  vi.mocked(AuditService.logInvoiceUpdated).mockReset()
  vi.mocked(AuditService.logInvoicePdfGenerated).mockReset()
  vi.mocked(CompanyProfileService.getActive).mockReset()
  vi.mocked(PdfGenerationService.generate).mockReset()
  vi.mocked(PdfStorageService.getCachedVersions).mockReset()
  vi.mocked(PdfStorageService.putGeneratedPdf).mockReset()
  vi.mocked(PdfStorageService.createPresignedDownloadUrl).mockReset()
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

  it("returns 423 when the invoice's period is locked", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    vi.mocked(InvoiceService.computeVat).mockRejectedValue(
      new PeriodLockedError({
        period: "2026-01",
        attemptedDate: "2026-01-15",
        action: "compute VAT",
      })
    )

    const res = await app.request("/sales-invoices/invoice-1/compute", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(423)
    const json = await res.json()
    expect(json.code).toBe("PERIOD_LOCKED")
    expect(json.details.period).toBe("2026-01")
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
      expect.objectContaining({ userId: "user-1", email: "user@example.com" }),
      undefined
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

  it("returns 423 when the invoice's period is locked", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    vi.mocked(InvoiceService.issue).mockRejectedValue(
      new PeriodLockedError({
        period: "2026-01",
        attemptedDate: "2026-01-15",
        action: "issue sales invoice",
      })
    )

    const res = await app.request("/sales-invoices/invoice-1/issue", {
      method: "POST",
      headers: { Authorization: "Bearer token", "If-Match": "1" },
    })

    expect(res.status).toBe(423)
    const json = await res.json()
    expect(json.code).toBe("PERIOD_LOCKED")
    expect(json.details.period).toBe("2026-01")
  })
})

describe("POST /sales-invoices/:invoiceId/void", () => {
  const issuedInvoice = {
    ...baseInvoice,
    status: "ISSUED",
    issuedAt: "2024-07-02T00:00:00.000Z",
    issuedBy: "user-1",
  }

  it("returns 200 with the full response envelope on success", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(issuedInvoice)
    const voided = {
      ...issuedInvoice,
      status: "VOID",
      version: 2,
      voidReason: "Duplicate billing",
      voidedAt: "2024-07-03T00:00:00.000Z",
      voidedBy: "user-1",
    }
    vi.mocked(InvoiceService.void).mockResolvedValue(voided)

    const res = await app.request("/sales-invoices/invoice-1/void", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Duplicate billing" }),
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toEqual({ success: true, data: voided })
    expect(InvoiceService.void).toHaveBeenCalledWith(
      "invoice-1",
      "Duplicate billing",
      1,
      expect.objectContaining({ userId: "user-1", email: "user@example.com" })
    )
    expect(AuditService.logInvoiceVoided).toHaveBeenCalledWith(
      "invoice-1",
      "Duplicate billing",
      "user-1",
      "user@example.com"
    )
  })

  it("returns 401 without an Authorization header", async () => {
    const res = await app.request("/sales-invoices/invoice-1/void", {
      method: "POST",
      headers: {
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Duplicate billing" }),
    })

    expect(res.status).toBe(401)
    expect(InvoiceService.void).not.toHaveBeenCalled()
  })

  it("returns 400 when the If-Match header is missing", async () => {
    authAs("Encoder")

    const res = await app.request("/sales-invoices/invoice-1/void", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Duplicate billing" }),
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
    expect(InvoiceService.getById).not.toHaveBeenCalled()
  })

  it("returns 400 when the If-Match header is not a valid positive integer", async () => {
    authAs("Encoder")

    const res = await app.request("/sales-invoices/invoice-1/void", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "not-a-number",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Duplicate billing" }),
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
  })

  it("returns 400 when reason is missing", async () => {
    authAs("Encoder")

    const res = await app.request("/sales-invoices/invoice-1/void", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
    expect(InvoiceService.void).not.toHaveBeenCalled()
  })

  it("returns 400 when reason is blank", async () => {
    authAs("Encoder")

    const res = await app.request("/sales-invoices/invoice-1/void", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "   " }),
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
    expect(InvoiceService.void).not.toHaveBeenCalled()
  })

  it("returns 404 when the invoice does not exist", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(null)

    const res = await app.request("/sales-invoices/unknown-id/void", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Duplicate billing" }),
    })

    expect(res.status).toBe(404)
    const json = await res.json()
    expect(json.code).toBe("NOT_FOUND")
    expect(InvoiceService.void).not.toHaveBeenCalled()
  })

  it("returns 422 UNPROCESSABLE_ENTITY when voiding a DRAFT invoice", async () => {
    authAs("Encoder")
    const { AppError, ErrorCode } = await import("../../types")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    vi.mocked(InvoiceService.void).mockRejectedValue(
      new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "Cannot void invoice in DRAFT status; only ISSUED invoices can be voided"
      )
    )

    const res = await app.request("/sales-invoices/invoice-1/void", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Duplicate billing" }),
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("UNPROCESSABLE_ENTITY")
    expect(AuditService.logInvoiceVoided).not.toHaveBeenCalled()
  })

  it("returns 422 UNPROCESSABLE_ENTITY when voiding an already-VOID invoice", async () => {
    authAs("Encoder")
    const { AppError, ErrorCode } = await import("../../types")
    vi.mocked(InvoiceService.getById).mockResolvedValue({
      ...issuedInvoice,
      status: "VOID",
    })
    vi.mocked(InvoiceService.void).mockRejectedValue(
      new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "Cannot void invoice in VOID status; only ISSUED invoices can be voided"
      )
    )

    const res = await app.request("/sales-invoices/invoice-1/void", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Duplicate billing" }),
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("UNPROCESSABLE_ENTITY")
    expect(AuditService.logInvoiceVoided).not.toHaveBeenCalled()
  })

  it("returns 409 CONFLICT on a stale version (optimistic lock failure)", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(issuedInvoice)
    vi.mocked(InvoiceService.void).mockResolvedValue(null)

    const res = await app.request("/sales-invoices/invoice-1/void", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Duplicate billing" }),
    })

    expect(res.status).toBe(409)
    const json = await res.json()
    expect(json.code).toBe("CONFLICT")
    expect(AuditService.logInvoiceVoided).not.toHaveBeenCalled()
  })

  it("returns 423 when the invoice's period is locked", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(issuedInvoice)
    vi.mocked(InvoiceService.void).mockRejectedValue(
      new PeriodLockedError({
        period: "2024-07",
        attemptedDate: "2024-07-01",
        action: "void sales invoice",
      })
    )

    const res = await app.request("/sales-invoices/invoice-1/void", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ reason: "Duplicate billing" }),
    })

    expect(res.status).toBe(423)
    const json = await res.json()
    expect(json.code).toBe("PERIOD_LOCKED")
    expect(json.details.period).toBe("2024-07")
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

  it("returns 422 when the invoice is VOID", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue({
      ...baseInvoice,
      status: "VOID",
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
    expect(json.error).toBe("Cannot edit invoice in VOID status")
    expect(InvoiceService.update).not.toHaveBeenCalled()
  })

  it("returns 423 when the invoice's period is locked", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)
    vi.mocked(InvoiceService.update).mockRejectedValue(
      new PeriodLockedError({
        period: "2024-07",
        attemptedDate: "2024-07-01",
        action: "update sales invoice",
      })
    )

    const res = await app.request("/sales-invoices/invoice-1", {
      method: "PATCH",
      headers: {
        Authorization: "Bearer token",
        "If-Match": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ customerName: "New Name" }),
    })

    expect(res.status).toBe(423)
    const json = await res.json()
    expect(json.code).toBe("PERIOD_LOCKED")
    expect(json.details.period).toBe("2024-07")
  })
})

describe("GET /sales-invoices/:invoiceId/pdf", () => {
  const pdfIssuedInvoice = {
    ...baseInvoice,
    status: "ISSUED",
    version: 2,
    issuedAt: "2024-07-02T00:00:00.000Z",
    issuedBy: "user-1",
  }

  const companyProfile = {
    registeredName: "Acme Trading Inc.",
    tin: "123-456-789-000",
    rdoCode: "044",
    registeredAddress: "123 Rizal St, Makati City",
    lineOfBusiness: "Retail",
    taxType: "VAT" as const,
    version: 1,
  }

  const presignedDownload = {
    downloadUrl: "https://example.com/presigned",
    expiresAt: "2024-07-02T00:05:00.000Z",
  }

  it("returns 200 with a downloadUrl on a cache miss, regenerating and storing the PDF", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(pdfIssuedInvoice)
    vi.mocked(CompanyProfileService.getActive).mockResolvedValue(companyProfile)
    vi.mocked(PdfStorageService.getCachedVersions).mockResolvedValue({
      invoiceVersion: null,
      profileVersion: null,
    })
    vi.mocked(PdfGenerationService.generate).mockResolvedValue(
      new Uint8Array([1, 2, 3])
    )
    vi.mocked(PdfStorageService.createPresignedDownloadUrl).mockResolvedValue(
      presignedDownload
    )

    const res = await app.request("/sales-invoices/invoice-1/pdf", {
      method: "GET",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toEqual({
      success: true,
      data: {
        invoiceId: "invoice-1",
        invoiceNumber: pdfIssuedInvoice.invoiceNumber,
        fileName: `${pdfIssuedInvoice.invoiceNumber}.pdf`,
        downloadUrl: presignedDownload.downloadUrl,
        expiresAt: presignedDownload.expiresAt,
      },
    })
    expect(PdfGenerationService.generate).toHaveBeenCalledWith({
      invoice: pdfIssuedInvoice,
      company: companyProfile,
    })
    expect(PdfStorageService.putGeneratedPdf).toHaveBeenCalledWith(
      "invoice-1",
      expect.any(Uint8Array),
      pdfIssuedInvoice.version,
      companyProfile.version
    )
    expect(AuditService.logInvoicePdfGenerated).toHaveBeenCalledWith(
      "invoice-1",
      pdfIssuedInvoice.invoiceNumber,
      "user-1",
      "user@example.com"
    )
  })

  it("returns 200 without regenerating on a cache hit (version matches)", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(pdfIssuedInvoice)
    vi.mocked(CompanyProfileService.getActive).mockResolvedValue(companyProfile)
    vi.mocked(PdfStorageService.getCachedVersions).mockResolvedValue({
      invoiceVersion: pdfIssuedInvoice.version,
      profileVersion: companyProfile.version,
    })
    vi.mocked(PdfStorageService.createPresignedDownloadUrl).mockResolvedValue(
      presignedDownload
    )

    const res = await app.request("/sales-invoices/invoice-1/pdf", {
      method: "GET",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.data.downloadUrl).toBe(presignedDownload.downloadUrl)
    expect(PdfGenerationService.generate).not.toHaveBeenCalled()
    expect(PdfStorageService.putGeneratedPdf).not.toHaveBeenCalled()
    expect(PdfStorageService.createPresignedDownloadUrl).toHaveBeenCalledWith(
      "invoice-1",
      `${pdfIssuedInvoice.invoiceNumber}.pdf`
    )
  })

  it("regenerates the PDF when the company profile version changed even if the invoice version matches", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(pdfIssuedInvoice)
    vi.mocked(CompanyProfileService.getActive).mockResolvedValue({
      ...companyProfile,
      version: 2,
    })
    vi.mocked(PdfStorageService.getCachedVersions).mockResolvedValue({
      invoiceVersion: pdfIssuedInvoice.version,
      profileVersion: 1,
    })
    vi.mocked(PdfGenerationService.generate).mockResolvedValue(
      new Uint8Array([1, 2, 3])
    )
    vi.mocked(PdfStorageService.createPresignedDownloadUrl).mockResolvedValue(
      presignedDownload
    )

    const res = await app.request("/sales-invoices/invoice-1/pdf", {
      method: "GET",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(200)
    expect(PdfGenerationService.generate).toHaveBeenCalledTimes(1)
    expect(PdfStorageService.putGeneratedPdf).toHaveBeenCalledWith(
      "invoice-1",
      expect.any(Uint8Array),
      pdfIssuedInvoice.version,
      2
    )
  })

  it("returns 404 when the invoice does not exist", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(null)

    const res = await app.request("/sales-invoices/unknown-id/pdf", {
      method: "GET",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(404)
    const json = await res.json()
    expect(json.code).toBe("NOT_FOUND")
    expect(CompanyProfileService.getActive).not.toHaveBeenCalled()
  })

  it("returns 422 INVOICE_NOT_ISSUED for a DRAFT invoice", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(baseInvoice)

    const res = await app.request("/sales-invoices/invoice-1/pdf", {
      method: "GET",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("INVOICE_NOT_ISSUED")
    expect(CompanyProfileService.getActive).not.toHaveBeenCalled()
  })

  it("returns 422 COMPANY_PROFILE_NOT_CONFIGURED when no profile exists", async () => {
    authAs("Encoder")
    vi.mocked(InvoiceService.getById).mockResolvedValue(pdfIssuedInvoice)
    vi.mocked(CompanyProfileService.getActive).mockResolvedValue(null)

    const res = await app.request("/sales-invoices/invoice-1/pdf", {
      method: "GET",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(422)
    const json = await res.json()
    expect(json.code).toBe("COMPANY_PROFILE_NOT_CONFIGURED")
    expect(PdfStorageService.getCachedVersions).not.toHaveBeenCalled()
  })

  it("returns 401 without an Authorization header", async () => {
    const res = await app.request("/sales-invoices/invoice-1/pdf", {
      method: "GET",
    })

    expect(res.status).toBe(401)
    expect(InvoiceService.getById).not.toHaveBeenCalled()
  })

  it("returns 403 for a user whose role maps to no known permissions", async () => {
    authAs("SomeUnrecognizedGroup")

    const res = await app.request("/sales-invoices/invoice-1/pdf", {
      method: "GET",
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(403)
    const json = await res.json()
    expect(json.code).toBe("FORBIDDEN")
    expect(InvoiceService.getById).not.toHaveBeenCalled()
  })
})
