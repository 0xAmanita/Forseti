import { describe, it, expect, vi, beforeEach } from "vitest"
import app from "../../app"
import { SupplierService } from "../../services/supplier.service"
import { SupplierRecord } from "../../types"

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

// Mock SupplierService
vi.mock("../../services/supplier.service", () => ({
  SupplierService: {
    createSupplier: vi.fn(),
    getSupplier: vi.fn(),
    updateSupplier: vi.fn(),
    listSuppliers: vi.fn(),
  },
}))

// Mock AuditService
vi.mock("../../services/audit.service", () => ({
  AuditService: {
    logEvent: vi.fn().mockResolvedValue(undefined),
  },
}))

describe("Supplier Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("POST /suppliers", () => {
    it("returns 401 Unauthorized when missing Authorization header", async () => {
      const res = await app.request("/suppliers", { method: "POST" })
      expect(res.status).toBe(401)
    })

    it("returns 403 Forbidden for ReadOnly role (lacks suppliers:write)", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-readonly",
        email: "readonly@example.com",
        "cognito:groups": ["ReadOnly"],
      })

      const res = await app.request("/suppliers", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "Acme Corp" }),
      })

      expect(res.status).toBe(403)
    })

    it("allows Admin to create a supplier record", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-admin",
        email: "admin@example.com",
        "cognito:groups": ["Admin"],
      })

      const mockSupplier = {
        supplierId: "sup-100",
        name: "Acme Corp",
        tin: "123456789000",
        missingTin: false,
        version: 1,
      }
      vi.mocked(SupplierService.createSupplier).mockResolvedValueOnce(
        mockSupplier as unknown as SupplierRecord
      )

      const res = await app.request("/suppliers", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: "Acme Corp", tin: "123-456-789-000" }),
      })

      expect(res.status).toBe(201)
      const data = await res.json()
      expect(data).toEqual({
        success: true,
        data: mockSupplier,
      })
    })
  })

  describe("GET /suppliers", () => {
    it("allows ReadOnly user to list suppliers (suppliers:read)", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-readonly",
        email: "readonly@example.com",
        "cognito:groups": ["ReadOnly"],
      })

      vi.mocked(SupplierService.listSuppliers).mockResolvedValueOnce({
        items: [],
      })

      const res = await app.request("/suppliers", {
        headers: {
          Authorization: "Bearer valid-token",
        },
      })

      expect(res.status).toBe(200)
    })
  })

  describe("GET /suppliers/:id", () => {
    it("returns 404 when supplier does not exist", async () => {
      mockVerify.mockResolvedValueOnce({
        sub: "user-admin",
        email: "admin@example.com",
        "cognito:groups": ["Admin"],
      })

      vi.mocked(SupplierService.getSupplier).mockResolvedValueOnce(null)

      const res = await app.request("/suppliers/non-existent", {
        headers: {
          Authorization: "Bearer valid-token",
        },
      })

      expect(res.status).toBe(404)
    })
  })
})
