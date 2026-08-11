import { describe, it, expect, vi, beforeEach } from "vitest"
import app from "../../app"
import { WithholdingService } from "../../services/withholding.service"
import {
  AppError,
  ErrorCode,
  WithholdingWorksheet,
  ListWorksheetsResult,
  GetWorksheetResult,
} from "../../types"

// Mock Cognito Jwt Verifier
const mockVerify = vi.hoisted(() => vi.fn())
vi.mock("aws-jwt-verify", () => ({
  CognitoJwtVerifier: {
    create: vi.fn(() => ({
      verify: mockVerify,
    })),
  },
}))

// Mock config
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
    isDevelopment: vi.fn(() => false),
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

// Mock WithholdingService - the only collaborator the route handlers call
vi.mock("../../services/withholding.service", () => ({
  WithholdingService: {
    generate: vi.fn(),
    list: vi.fn(),
    getByPeriod: vi.fn(),
  },
}))

function authHeaderFor(role: string): Record<string, string> {
  mockVerify.mockResolvedValueOnce({
    sub: `user-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@company.com`,
    "cognito:groups": [role],
  })
  return { Authorization: "Bearer valid-token" }
}

function jsonHeaders(role: string): Record<string, string> {
  return { ...authHeaderFor(role), "Content-Type": "application/json" }
}

function worksheet(
  overrides: Partial<WithholdingWorksheet> = {}
): WithholdingWorksheet {
  return {
    worksheetId: "ws-001",
    formType: "0619E",
    formName: "BIR Form No. 0619-E",
    formRevision: "January 2018 (ENCS)",
    periodCode: "2026-01",
    periodScope: "MONTH",
    periodStart: "2026-01-01",
    periodEnd: "2026-01-31",
    year: 2026,
    quarter: 1,
    month: 1,
    monthOfQuarter: 1,
    basis: "ACCRUAL",
    status: "GENERATED",
    revision: 1,
    withholdingAgent: {
      registeredName: "ACME PH INC.",
      tin: "123-456-789-00000",
      rdoCode: "050",
      registeredAddress: "123 Makati Ave",
      categoryOfWithholdingAgent: "PRIVATE",
    },
    summary: {
      totalTaxBase: 150000,
      totalTaxWithheld: 3000,
      transactionCount: 2,
      payeeCount: 1,
      atcCount: 1,
    },
    atcGroups: [],
    formLines: [],
    warnings: [],
    sourceCriteria: {
      entityType: "PURCHASE_INVOICE",
      status: "POSTED",
      dateField: "invoiceDate",
      dateFrom: "2026-01-01",
      dateTo: "2026-01-31",
      minTaxWithheld: 0,
    },
    sourceTransactionIds: [],
    sourceTransactionCount: 0,
    sourcePeriodLocks: [{ period: "2026-01", status: "OPEN" }],
    dataStability: "PROVISIONAL",
    truncated: false,
    generatedAt: "2026-02-01T00:00:00.000Z",
    generatedBy: "user-accountant",
    generatedByEmail: "accountant@company.com",
    createdAt: "2026-02-01T00:00:00.000Z",
    updatedAt: "2026-02-01T00:00:00.000Z",
    version: 1,
    ...overrides,
  }
}

function emptyListResult(
  overrides: Partial<ListWorksheetsResult> = {}
): ListWorksheetsResult {
  return {
    worksheets: [],
    range: { from: "2026-01", to: "2026-12" },
    count: 0,
    ...overrides,
  }
}

describe("Withholding Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("POST /tax/withholding/generate", () => {
    it("returns 401 without an Authorization header", async () => {
      const res = await app.request("/tax/withholding/generate", {
        method: "POST",
      })
      expect(res.status).toBe(401)
    })

    it("returns 401 with a malformed bearer token", async () => {
      const res = await app.request("/tax/withholding/generate", {
        method: "POST",
        headers: { Authorization: "NotBearer xyz" },
      })
      expect(res.status).toBe(401)
    })

    it("returns 403 for Encoder, naming returns:prepare as required", async () => {
      const res = await app.request("/tax/withholding/generate", {
        method: "POST",
        headers: jsonHeaders("Encoder"),
        body: JSON.stringify({ period: "2026-01" }),
      })
      expect(res.status).toBe(403)
      const data = await res.json()
      expect(data.details.required).toBe("returns:prepare")
    })

    it("returns 403 for ReadOnly", async () => {
      const res = await app.request("/tax/withholding/generate", {
        method: "POST",
        headers: jsonHeaders("ReadOnly"),
        body: JSON.stringify({ period: "2026-01" }),
      })
      expect(res.status).toBe(403)
    })

    it("returns 400 with details.field=='period' when period is missing", async () => {
      const res = await app.request("/tax/withholding/generate", {
        method: "POST",
        headers: jsonHeaders("Accountant"),
        body: JSON.stringify({}),
      })
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.code).toBe("INVALID_INPUT")
      expect(data.details.field).toBe("period")
    })

    it("returns 201 on first generation (revision 1)", async () => {
      vi.mocked(WithholdingService.generate).mockResolvedValueOnce(
        worksheet({ revision: 1 })
      )

      const res = await app.request("/tax/withholding/generate", {
        method: "POST",
        headers: jsonHeaders("Accountant"),
        body: JSON.stringify({ period: "2026-01" }),
      })

      expect(res.status).toBe(201)
      const data = await res.json()
      expect(data.success).toBe(true)
      expect(data.data.formType).toBe("0619E")
    })

    it("returns 200 on regeneration (revision > 1)", async () => {
      vi.mocked(WithholdingService.generate).mockResolvedValueOnce(
        worksheet({ revision: 2 })
      )

      const res = await app.request("/tax/withholding/generate", {
        method: "POST",
        headers: jsonHeaders("Admin"),
        body: JSON.stringify({ period: "2026-01", regenerate: true }),
      })

      expect(res.status).toBe(200)
    })

    it("propagates a 422 FORM_PERIOD_MISMATCH from the service (month-3 rule)", async () => {
      vi.mocked(WithholdingService.generate).mockRejectedValueOnce(
        new AppError(
          422,
          ErrorCode.FORM_PERIOD_MISMATCH,
          "BIR Form 0619-E covers only the first two months of a quarter; 2026-03 is the third month of 2026-Q1 and is remitted on BIR Form 1601-EQ",
          {
            period: "2026-03",
            monthOfQuarter: 3,
            useFormType: "1601EQ",
            usePeriod: "2026-Q1",
          }
        )
      )

      const res = await app.request("/tax/withholding/generate", {
        method: "POST",
        headers: jsonHeaders("Accountant"),
        body: JSON.stringify({ period: "2026-03" }),
      })

      expect(res.status).toBe(422)
      const data = await res.json()
      expect(data.code).toBe("FORM_PERIOD_MISMATCH")
      expect(data.details.useFormType).toBe("1601EQ")
    })

    it("propagates a 409 WORKSHEET_ALREADY_EXISTS from the service", async () => {
      vi.mocked(WithholdingService.generate).mockRejectedValueOnce(
        new AppError(
          409,
          ErrorCode.WORKSHEET_ALREADY_EXISTS,
          "A 0619E worksheet already exists for 2026-01",
          {
            period: "2026-01",
            formType: "0619E",
            hint: "resubmit with regenerate: true",
          }
        )
      )

      const res = await app.request("/tax/withholding/generate", {
        method: "POST",
        headers: jsonHeaders("Accountant"),
        body: JSON.stringify({ period: "2026-01" }),
      })

      expect(res.status).toBe(409)
      const data = await res.json()
      expect(data.details.hint).toContain("regenerate")
    })

    it("maps an unexpected error to 500 without leaking its message", async () => {
      vi.mocked(WithholdingService.generate).mockRejectedValueOnce(
        new Error("ddb offline")
      )

      const res = await app.request("/tax/withholding/generate", {
        method: "POST",
        headers: jsonHeaders("Accountant"),
        body: JSON.stringify({ period: "2026-01" }),
      })

      expect(res.status).toBe(500)
      const data = await res.json()
      expect(data.code).toBe("INTERNAL_ERROR")
      expect(data.error).not.toContain("ddb offline")
    })
  })

  describe("GET /tax/withholding", () => {
    it("returns 401 without a token", async () => {
      const res = await app.request("/tax/withholding")
      expect(res.status).toBe(401)
    })

    it("returns 403 for Encoder (AD-5 - expected, not a bug)", async () => {
      const res = await app.request("/tax/withholding", {
        headers: authHeaderFor("Encoder"),
      })
      expect(res.status).toBe(403)
    })

    it("allows ReadOnly to read", async () => {
      vi.mocked(WithholdingService.list).mockResolvedValueOnce(
        emptyListResult()
      )

      const res = await app.request("/tax/withholding", {
        headers: authHeaderFor("ReadOnly"),
      })
      expect(res.status).toBe(200)
    })

    it("rejects a non-numeric year", async () => {
      const res = await app.request("/tax/withholding?year=abc", {
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.code).toBe("INVALID_INPUT")
      expect(data.details.field).toBe("year")
    })

    it("passes year through as a number", async () => {
      vi.mocked(WithholdingService.list).mockResolvedValueOnce(
        emptyListResult()
      )

      const res = await app.request("/tax/withholding?year=2026", {
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(200)
      expect(WithholdingService.list).toHaveBeenCalledWith(
        expect.objectContaining({ year: 2026 })
      )
    })

    it("rejects an invalid formType", async () => {
      const res = await app.request("/tax/withholding?formType=BOGUS", {
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(400)
    })

    it("passes formType/status/from/to through", async () => {
      vi.mocked(WithholdingService.list).mockResolvedValueOnce(
        emptyListResult()
      )

      const res = await app.request(
        "/tax/withholding?formType=0619E&status=GENERATED&from=2026-01&to=2026-06",
        { headers: authHeaderFor("Admin") }
      )

      expect(res.status).toBe(200)
      expect(WithholdingService.list).toHaveBeenCalledWith(
        expect.objectContaining({
          formType: "0619E",
          status: "GENERATED",
          from: "2026-01",
          to: "2026-06",
        })
      )
    })

    it("elements in the response carry no atcGroups key", async () => {
      vi.mocked(WithholdingService.list).mockResolvedValueOnce(
        emptyListResult({
          worksheets: [
            {
              worksheetId: "ws-001",
              formType: "0619E",
              formName: "BIR Form No. 0619-E",
              periodCode: "2026-01",
              periodScope: "MONTH",
              periodStart: "2026-01-01",
              periodEnd: "2026-01-31",
              year: 2026,
              quarter: 1,
              month: 1,
              status: "GENERATED",
              revision: 1,
              totalTaxBase: 150000,
              totalTaxWithheld: 3000,
              transactionCount: 2,
              atcCount: 1,
              dataStability: "PROVISIONAL",
              warningCount: 0,
              generatedAt: "2026-02-01T00:00:00.000Z",
              generatedBy: "user-1",
            },
          ],
          count: 1,
        })
      )

      const res = await app.request("/tax/withholding?year=2026", {
        headers: authHeaderFor("Admin"),
      })
      const data = await res.json()

      expect(data.data.worksheets[0]).not.toHaveProperty("atcGroups")
    })
  })

  describe("GET /tax/withholding/:period", () => {
    it("returns 404 for a never-generated period", async () => {
      vi.mocked(WithholdingService.getByPeriod).mockRejectedValueOnce(
        new AppError(
          404,
          ErrorCode.NOT_FOUND,
          "No BIR Form No. 0619-E worksheet has been generated for 2026-05",
          {
            period: "2026-05",
            formType: "0619E",
            hint: "POST /tax/withholding/generate",
          }
        )
      )

      const res = await app.request("/tax/withholding/2026-05", {
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(404)
      const data = await res.json()
      expect(data.code).toBe("NOT_FOUND")
    })

    it("returns 400 INVALID_PERIOD_FORMAT for a malformed period", async () => {
      vi.mocked(WithholdingService.getByPeriod).mockRejectedValueOnce(
        new AppError(
          400,
          ErrorCode.INVALID_PERIOD_FORMAT,
          'Invalid period format: "not-a-period"',
          { field: "period", value: "not-a-period" }
        )
      )

      const res = await app.request("/tax/withholding/not-a-period", {
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.code).toBe("INVALID_PERIOD_FORMAT")
    })

    it("returns 200 with the worksheet and related.monthlyRemittances for a quarter", async () => {
      const result: GetWorksheetResult = {
        worksheet: worksheet({
          formType: "1601EQ",
          periodCode: "2026-Q1",
          periodScope: "QUARTER",
        }),
        related: {
          monthlyRemittances: [
            {
              worksheetId: "ws-jan",
              formType: "0619E",
              formName: "BIR Form No. 0619-E",
              periodCode: "2026-01",
              periodScope: "MONTH",
              periodStart: "2026-01-01",
              periodEnd: "2026-01-31",
              year: 2026,
              quarter: 1,
              month: 1,
              status: "GENERATED",
              revision: 1,
              totalTaxBase: 150000,
              totalTaxWithheld: 3000,
              transactionCount: 2,
              atcCount: 1,
              dataStability: "PROVISIONAL",
              warningCount: 0,
              generatedAt: "2026-02-01T00:00:00.000Z",
              generatedBy: "user-1",
            },
          ],
        },
      }
      vi.mocked(WithholdingService.getByPeriod).mockResolvedValueOnce(result)

      const res = await app.request("/tax/withholding/2026-Q1", {
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.data.related.monthlyRemittances).toHaveLength(1)
    })

    it("returns 403 for Encoder", async () => {
      const res = await app.request("/tax/withholding/2026-01", {
        headers: authHeaderFor("Encoder"),
      })
      expect(res.status).toBe(403)
    })

    it("rejects a non-integer revision", async () => {
      const res = await app.request("/tax/withholding/2026-Q1?revision=abc", {
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.details.field).toBe("revision")
    })

    it("passes includeTransactions=true through as a boolean", async () => {
      vi.mocked(WithholdingService.getByPeriod).mockResolvedValueOnce({
        worksheet: worksheet(),
      })

      const res = await app.request(
        "/tax/withholding/2026-01?includeTransactions=true",
        { headers: authHeaderFor("Admin") }
      )

      expect(res.status).toBe(200)
      expect(WithholdingService.getByPeriod).toHaveBeenCalledWith(
        expect.objectContaining({ includeTransactions: true })
      )
    })
  })

  describe("GET /health", () => {
    it("is public and returns a healthy status", async () => {
      const res = await app.request("/health")
      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.status).toBe("healthy")
    })
  })

  describe("404 fallback", () => {
    it("returns 404 NOT_FOUND for an unmapped sub-path", async () => {
      const res = await app.request("/tax/withholding/2026-01/nope", {
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(404)
      const data = await res.json()
      expect(data.code).toBe("NOT_FOUND")
    })
  })
})
