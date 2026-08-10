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
import { Bir2307Service } from "../../services/bir2307.service"
import { Bir2307Cert } from "../../types"

vi.mock("../../services/bir2307.service", () => ({
  Bir2307Service: {
    createCertificate: vi.fn(),
    getCertificateById: vi.fn(),
    listCertificates: vi.fn(),
    listEligiblePurchaseInvoices: vi.fn(),
    getCertificatePdfBuffer: vi.fn(),
  },
}))

describe("BIR Form 2307 Register API Routes (WT-02-BE)", () => {
  const mockToken = "mock-jwt-token"

  const sampleCert: Bir2307Cert = {
    certificateId: "cert-100",
    certificateNumber: "2307-2026-888999",
    purchaseInvoiceId: "pi-100",
    supplierInvoiceNumber: "INV-2026-0001",
    quarter: 3,
    year: 2026,
    periodFrom: "2026-07-01",
    periodTo: "2026-09-30",
    payee: {
      tin: "123456789000",
      name: "Acme Tech Solutions Corporation",
      address: "Makati City",
      zipCode: "1226",
    },
    payor: {
      tin: "987654321000",
      name: "Elevate Innovations Corp.",
      address: "BGC, Taguig City",
      zipCode: "1634",
    },
    lineItems: [
      {
        atcCode: "WC160",
        natureOfPayment: "PROFESSIONAL FEES",
        firstMonthAmount: 0,
        secondMonthAmount: 10000,
        thirdMonthAmount: 0,
        grossPaymentAmount: 10000,
        taxRate: 2,
        taxWithheldAmount: 200,
      },
    ],
    totalGrossPayment: 10000,
    totalTaxWithheld: 200,
    signatoryName: "Juan Dela Cruz",
    signatoryTitle: "CFO",
    createdAt: "2026-08-08T10:00:00.000Z",
    createdBy: "user-1",
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockVerify.mockResolvedValue({
      sub: "user-123",
      email: "test@example.com",
      "cognito:groups": ["Admin"],
    })
  })

  describe("GET /withholding-tax/2307", () => {
    it("returns 401 Unauthorized when missing Authorization header", async () => {
      const res = await app.request("/withholding-tax/2307", {
        method: "GET",
      })

      expect(res.status).toBe(401)
    })

    it("retrieves full certificate register", async () => {
      vi.mocked(Bir2307Service.listCertificates).mockResolvedValue([sampleCert])

      const res = await app.request("/withholding-tax/2307", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${mockToken}`,
        },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data).toHaveLength(1)
      expect(body.data[0].certificateNumber).toBe("2307-2026-888999")
    })

    it("passes search query filters (supplier, certificateNumber, reporting period, date range)", async () => {
      vi.mocked(Bir2307Service.listCertificates).mockResolvedValue([sampleCert])

      const res = await app.request(
        "/withholding-tax/2307?supplier=Acme&certificateNumber=2307-2026&year=2026&quarter=3&dateFrom=2026-07-01&dateTo=2026-09-30",
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${mockToken}`,
          },
        }
      )

      expect(res.status).toBe(200)
      expect(Bir2307Service.listCertificates).toHaveBeenCalledWith({
        supplier: "Acme",
        certificateNumber: "2307-2026",
        year: 2026,
        quarter: 3,
        dateFrom: "2026-07-01",
        dateTo: "2026-09-30",
        limit: undefined,
      })
    })
  })

  describe("GET /withholding-tax/2307/:id", () => {
    it("returns single certificate details by ID", async () => {
      vi.mocked(Bir2307Service.getCertificateById).mockResolvedValue(sampleCert)

      const res = await app.request("/withholding-tax/2307/cert-100", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${mockToken}`,
        },
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.data.certificateId).toBe("cert-100")
      expect(body.data.payee.name).toBe("Acme Tech Solutions Corporation")
    })

    it("returns 404 NOT_FOUND for non-existent certificate ID", async () => {
      vi.mocked(Bir2307Service.getCertificateById).mockResolvedValue(null)

      const res = await app.request("/withholding-tax/2307/non-existent", {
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
