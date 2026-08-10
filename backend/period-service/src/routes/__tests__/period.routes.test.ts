import { describe, it, expect, vi, beforeEach } from "vitest"
import app from "../../app"
import { PeriodService } from "../../services/period.service"
import { AppError, ErrorCode, PeriodView, ListPeriodsResult } from "../../types"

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

// Mock PeriodService
vi.mock("../../services/period.service", () => ({
  PeriodService: {
    lock: vi.fn(),
    unlock: vi.fn(),
    list: vi.fn(),
    getByCode: vi.fn(),
  },
}))

// Mock AuditService (period.routes.ts calls PeriodService only, but this
// mirrors the harness used across every other *.routes.test.ts file)
vi.mock("../../services/audit.service", () => ({
  AuditService: {
    logPeriodLocked: vi.fn().mockResolvedValue(undefined),
    logPeriodUnlocked: vi.fn().mockResolvedValue(undefined),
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

function periodView(
  period: string,
  overrides: Partial<PeriodView> = {}
): PeriodView {
  const [yearStr, monthStr] = period.split("-")
  const year = Number(yearStr)
  const month = Number(monthStr)
  return {
    period,
    year,
    month,
    quarter: Math.ceil(month / 3),
    periodStart: `${period}-01`,
    periodEnd: `${period}-28`,
    status: "OPEN",
    version: 0,
    lockCount: 0,
    unlockCount: 0,
    ...overrides,
  }
}

function emptyListResult(
  overrides: Partial<ListPeriodsResult> = {}
): ListPeriodsResult {
  return {
    periods: [],
    quarters: [],
    range: { from: "2026-01", to: "2026-12" },
    count: 0,
    ...overrides,
  }
}

describe("Period Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("POST /tax/periods/:period/lock", () => {
    it("returns 401 without an Authorization header", async () => {
      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
      })
      expect(res.status).toBe(401)
    })

    it("returns 401 with a malformed bearer token", async () => {
      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
        headers: { Authorization: "NotBearer xyz" },
      })
      expect(res.status).toBe(401)
    })

    it("returns 403 for ReadOnly, naming periods:lock as required", async () => {
      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
        headers: authHeaderFor("ReadOnly"),
      })
      expect(res.status).toBe(403)
      const data = await res.json()
      expect(data.details.required).toBe("periods:lock")
    })

    it("returns 403 for Encoder", async () => {
      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
        headers: authHeaderFor("Encoder"),
      })
      expect(res.status).toBe(403)
    })

    it("allows Accountant to lock, calling PeriodService.lock once", async () => {
      vi.mocked(PeriodService.lock).mockResolvedValueOnce([
        periodView("2026-01", { status: "LOCKED", version: 1 }),
      ])

      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
        headers: authHeaderFor("Accountant"),
      })

      expect(res.status).toBe(200)
      expect(PeriodService.lock).toHaveBeenCalledTimes(1)
    })

    it("allows Admin to lock", async () => {
      vi.mocked(PeriodService.lock).mockResolvedValueOnce([
        periodView("2026-01", { status: "LOCKED", version: 1 }),
      ])

      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(200)
    })

    it("rejects an invalid month (2026-13)", async () => {
      const res = await app.request("/tax/periods/2026-13/lock", {
        method: "POST",
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.code).toBe("INVALID_PERIOD_FORMAT")
    })

    it("rejects a bare year (2026)", async () => {
      const res = await app.request("/tax/periods/2026/lock", {
        method: "POST",
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(400)
    })

    it("rejects an out-of-range quarter (2026-Q5)", async () => {
      const res = await app.request("/tax/periods/2026-Q5/lock", {
        method: "POST",
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(400)
    })

    it("normalises a lowercase quarter code before calling the service", async () => {
      vi.mocked(PeriodService.lock).mockResolvedValueOnce([
        periodView("2026-01", { status: "LOCKED" }),
        periodView("2026-02", { status: "LOCKED" }),
        periodView("2026-03", { status: "LOCKED" }),
      ])

      const res = await app.request("/tax/periods/2026-q1/lock", {
        method: "POST",
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(200)
      const call = vi.mocked(PeriodService.lock).mock.calls[0][0]
      expect(call.requestCode).toBe("2026-Q1")
      expect(call.months).toHaveLength(3)
    })

    it("treats a missing body as no reason", async () => {
      vi.mocked(PeriodService.lock).mockResolvedValueOnce([
        periodView("2026-01", { status: "LOCKED" }),
      ])

      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(200)
      const call = vi.mocked(PeriodService.lock).mock.calls[0][0]
      expect(call.reason).toBeUndefined()
    })

    it("rejects a reason shorter than 3 characters", async () => {
      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
        headers: jsonHeaders("Admin"),
        body: JSON.stringify({ reason: "ok" }),
      })
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.code).toBe("INVALID_INPUT")
    })

    it("rejects a reason longer than 500 characters", async () => {
      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
        headers: jsonHeaders("Admin"),
        body: JSON.stringify({ reason: "a".repeat(501) }),
      })
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.code).toBe("INVALID_INPUT")
    })

    it("preserves code and details when the service throws 409 PERIOD_ALREADY_LOCKED", async () => {
      vi.mocked(PeriodService.lock).mockRejectedValueOnce(
        new AppError(
          409,
          ErrorCode.PERIOD_ALREADY_LOCKED,
          "Period 2026-01 is already locked",
          {
            period: "2026-01",
            lockedAt: "2026-07-01T00:00:00.000Z",
            lockedBy: "other-user",
          }
        )
      )

      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(409)
      const data = await res.json()
      expect(data.code).toBe("PERIOD_ALREADY_LOCKED")
      expect(data.details).toMatchObject({ period: "2026-01" })
    })

    it("returns 422 when the service throws PERIOD_NOT_YET_ENDED", async () => {
      vi.mocked(PeriodService.lock).mockRejectedValueOnce(
        new AppError(
          422,
          ErrorCode.PERIOD_NOT_YET_ENDED,
          "Period 2026-09 ends on 2026-09-30 and cannot be locked before it closes",
          { period: "2026-09" }
        )
      )

      const res = await app.request("/tax/periods/2026-09/lock", {
        method: "POST",
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(422)
    })

    it("maps an unexpected error to 500 without leaking its message", async () => {
      vi.mocked(PeriodService.lock).mockRejectedValueOnce(
        new Error("ddb offline")
      )

      const res = await app.request("/tax/periods/2026-01/lock", {
        method: "POST",
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(500)
      const data = await res.json()
      expect(data.code).toBe("INTERNAL_ERROR")
      expect(data.error).not.toContain("ddb offline")
    })
  })

  describe("POST /tax/periods/:period/unlock", () => {
    it("returns 403 for Accountant - unlock is Admin-only", async () => {
      const res = await app.request("/tax/periods/2026-01/unlock", {
        method: "POST",
        headers: jsonHeaders("Accountant"),
        body: JSON.stringify({ reason: "correction" }),
      })
      expect(res.status).toBe(403)
    })

    it("returns 403 for Encoder", async () => {
      const res = await app.request("/tax/periods/2026-01/unlock", {
        method: "POST",
        headers: jsonHeaders("Encoder"),
        body: JSON.stringify({ reason: "correction" }),
      })
      expect(res.status).toBe(403)
    })

    it("returns 403 for ReadOnly", async () => {
      const res = await app.request("/tax/periods/2026-01/unlock", {
        method: "POST",
        headers: jsonHeaders("ReadOnly"),
        body: JSON.stringify({ reason: "correction" }),
      })
      expect(res.status).toBe(403)
    })

    it("rejects unlock with no body", async () => {
      const res = await app.request("/tax/periods/2026-01/unlock", {
        method: "POST",
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.code).toBe("INVALID_INPUT")
      expect(data.details.field).toBe("reason")
    })

    it("rejects unlock with a blank reason", async () => {
      const res = await app.request("/tax/periods/2026-01/unlock", {
        method: "POST",
        headers: jsonHeaders("Admin"),
        body: JSON.stringify({ reason: "   " }),
      })
      expect(res.status).toBe(400)
    })

    it("unlocks with a valid reason, trimmed", async () => {
      vi.mocked(PeriodService.unlock).mockResolvedValueOnce([
        periodView("2026-01", { status: "OPEN", version: 2 }),
      ])

      const res = await app.request("/tax/periods/2026-01/unlock", {
        method: "POST",
        headers: jsonHeaders("Admin"),
        body: JSON.stringify({ reason: "  correction  " }),
      })

      expect(res.status).toBe(200)
      const call = vi.mocked(PeriodService.unlock).mock.calls[0][0]
      expect(call.reason).toBe("correction")
    })

    it("returns 409 when the service throws PERIOD_NOT_LOCKED", async () => {
      vi.mocked(PeriodService.unlock).mockRejectedValueOnce(
        new AppError(
          409,
          ErrorCode.PERIOD_NOT_LOCKED,
          "Period 2026-01 is not locked",
          { period: "2026-01", status: "OPEN", exists: true }
        )
      )

      const res = await app.request("/tax/periods/2026-01/unlock", {
        method: "POST",
        headers: jsonHeaders("Admin"),
        body: JSON.stringify({ reason: "correction" }),
      })

      expect(res.status).toBe(409)
    })
  })

  describe("GET /tax/periods", () => {
    it("returns 401 without a token", async () => {
      const res = await app.request("/tax/periods")
      expect(res.status).toBe(401)
    })

    it("allows ReadOnly to read", async () => {
      vi.mocked(PeriodService.list).mockResolvedValueOnce(emptyListResult())

      const res = await app.request("/tax/periods", {
        headers: authHeaderFor("ReadOnly"),
      })
      expect(res.status).toBe(200)
    })

    it("allows Encoder to read", async () => {
      vi.mocked(PeriodService.list).mockResolvedValueOnce(emptyListResult())

      const res = await app.request("/tax/periods", {
        headers: authHeaderFor("Encoder"),
      })
      expect(res.status).toBe(200)
    })

    it("passes year through as a number", async () => {
      vi.mocked(PeriodService.list).mockResolvedValueOnce(emptyListResult())

      const res = await app.request("/tax/periods?year=2026", {
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(200)
      expect(PeriodService.list).toHaveBeenCalledWith(
        expect.objectContaining({ year: 2026 })
      )
    })

    it("passes from/to through", async () => {
      vi.mocked(PeriodService.list).mockResolvedValueOnce(
        emptyListResult({ range: { from: "2026-01", to: "2026-06" } })
      )

      const res = await app.request("/tax/periods?from=2026-01&to=2026-06", {
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(200)
      expect(PeriodService.list).toHaveBeenCalledWith(
        expect.objectContaining({ from: "2026-01", to: "2026-06" })
      )
    })

    it("rejects a non-numeric year", async () => {
      const res = await app.request("/tax/periods?year=abcd", {
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.code).toBe("INVALID_INPUT")
    })

    it("rejects an invalid status value", async () => {
      const res = await app.request("/tax/periods?status=BANANA", {
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.code).toBe("INVALID_INPUT")
    })

    it("passes a valid status through", async () => {
      vi.mocked(PeriodService.list).mockResolvedValueOnce(emptyListResult())

      const res = await app.request("/tax/periods?status=LOCKED", {
        headers: authHeaderFor("Admin"),
      })

      expect(res.status).toBe(200)
      expect(PeriodService.list).toHaveBeenCalledWith(
        expect.objectContaining({ status: "LOCKED" })
      )
    })

    it("returns periods, quarters, range, and count in the response body", async () => {
      vi.mocked(PeriodService.list).mockResolvedValueOnce(
        emptyListResult({
          periods: [periodView("2026-01")],
          quarters: [
            {
              quarter: "2026-Q1",
              year: 2026,
              status: "OPEN",
              months: ["2026-01", "2026-02", "2026-03"],
              lockedMonths: [],
            },
          ],
          count: 1,
        })
      )

      const res = await app.request("/tax/periods", {
        headers: authHeaderFor("Admin"),
      })
      const data = await res.json()

      expect(data.data).toHaveProperty("periods")
      expect(data.data).toHaveProperty("quarters")
      expect(data.data).toHaveProperty("range")
      expect(data.data).toHaveProperty("count")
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
      const res = await app.request("/tax/periods/nope", {
        headers: authHeaderFor("Admin"),
      })
      expect(res.status).toBe(404)
      const data = await res.json()
      expect(data.code).toBe("NOT_FOUND")
    })
  })
})
