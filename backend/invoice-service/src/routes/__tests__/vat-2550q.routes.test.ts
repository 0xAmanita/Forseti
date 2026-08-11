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

import app from "../../app"
import { Vat2550QService } from "../../services/vat2550q.service"
import { Vat2550QWorksheet } from "../../types"

vi.mock("../../services/vat2550q.service", () => ({
  Vat2550QService: {
    generateWorksheet: vi.fn(),
    getWorksheetByPeriod: vi.fn(),
    listWorksheets: vi.fn(),
  },
}))

describe("BIR Form 2550Q Quarterly VAT Worksheet Routes", () => {
  const mockToken = "mock-jwt-token"

  const sampleWorksheet: Vat2550QWorksheet = {
    worksheetId: "2550Q-2026-Q3",
    period: "2026-Q3",
    year: 2026,
    quarter: 3,
    periodFrom: "2026-07-01",
    periodTo: "2026-09-30",
    salesSummary: {
      vatableSales: 100000,
      zeroRatedSales: 0,
      vatExemptSales: 0,
      totalSales: 112000,
      outputVat: 12000,
      transactionCount: 2,
    },
    purchaseSummary: {
      vatablePurchases: 50000,
      zeroRatedPurchases: 0,
      vatExemptPurchases: 0,
      totalPurchases: 56000,
      inputVat: 6000,
      claimableInputVat: 6000,
      nonClaimableInputVat: 0,
      transactionCount: 1,
    },
    netVatPayable: 6000,
    excessInputVat: 0,
    status: "GENERATED",
    generatedAt: "2026-08-11T10:00:00.000Z",
    generatedBy: "user-123",
    updatedAt: "2026-08-11T10:00:00.000Z",
    updatedBy: "user-123",
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockVerify.mockResolvedValue({
      sub: "user-123",
      email: "accountant@example.com",
      "cognito:groups": ["Accountant"],
    })
  })

  describe("POST /tax/vat/2550q/generate", () => {
    it("returns 401 Unauthorized when missing Authorization header", async () => {
      const res = await app.request("/tax/vat/2550q/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year: 2026, quarter: 3 }),
      })

      expect(res.status).toBe(401)
    })

    it("generates a new Quarterly VAT Worksheet", async () => {
      vi.mocked(Vat2550QService.generateWorksheet).mockResolvedValue(
        sampleWorksheet
      )

      const res = await app.request("/tax/vat/2550q/generate", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${mockToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ year: 2026, quarter: 3 }),
      })

      expect(res.status).toBe(201)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.period).toBe("2026-Q3")
      expect(body.data.netVatPayable).toBe(6000)
    })
  })

  describe("GET /tax/vat/2550q", () => {
    it("lists all generated Quarterly VAT Worksheets", async () => {
      vi.mocked(Vat2550QService.listWorksheets).mockResolvedValue([
        sampleWorksheet,
      ])

      const res = await app.request("/tax/vat/2550q", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${mockToken}`,
        },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data).toHaveLength(1)
      expect(body.data[0].period).toBe("2026-Q3")
    })
  })

  describe("GET /tax/vat/2550q/:period", () => {
    it("retrieves single worksheet by period", async () => {
      vi.mocked(Vat2550QService.getWorksheetByPeriod).mockResolvedValue(
        sampleWorksheet
      )

      const res = await app.request("/tax/vat/2550q/2026-Q3", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${mockToken}`,
        },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.period).toBe("2026-Q3")
      expect(body.data.salesSummary.outputVat).toBe(12000)
    })

    it("returns 404 NOT_FOUND for non-existent period", async () => {
      vi.mocked(Vat2550QService.getWorksheetByPeriod).mockResolvedValue(null)

      const res = await app.request("/tax/vat/2550q/2099-Q4", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${mockToken}`,
        },
      })

      expect(res.status).toBe(404)
      const body = await res.json()
      expect(body.code).toBe("NOT_FOUND")
    })
  })
})
