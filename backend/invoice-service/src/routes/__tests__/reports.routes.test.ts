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

vi.mock("../../services/ar-aging.service", () => ({
  ArAgingService: {
    generateReport: vi.fn(),
  },
}))

const { default: app } = await import("../../app")
const { ArAgingService } = await import("../../services/ar-aging.service")

function authAs(role: string) {
  mockVerify.mockResolvedValue({
    sub: "user-1",
    email: "user@example.com",
    "cognito:groups": [role],
  })
}

const baseReport = {
  asOfDate: "2026-08-06",
  generatedAt: "2026-08-06T00:00:00.000Z",
  totalOutstanding: 112,
  totalInvoiceCount: 1,
  buckets: [
    { key: "current", label: "Current", count: 1, totalOutstanding: 112 },
    { key: "days1To30", label: "1-30 Days", count: 0, totalOutstanding: 0 },
    { key: "days31To60", label: "31-60 Days", count: 0, totalOutstanding: 0 },
    { key: "days61To90", label: "61-90 Days", count: 0, totalOutstanding: 0 },
    { key: "over90", label: "Over 90 Days", count: 0, totalOutstanding: 0 },
  ],
  invoices: [
    {
      invoiceId: "invoice-1",
      invoiceNumber: "INV-260101-AAAA",
      customerName: "Acme Corp",
      customerTin: "123456789",
      invoiceDate: "2026-08-01",
      dueDate: "2026-08-15",
      grandTotal: 112,
      outstandingBalance: 112,
      daysPastDue: -9,
      bucket: "current",
    },
  ],
}

beforeEach(() => {
  mockVerify.mockReset()
  vi.mocked(ArAgingService.generateReport).mockReset()
})

describe("GET /reports/ar-aging", () => {
  it("returns 200 with the full report envelope on success", async () => {
    authAs("Accountant")
    vi.mocked(ArAgingService.generateReport).mockResolvedValue(baseReport)

    const res = await app.request("/reports/ar-aging", {
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.data).toEqual(baseReport)
    expect(ArAgingService.generateReport).toHaveBeenCalledWith({
      asOf: undefined,
    })
  })

  it("passes the asOf query param through to the service", async () => {
    authAs("Accountant")
    vi.mocked(ArAgingService.generateReport).mockResolvedValue({
      ...baseReport,
      asOfDate: "2026-06-01",
    })

    const res = await app.request("/reports/ar-aging?asOf=2026-06-01", {
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(200)
    expect(ArAgingService.generateReport).toHaveBeenCalledWith({
      asOf: "2026-06-01",
    })
  })

  it("returns 400 when asOf is malformed", async () => {
    authAs("Accountant")
    const { AppError, ErrorCode } = await import("../../types")
    vi.mocked(ArAgingService.generateReport).mockRejectedValue(
      new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "asOf must be a valid YYYY-MM-DD date"
      )
    )

    const res = await app.request("/reports/ar-aging?asOf=not-a-date", {
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
  })

  it("returns 401 with no Authorization header", async () => {
    const res = await app.request("/reports/ar-aging")

    expect(res.status).toBe(401)
    expect(ArAgingService.generateReport).not.toHaveBeenCalled()
  })

  it("returns 401 with an invalid auth token", async () => {
    mockVerify.mockRejectedValue(new Error("invalid token"))

    const res = await app.request("/reports/ar-aging", {
      headers: { Authorization: "Bearer bad-token" },
    })

    expect(res.status).toBe(401)
    expect(ArAgingService.generateReport).not.toHaveBeenCalled()
  })
})
