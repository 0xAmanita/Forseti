import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { PutCommand } from "@aws-sdk/lib-dynamodb"

vi.mock("../../utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "APP_TABLE") return "ph-tax-table-test"
      return ""
    }),
    isDevelopment: () => true,
  },
}))

const loggerError = vi.fn()
vi.mock("../../utils/logger", () => ({
  logger: {
    error: loggerError,
    warn: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
  },
}))

// Keep the real command classes so `instanceof` assertions on captured
// calls still work; only the network-facing `send` is faked.
const mockSend = vi.hoisted(() => vi.fn())
vi.mock("@aws-sdk/lib-dynamodb", async () => {
  const actual = await vi.importActual<Record<string, unknown>>(
    "@aws-sdk/lib-dynamodb"
  )
  return {
    ...actual,
    DynamoDBDocumentClient: {
      from: vi.fn(() => ({ send: mockSend })),
    },
  }
})

const { AuditService } = await import("../audit.service")

const actor = {
  userId: "user-1",
  email: "accountant@company.com",
  role: "Accountant",
}

function afterView(overrides: Record<string, unknown> = {}) {
  return {
    period: "2026-01",
    year: 2026,
    month: 1,
    quarter: 1,
    periodStart: "2026-01-01",
    periodEnd: "2026-01-31",
    status: "LOCKED",
    version: 1,
    lockedAt: "2026-08-09T04:00:00.000Z",
    lockedBy: actor.userId,
    lockCount: 1,
    unlockCount: 0,
    ...overrides,
  }
}

describe("AuditService.logPeriodLocked", () => {
  beforeEach(() => {
    mockSend.mockReset()
    loggerError.mockClear()
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-09T04:00:00.000Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("writes a PutCommand keyed by AUDITLOG#<period>", async () => {
    mockSend.mockResolvedValueOnce({})

    await AuditService.logPeriodLocked({
      period: "2026-01",
      requestCode: "2026-01",
      scope: "MONTH",
      monthsInRequest: ["2026-01"],
      before: { status: "OPEN", version: 0 },
      after: afterView(),
      actor,
    })

    expect(mockSend).toHaveBeenCalledOnce()
    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(PutCommand)
    expect(command.input.TableName).toBe("ph-tax-table-test")
    expect(command.input.Item.PK).toBe("AUDITLOG#2026-01")
    expect(command.input.Item.SK).toMatch(/^LOG#/)
  })

  it("fans out to GSI2/GSI3/GSI4 for event-type/actor/resource queries", async () => {
    mockSend.mockResolvedValueOnce({})

    await AuditService.logPeriodLocked({
      period: "2026-01",
      requestCode: "2026-01",
      scope: "MONTH",
      monthsInRequest: ["2026-01"],
      before: { status: "OPEN", version: 0 },
      after: afterView(),
      actor,
    })

    const item = mockSend.mock.calls[0][0].input.Item
    expect(item.GSI2PK).toBe("AUDITLOG#EVENTTYPE#PERIOD_LOCKED")
    expect(item.GSI3PK).toBe(`AUDITLOG#ACTOR#${actor.userId}`)
    expect(item.GSI4PK).toBe("AUDITLOG#RESOURCE#AccountingPeriod")
  })

  it("sets ttl to ~10 years from now (within a 1-day band)", async () => {
    mockSend.mockResolvedValueOnce({})

    await AuditService.logPeriodLocked({
      period: "2026-01",
      requestCode: "2026-01",
      scope: "MONTH",
      monthsInRequest: ["2026-01"],
      before: { status: "OPEN", version: 0 },
      after: afterView(),
      actor,
    })

    const item = mockSend.mock.calls[0][0].input.Item
    const expectedTtl = Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 60 * 60
    expect(item.ttl).toBeGreaterThan(expectedTtl - 86400)
    expect(item.ttl).toBeLessThan(expectedTtl + 86400)
  })

  it("resolves without rethrowing when DynamoDB rejects, and logs the error", async () => {
    mockSend.mockRejectedValueOnce(new Error("throughput exceeded"))

    await expect(
      AuditService.logPeriodLocked({
        period: "2026-01",
        requestCode: "2026-01",
        scope: "MONTH",
        monthsInRequest: ["2026-01"],
        before: { status: "OPEN", version: 0 },
        after: afterView(),
        actor,
      })
    ).resolves.toBeUndefined()

    expect(loggerError).toHaveBeenCalled()
  })
})

describe("AuditService.logPeriodUnlocked", () => {
  beforeEach(() => {
    mockSend.mockReset()
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-09T04:00:00.000Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("writes an UNLOCK event carrying the mandatory reason in metadata", async () => {
    mockSend.mockResolvedValueOnce({})

    await AuditService.logPeriodUnlocked({
      period: "2026-01",
      requestCode: "2026-01",
      scope: "MONTH",
      monthsInRequest: ["2026-01"],
      reason: "BIR assessment adjustment",
      before: {
        status: "LOCKED",
        version: 1,
        lockedAt: "2026-02-01T00:00:00.000Z",
        lockedBy: actor.userId,
      },
      after: afterView({
        status: "OPEN",
        version: 2,
        unlockedAt: "2026-08-09T04:00:00.000Z",
        unlockedBy: actor.userId,
      }),
      actor,
    })

    const item = mockSend.mock.calls[0][0].input.Item
    expect(item.eventType).toBe("PERIOD_UNLOCKED")
    expect(item.action).toBe("UNLOCK_PERIOD")
    expect(item.metadata.reason).toBe("BIR assessment adjustment")
  })
})
