import { describe, it, expect, vi, beforeEach } from "vitest"

// Mock Cognito JWT verifier
const mockVerify = vi.hoisted(() => vi.fn())
vi.mock("aws-jwt-verify", () => ({
  CognitoJwtVerifier: {
    create: vi.fn(() => ({ verify: mockVerify })),
  },
}))

// Mock config
vi.mock("../../utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "APP_TABLE") return "ph-tax-table"
      if (key === "AUDIT_LOG_TABLE") return "ph-tax-audit-log"
      if (key === "USER_POOL_ID") return "mock-pool-id"
      if (key === "CLIENT_ID") return "mock-client-id"
      if (key === "TZ") return "Asia/Manila"
      return ""
    }),
    isDevelopment: () => true,
  },
}))

// Mock logger
vi.mock("../../utils/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
  },
}))

// Mock the service layer - route tests only exercise routing, validation,
// RBAC, and error-mapping; TaxRateService itself is covered separately in
// tax-rate.service.test.ts.
vi.mock("../../services/tax-rate.service", () => ({
  TaxRateService: {
    resolveRate: vi.fn(),
    createRate: vi.fn(),
    listAllVersions: vi.fn(),
  },
}))

vi.mock("../../services/audit.service", () => ({
  AuditService: {
    logRateCreated: vi.fn(),
  },
}))

const { default: app } = await import("../../app")
const { TaxRateService } = await import("../../services/tax-rate.service")
const { AuditService } = await import("../../services/audit.service")
const { AppError, ErrorCode } = await import("../../types")

function authAs(role: string) {
  mockVerify.mockResolvedValue({
    sub: "user-1",
    email: "user@example.com",
    "cognito:groups": [role],
  })
}

beforeEach(() => {
  mockVerify.mockReset()
  vi.mocked(TaxRateService.resolveRate).mockReset()
  vi.mocked(TaxRateService.createRate).mockReset()
  vi.mocked(AuditService.logRateCreated).mockReset()
})

describe("GET /tax-rates", () => {
  it("returns 401 without an Authorization header", async () => {
    const res = await app.request("/tax-rates?rateType=VAT")

    expect(res.status).toBe(401)
    expect(TaxRateService.resolveRate).not.toHaveBeenCalled()
  })

  it("returns 401 for an invalid/expired token", async () => {
    mockVerify.mockRejectedValue(new Error("expired"))

    const res = await app.request("/tax-rates?rateType=VAT", {
      headers: { Authorization: "Bearer bad-token" },
    })

    expect(res.status).toBe(401)
  })

  it("returns 400 for a missing rateType", async () => {
    authAs("ReadOnly")

    const res = await app.request("/tax-rates", {
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe("INVALID_INPUT")
  })

  it("returns 400 for an invalid rateType", async () => {
    authAs("ReadOnly")

    const res = await app.request("/tax-rates?rateType=BOGUS", {
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(400)
  })

  it.each(["Admin", "Accountant", "Encoder", "ReadOnly"])(
    "allows %s to read tax rates",
    async (role) => {
      authAs(role)
      vi.mocked(TaxRateService.resolveRate).mockResolvedValue({
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        effectiveTo: null,
        rate: 0.12,
        createdBy: "admin",
        createdAt: "2024-01-01T00:00:00.000Z",
      })

      const res = await app.request("/tax-rates?rateType=VAT", {
        headers: { Authorization: "Bearer token" },
      })

      expect(res.status).toBe(200)
    }
  )

  it("defaults asOfDate to today when omitted", async () => {
    authAs("ReadOnly")
    vi.mocked(TaxRateService.resolveRate).mockResolvedValue(null)

    await app.request("/tax-rates?rateType=VAT", {
      headers: { Authorization: "Bearer token" },
    })

    const [rateKeyArg, asOfDateArg] = vi.mocked(TaxRateService.resolveRate).mock
      .calls[0]
    expect(rateKeyArg).toBe("VAT")
    expect(asOfDateArg).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it("passes an explicit asOfDate straight through", async () => {
    authAs("ReadOnly")
    vi.mocked(TaxRateService.resolveRate).mockResolvedValue(null)

    await app.request("/tax-rates?rateType=VAT&asOfDate=2026-01-01", {
      headers: { Authorization: "Bearer token" },
    })

    const [, asOfDateArg] = vi.mocked(TaxRateService.resolveRate).mock.calls[0]
    expect(asOfDateArg).toBe("2026-01-01")
  })

  it("returns 400 for a malformed asOfDate", async () => {
    authAs("ReadOnly")

    const res = await app.request(
      "/tax-rates?rateType=VAT&asOfDate=not-a-date",
      {
        headers: { Authorization: "Bearer token" },
      }
    )

    expect(res.status).toBe(400)
    expect(TaxRateService.resolveRate).not.toHaveBeenCalled()
  })

  it("builds the EWT#<atcCode> rateKey from rateType + atcCode", async () => {
    authAs("Encoder")
    vi.mocked(TaxRateService.resolveRate).mockResolvedValue(null)

    await app.request(
      "/tax-rates?rateType=EWT&atcCode=WC160&asOfDate=2026-01-01",
      { headers: { Authorization: "Bearer token" } }
    )

    const [rateKeyArg] = vi.mocked(TaxRateService.resolveRate).mock.calls[0]
    expect(rateKeyArg).toBe("EWT#WC160")
  })

  it("returns 400 when rateType=EWT but atcCode is missing", async () => {
    authAs("Encoder")

    const res = await app.request("/tax-rates?rateType=EWT", {
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(400)
    expect(TaxRateService.resolveRate).not.toHaveBeenCalled()
  })

  it("returns 200 with data:null (not 404) when no rate exists", async () => {
    authAs("ReadOnly")
    vi.mocked(TaxRateService.resolveRate).mockResolvedValue(null)

    const res = await app.request(
      "/tax-rates?rateType=PERCENTAGE_TAX&asOfDate=2020-01-01",
      { headers: { Authorization: "Bearer token" } }
    )

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toEqual({ success: true, data: null })
  })
})

describe("GET /tax-rates/history", () => {
  it("returns 200 with list of versions for valid rateType", async () => {
    authAs("Accountant")
    const mockVersions = [
      {
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        effectiveTo: null,
        rate: 0.12,
        createdBy: "user1",
        createdAt: "2024-01-01T00:00:00Z",
      },
    ]
    vi.mocked(TaxRateService.listAllVersions).mockResolvedValue(mockVersions)

    const res = await app.request("/tax-rates/history?rateType=VAT", {
      headers: { Authorization: "Bearer token" },
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toEqual({ success: true, data: mockVersions })
  })
})

describe("POST /tax-rates", () => {
  it("returns 401 without an Authorization header", async () => {
    const res = await app.request("/tax-rates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rateType: "VAT",
        effectiveFrom: "2024-01-01",
        rate: 0.12,
      }),
    })

    expect(res.status).toBe(401)
    expect(TaxRateService.createRate).not.toHaveBeenCalled()
  })

  it.each(["Encoder", "ReadOnly"])(
    "returns 403 for %s (no tax-rates:write)",
    async (role) => {
      authAs(role)

      const res = await app.request("/tax-rates", {
        method: "POST",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          rateType: "VAT",
          effectiveFrom: "2024-01-01",
          rate: 0.12,
        }),
      })

      expect(res.status).toBe(403)
      expect(TaxRateService.createRate).not.toHaveBeenCalled()
    }
  )

  it.each(["Admin", "Accountant"])(
    "allows %s to create a rate and logs an audit entry",
    async (role) => {
      authAs(role)
      const created = {
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        effectiveTo: null,
        rate: 0.12,
        createdBy: "user-1",
        createdAt: "2024-01-01T00:00:00.000Z",
      }
      vi.mocked(TaxRateService.createRate).mockResolvedValue(created)

      const res = await app.request("/tax-rates", {
        method: "POST",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          rateType: "VAT",
          effectiveFrom: "2024-01-01",
          rate: 0.12,
        }),
      })

      expect(res.status).toBe(201)
      const json = await res.json()
      expect(json.data).toEqual(created)

      expect(TaxRateService.createRate).toHaveBeenCalledWith(
        expect.objectContaining({ rateKey: "VAT", createdBy: "user-1" })
      )
      expect(AuditService.logRateCreated).toHaveBeenCalledWith(
        created,
        "user-1",
        "user@example.com"
      )
    }
  )

  it("builds the EWT#<atcCode> rateKey from the request body", async () => {
    authAs("Accountant")
    vi.mocked(TaxRateService.createRate).mockResolvedValue({
      rateKey: "EWT#WC160",
      effectiveFrom: "2024-01-01",
      effectiveTo: null,
      rate: 0.02,
      createdBy: "user-1",
      createdAt: "2024-01-01T00:00:00.000Z",
    })

    await app.request("/tax-rates", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        rateType: "EWT",
        atcCode: "WC160",
        effectiveFrom: "2024-01-01",
        rate: 0.02,
      }),
    })

    expect(TaxRateService.createRate).toHaveBeenCalledWith(
      expect.objectContaining({ rateKey: "EWT#WC160" })
    )
  })

  it("returns 400 when rateType=EWT but atcCode is missing from the body", async () => {
    authAs("Accountant")

    const res = await app.request("/tax-rates", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        rateType: "EWT",
        effectiveFrom: "2024-01-01",
        rate: 0.02,
      }),
    })

    expect(res.status).toBe(400)
    expect(TaxRateService.createRate).not.toHaveBeenCalled()
  })

  it("maps a 400 AppError from the service (e.g. bad rate) to a 400 response", async () => {
    authAs("Accountant")
    vi.mocked(TaxRateService.createRate).mockRejectedValue(
      new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "rate must be a non-negative number"
      )
    )

    const res = await app.request("/tax-rates", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        rateType: "VAT",
        effectiveFrom: "2024-01-01",
        rate: -1,
      }),
    })

    expect(res.status).toBe(400)
    expect(AuditService.logRateCreated).not.toHaveBeenCalled()
  })

  it("maps a 409 AppError from the service (overlap) to a 409 response", async () => {
    authAs("Accountant")
    vi.mocked(TaxRateService.createRate).mockRejectedValue(
      new AppError(409, ErrorCode.CONFLICT, "overlap")
    )

    const res = await app.request("/tax-rates", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        rateType: "VAT",
        effectiveFrom: "2025-06-01",
        effectiveTo: "2026-06-01",
        rate: 0.1,
      }),
    })

    expect(res.status).toBe(409)
    expect(AuditService.logRateCreated).not.toHaveBeenCalled()
  })

  it("returns 500 for an unexpected non-AppError failure", async () => {
    authAs("Accountant")
    vi.mocked(TaxRateService.createRate).mockRejectedValue(
      new Error("dynamo is down")
    )

    const res = await app.request("/tax-rates", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        rateType: "VAT",
        effectiveFrom: "2024-01-01",
        rate: 0.12,
      }),
    })

    expect(res.status).toBe(500)
    expect(AuditService.logRateCreated).not.toHaveBeenCalled()
  })
})
