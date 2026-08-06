import { describe, it, expect, vi, beforeEach } from "vitest"
import app from "../../app"
import { ApAgingService } from "../../services/ap-aging.service"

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
      return ""
    }),
    isDevelopment: vi.fn(() => true),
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

// Mock ApAgingService
vi.mock("../../services/ap-aging.service", () => ({
  ApAgingService: {
    generateApAgingReport: vi.fn(),
  },
}))

describe("Reports API Routes (AP Aging Report)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("GET /reports/ap-aging", () => {
    it("returns 401 Unauthorized when missing Authorization header", async () => {
      const res = await app.request("/reports/ap-aging")
      expect(res.status).toBe(401)
    })

    it("returns AP aging report for authenticated user", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-100",
        email: "accountant@example.com",
        "cognito:groups": ["Accountant"],
      })

      const mockReport = {
        asOfDate: "2026-08-06",
        generatedAt: "2026-08-06T00:00:00.000Z",
        summaryTotals: {
          totalCurrent: 10000,
          totalDays1To30: 5000,
          totalDays31To60: 0,
          totalDays61To90: 0,
          totalDays90Plus: 0,
          grandTotalOutstanding: 15000,
          totalUnpaidInvoices: 2,
        },
        bySupplier: [],
      }
      vi.mocked(ApAgingService.generateApAgingReport).mockResolvedValueOnce(
        mockReport as any
      )

      const res = await app.request("/reports/ap-aging?asOfDate=2026-08-06", {
        headers: {
          Authorization: "Bearer valid-token",
        },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({
        success: true,
        data: mockReport,
      })
    })
  })
})
