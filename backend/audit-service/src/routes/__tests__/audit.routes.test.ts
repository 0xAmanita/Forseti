import { describe, it, expect, vi, beforeEach } from "vitest"
import app from "../../app"
import { AuditService } from "../../services/audit.service"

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
vi.mock("../../../../auth-service/src/utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "AUDIT_LOG_TABLE") return "ph-tax-audit-log"
      if (key === "USER_POOL_ID") return "mock-pool-id"
      if (key === "CLIENT_ID") return "mock-client-id"
      return ""
    }),
  },
}))

// Mock logger
vi.mock("../../../../auth-service/src/utils/logger", () => ({
  logger: {
    error: vi.fn((...args) => console.error("TEST LOGGER ERROR:", ...args)),
    warn: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
  },
}))

// Mock AuditService
vi.mock("../../services/audit.service", () => ({
  AuditService: {
    listAuditLogs: vi.fn(),
  },
}))

describe("GET /audit-log", () => {
  beforeEach(() => {
    mockVerify.mockReset()
    vi.mocked(AuditService.listAuditLogs).mockReset()
  })

  it("returns 401 Unauthorized when missing Authorization header", async () => {
    const res = await app.request("/audit-log")
    expect(res.status).toBe(401)
    const json = await res.json()
    expect(json).toMatchObject({
      success: false,
      error: "Missing or invalid authorization header",
    })
  })

  it("returns 403 Forbidden for roles without 'audit:read' permission (e.g. Encoder)", async () => {
    mockVerify.mockResolvedValue({
      sub: "encoder-123",
      email: "encoder@company.com",
      "cognito:groups": ["Encoder"],
      "cognito:username": "encoder-user",
    })

    const res = await app.request("/audit-log", {
      headers: {
        Authorization: "Bearer mock-token",
      },
    })

    expect(res.status).toBe(403)
    const json = await res.json()
    expect(json.error).toBe("Insufficient permissions")
  })

  it("allows access and returns audit logs for Admin", async () => {
    mockVerify.mockResolvedValue({
      sub: "admin-123",
      email: "admin@company.com",
      "cognito:groups": ["Admin"],
      "cognito:username": "admin-user",
    })

    vi.mocked(AuditService.listAuditLogs).mockResolvedValue({
      items: [
        {
          eventId: "evt-1",
          entityId: "user-123",
          timestamp: "2026-07-24T12:00:00Z",
          eventType: "USER_SIGN_IN",
          actorId: "user-123",
          actorEmail: "user@company.com",
          action: "SIGN_IN",
          resource: "Authentication",
          success: true,
        },
      ],
      lastEvaluatedKey: { entityId: "user-123", timestamp: "2026-07-24T12:00:00Z" },
    })

    const res = await app.request("/audit-log", {
      headers: {
        Authorization: "Bearer mock-token",
      },
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.data.items).toHaveLength(1)
    // nextToken is base64 encoded lastEvaluatedKey
    expect(json.data.nextToken).toBeDefined()
    expect(Buffer.from(json.data.nextToken, "base64").toString("utf-8")).toContain("user-123")
  })

  it("allows access and returns audit logs for Accountant", async () => {
    mockVerify.mockResolvedValue({
      sub: "accountant-123",
      email: "accountant@company.com",
      "cognito:groups": ["Accountant"],
      "cognito:username": "accountant-user",
    })

    vi.mocked(AuditService.listAuditLogs).mockResolvedValue({
      items: [],
    })

    const res = await app.request("/audit-log", {
      headers: {
        Authorization: "Bearer mock-token",
      },
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
  })

  it("correctly decodes base64 nextToken to exclusiveStartKey", async () => {
    mockVerify.mockResolvedValue({
      sub: "admin-123",
      email: "admin@company.com",
      "cognito:groups": ["Admin"],
      "cognito:username": "admin-user",
    })

    vi.mocked(AuditService.listAuditLogs).mockResolvedValue({
      items: [],
    })

    const startKey = { entityId: "user-123", timestamp: "2026-07-24T12:00:00Z" }
    const nextTokenBase64 = Buffer.from(JSON.stringify(startKey)).toString("base64")

    const res = await app.request(`/audit-log?nextToken=${nextTokenBase64}`, {
      headers: {
        Authorization: "Bearer mock-token",
      },
    })

    expect(res.status).toBe(200)
    expect(AuditService.listAuditLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        exclusiveStartKey: startKey,
      })
    )
  })
})
