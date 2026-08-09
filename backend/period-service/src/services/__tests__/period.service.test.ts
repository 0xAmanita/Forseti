import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  UpdateCommand,
  TransactWriteCommand,
  GetCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb"
import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from "@aws-sdk/client-dynamodb"

vi.mock("../../utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "APP_TABLE") return "ph-tax-table-test"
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

vi.mock("../audit.service", () => ({
  AuditService: {
    logPeriodLocked: vi.fn().mockResolvedValue(undefined),
    logPeriodUnlocked: vi.fn().mockResolvedValue(undefined),
  },
}))

// Keep the real command classes so `instanceof` assertions on captured
// calls still work; only the network-facing `send` is faked. This also
// covers @ph-tax/shared's PeriodLockRepository, which resolves the same
// mocked "@aws-sdk/lib-dynamodb" module.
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

const { PeriodService } = await import("../period.service")
const { AuditService } = await import("../audit.service")

const TABLE = "ph-tax-table-test"
const actor = {
  userId: "user-1",
  email: "accountant@company.com",
  role: "Accountant",
}

function storedRecord(period: string, overrides: Record<string, unknown> = {}) {
  const [yearStr, monthStr] = period.split("-")
  const year = Number(yearStr)
  const month = Number(monthStr)
  const quarter = Math.ceil(month / 3)
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()

  return {
    PK: `PERIOD#${period}`,
    SK: "PERIOD#METADATA",
    GSI1PK: "PERIOD",
    GSI1SK: period,
    entityType: "ACCOUNTING_PERIOD",
    period,
    year,
    month,
    quarter,
    periodStart: `${period}-01`,
    periodEnd: `${period}-${String(lastDay).padStart(2, "0")}`,
    status: "OPEN",
    version: 0,
    lockCount: 0,
    unlockCount: 0,
    ...overrides,
  }
}

beforeEach(() => {
  mockSend.mockReset()
  vi.mocked(AuditService.logPeriodLocked)
    .mockReset()
    .mockResolvedValue(undefined)
  vi.mocked(AuditService.logPeriodUnlocked)
    .mockReset()
    .mockResolvedValue(undefined)
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-08-09T04:00:00.000Z"))
})

afterEach(() => {
  vi.useRealTimers()
})

describe("PeriodService.lock", () => {
  it("locks a single month with no existing item", async () => {
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2026-01", {
        status: "LOCKED",
        version: 1,
        lockCount: 1,
        unlockCount: 0,
        lockedAt: "2026-08-09T04:00:00.000Z",
        lockedBy: actor.userId,
      }),
    })

    const result = await PeriodService.lock({
      requestCode: "2026-01",
      scope: "MONTH",
      months: ["2026-01"],
      actor,
    })

    expect(mockSend).toHaveBeenCalledOnce()
    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(UpdateCommand)
    expect(command.input.Key).toEqual({
      PK: "PERIOD#2026-01",
      SK: "PERIOD#METADATA",
    })

    expect(result).toHaveLength(1)
    expect(result[0].status).toBe("LOCKED")
    expect(result[0].version).toBe(1)
    expect(result[0].lockCount).toBe(1)
    expect(result[0].unlockCount).toBe(0)
  })

  it("includes lockReason in ExpressionAttributeValues when a reason is supplied", async () => {
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2026-01", {
        status: "LOCKED",
        version: 1,
        lockReason: "Q1 close",
      }),
    })

    await PeriodService.lock({
      requestCode: "2026-01",
      scope: "MONTH",
      months: ["2026-01"],
      reason: "Q1 close",
      actor,
    })

    const command = mockSend.mock.calls[0][0]
    expect(command.input.ExpressionAttributeValues[":lockReason"]).toBe(
      "Q1 close"
    )
    expect(command.input.UpdateExpression).toContain("lockReason = :lockReason")
  })

  it("REMOVEs any stale lockReason when no reason is supplied", async () => {
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2026-01", { status: "LOCKED", version: 1 }),
    })

    await PeriodService.lock({
      requestCode: "2026-01",
      scope: "MONTH",
      months: ["2026-01"],
      actor,
    })

    const command = mockSend.mock.calls[0][0]
    expect(command.input.UpdateExpression).toContain("REMOVE lockReason")
    expect(
      command.input.ExpressionAttributeValues[":lockReason"]
    ).toBeUndefined()
  })

  it("locks a quarter via a single TransactWriteCommand with 3 Update entries, each conditioned the same way", async () => {
    mockSend.mockResolvedValueOnce({}) // TransactWriteCommand
    mockSend.mockResolvedValueOnce({
      Responses: {
        [TABLE]: [
          storedRecord("2026-04", { status: "LOCKED", version: 1 }),
          storedRecord("2026-05", { status: "LOCKED", version: 1 }),
          storedRecord("2026-06", { status: "LOCKED", version: 1 }),
        ],
      },
    }) // BatchGetCommand from getManyByCode

    const result = await PeriodService.lock({
      requestCode: "2026-Q2",
      scope: "QUARTER",
      months: ["2026-04", "2026-05", "2026-06"],
      actor,
    })

    const transactCall = mockSend.mock.calls.find(
      (call) => call[0] instanceof TransactWriteCommand
    )
    expect(transactCall).toBeDefined()

    const items = transactCall![0].input.TransactItems
    expect(items).toHaveLength(3)
    expect(
      items.map(
        (item: { Update: { Key: { PK: string } } }) => item.Update.Key.PK
      )
    ).toEqual(["PERIOD#2026-04", "PERIOD#2026-05", "PERIOD#2026-06"])
    for (const item of items) {
      expect(item.Update.ConditionExpression).toBe(
        "attribute_not_exists(PK) OR #status = :open"
      )
    }

    expect(result.map((r) => r.period)).toEqual([
      "2026-04",
      "2026-05",
      "2026-06",
    ])
  })

  it("rejects locking a period that has not yet ended", async () => {
    await expect(
      PeriodService.lock({
        requestCode: "2026-09",
        scope: "MONTH",
        months: ["2026-09"],
        actor,
      })
    ).rejects.toMatchObject({ statusCode: 422, code: "PERIOD_NOT_YET_ENDED" })

    expect(mockSend).not.toHaveBeenCalled()
  })

  it("allows locking on the period's final day (inclusive boundary)", async () => {
    vi.setSystemTime(new Date("2026-08-31T04:00:00.000Z"))
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2026-08", { status: "LOCKED", version: 1 }),
    })

    await expect(
      PeriodService.lock({
        requestCode: "2026-08",
        scope: "MONTH",
        months: ["2026-08"],
        actor,
      })
    ).resolves.toHaveLength(1)
  })

  it("rejects locking before the period's final day", async () => {
    await expect(
      PeriodService.lock({
        requestCode: "2026-08",
        scope: "MONTH",
        months: ["2026-08"],
        actor,
      })
    ).rejects.toMatchObject({ statusCode: 422, code: "PERIOD_NOT_YET_ENDED" })
  })

  it("maps a ConditionalCheckFailedException to 409 PERIOD_ALREADY_LOCKED", async () => {
    mockSend.mockRejectedValueOnce(
      new ConditionalCheckFailedException({
        message: "already locked",
        $metadata: {},
      })
    )
    mockSend.mockResolvedValueOnce({
      Item: storedRecord("2026-01", {
        status: "LOCKED",
        version: 1,
        lockedAt: "2026-07-01T00:00:00.000Z",
        lockedBy: "other-user",
      }),
    })

    await expect(
      PeriodService.lock({
        requestCode: "2026-01",
        scope: "MONTH",
        months: ["2026-01"],
        actor,
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "PERIOD_ALREADY_LOCKED",
      details: {
        period: "2026-01",
        lockedAt: "2026-07-01T00:00:00.000Z",
        lockedBy: "other-user",
      },
    })

    expect(mockSend.mock.calls[1][0]).toBeInstanceOf(GetCommand)
  })

  it("maps a TransactionCanceledException to 409 naming only the conflicting month", async () => {
    mockSend.mockRejectedValueOnce(
      new TransactionCanceledException({
        message: "transaction cancelled",
        $metadata: {},
        CancellationReasons: [
          { Code: "None" },
          { Code: "ConditionalCheckFailed" },
          { Code: "None" },
        ],
      })
    )

    await expect(
      PeriodService.lock({
        requestCode: "2026-Q1",
        scope: "QUARTER",
        months: ["2026-01", "2026-02", "2026-03"],
        actor,
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "PERIOD_ALREADY_LOCKED",
      details: { period: "2026-Q1", conflictingPeriods: ["2026-02"] },
    })

    expect(mockSend).toHaveBeenCalledOnce()
  })

  it("writes one audit entry per month on success (3x for a quarter)", async () => {
    mockSend.mockResolvedValueOnce({})
    mockSend.mockResolvedValueOnce({
      Responses: {
        [TABLE]: [
          storedRecord("2026-04", { status: "LOCKED", version: 1 }),
          storedRecord("2026-05", { status: "LOCKED", version: 1 }),
          storedRecord("2026-06", { status: "LOCKED", version: 1 }),
        ],
      },
    })

    await PeriodService.lock({
      requestCode: "2026-Q2",
      scope: "QUARTER",
      months: ["2026-04", "2026-05", "2026-06"],
      actor,
    })

    expect(AuditService.logPeriodLocked).toHaveBeenCalledTimes(3)
  })

  it("still resolves successfully even if the audit write rejects", async () => {
    vi.mocked(AuditService.logPeriodLocked).mockRejectedValueOnce(
      new Error("audit down")
    )
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2026-01", { status: "LOCKED", version: 1 }),
    })

    await expect(
      PeriodService.lock({
        requestCode: "2026-01",
        scope: "MONTH",
        months: ["2026-01"],
        actor,
      })
    ).resolves.toHaveLength(1)
  })

  it("aliases reserved-word attributes", async () => {
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2026-01", { status: "LOCKED", version: 1 }),
    })

    await PeriodService.lock({
      requestCode: "2026-01",
      scope: "MONTH",
      months: ["2026-01"],
      actor,
    })

    const command = mockSend.mock.calls[0][0]
    expect(command.input.ExpressionAttributeNames).toMatchObject({
      "#status": "status",
      "#year": "year",
      "#month": "month",
      "#period": "period",
      "#version": "version",
    })
  })

  it("strips storage-only fields from the returned view", async () => {
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2026-01", { status: "LOCKED", version: 1 }),
    })

    const result = await PeriodService.lock({
      requestCode: "2026-01",
      scope: "MONTH",
      months: ["2026-01"],
      actor,
    })

    for (const key of ["PK", "SK", "GSI1PK", "GSI1SK", "entityType"]) {
      expect(result[0]).not.toHaveProperty(key)
    }
  })
})

describe("PeriodService.unlock", () => {
  it("unlocks a locked month", async () => {
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2026-01", {
        status: "OPEN",
        version: 2,
        lockCount: 1,
        unlockCount: 1,
        lockedAt: "2026-02-01T00:00:00.000Z",
        lockedBy: actor.userId,
        unlockedAt: "2026-08-09T04:00:00.000Z",
        unlockedBy: actor.userId,
        unlockReason: "correction",
      }),
    })

    const result = await PeriodService.unlock({
      requestCode: "2026-01",
      scope: "MONTH",
      months: ["2026-01"],
      reason: "correction",
      actor,
    })

    expect(result[0].status).toBe("OPEN")
    expect(result[0].unlockCount).toBe(1)
    expect(result[0].version).toBe(2)
  })

  it("never touches lockedAt/lockedBy/lockReason in its UpdateExpression", async () => {
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2026-01", { status: "OPEN", version: 2 }),
    })

    await PeriodService.unlock({
      requestCode: "2026-01",
      scope: "MONTH",
      months: ["2026-01"],
      reason: "correction",
      actor,
    })

    const command = mockSend.mock.calls[0][0]
    // Negative lookbehind excludes unlockedAt/unlockedBy/unlockReason,
    // which legitimately appear in this same UpdateExpression.
    expect(command.input.UpdateExpression).not.toMatch(
      /(?<!un)(lockedAt|lockedBy|lockReason)/
    )
  })

  it("maps unlocking an already-OPEN period to 409 with exists:true", async () => {
    mockSend.mockRejectedValueOnce(
      new ConditionalCheckFailedException({
        message: "not locked",
        $metadata: {},
      })
    )
    mockSend.mockResolvedValueOnce({
      Item: storedRecord("2026-01", { status: "OPEN", version: 1 }),
    })

    await expect(
      PeriodService.unlock({
        requestCode: "2026-01",
        scope: "MONTH",
        months: ["2026-01"],
        reason: "correction",
        actor,
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "PERIOD_NOT_LOCKED",
      details: { period: "2026-01", status: "OPEN", exists: true },
    })
  })

  it("maps unlocking a never-touched period to 409 with exists:false", async () => {
    mockSend.mockRejectedValueOnce(
      new ConditionalCheckFailedException({
        message: "not locked",
        $metadata: {},
      })
    )
    mockSend.mockResolvedValueOnce({})

    await expect(
      PeriodService.unlock({
        requestCode: "2026-05",
        scope: "MONTH",
        months: ["2026-05"],
        reason: "correction",
        actor,
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "PERIOD_NOT_LOCKED",
      details: { period: "2026-05", status: "OPEN", exists: false },
    })
  })

  it("lists every non-locked month as a conflict when unlocking a quarter", async () => {
    mockSend.mockRejectedValueOnce(
      new TransactionCanceledException({
        message: "transaction cancelled",
        $metadata: {},
        CancellationReasons: [
          { Code: "ConditionalCheckFailed" },
          { Code: "None" },
          { Code: "ConditionalCheckFailed" },
        ],
      })
    )

    await expect(
      PeriodService.unlock({
        requestCode: "2026-Q1",
        scope: "QUARTER",
        months: ["2026-01", "2026-02", "2026-03"],
        reason: "correction",
        actor,
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "PERIOD_NOT_LOCKED",
      details: {
        period: "2026-Q1",
        conflictingPeriods: ["2026-01", "2026-03"],
      },
    })
  })

  it("rejects an empty reason before touching DynamoDB", async () => {
    await expect(
      PeriodService.unlock({
        requestCode: "2026-01",
        scope: "MONTH",
        months: ["2026-01"],
        reason: "   ",
        actor,
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })

    expect(mockSend).not.toHaveBeenCalled()
  })

  it("writes one audit entry per month with the reason recorded", async () => {
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2026-01", { status: "OPEN", version: 2 }),
    })

    await PeriodService.unlock({
      requestCode: "2026-01",
      scope: "MONTH",
      months: ["2026-01"],
      reason: "correction",
      actor,
    })

    expect(AuditService.logPeriodUnlocked).toHaveBeenCalledTimes(1)
    expect(AuditService.logPeriodUnlocked).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "correction" })
    )
  })

  it("allows unlocking a period regardless of date (future-dated included)", async () => {
    mockSend.mockResolvedValueOnce({
      Attributes: storedRecord("2027-12", { status: "OPEN", version: 2 }),
    })

    await expect(
      PeriodService.unlock({
        requestCode: "2027-12",
        scope: "MONTH",
        months: ["2027-12"],
        reason: "reopen",
        actor,
      })
    ).resolves.toHaveLength(1)
  })
})

describe("PeriodService.list", () => {
  it("defaults to the current year when no params are supplied", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })

    const result = await PeriodService.list({})

    expect(result.range).toEqual({ from: "2026-01", to: "2026-12" })
    expect(result.periods).toHaveLength(12)
  })

  it("synthesises OPEN rows for months with no stored record", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [
        storedRecord("2026-03", {
          status: "LOCKED",
          version: 1,
          createdAt: "2026-04-01T00:00:00.000Z",
        }),
        storedRecord("2026-07", {
          status: "LOCKED",
          version: 1,
          createdAt: "2026-08-01T00:00:00.000Z",
        }),
      ],
    })

    const result = await PeriodService.list({})

    const synthetic = result.periods.filter((p) => p.status === "OPEN")
    expect(synthetic).toHaveLength(10)
    for (const period of synthetic) {
      expect(period.version).toBe(0)
      expect(period.createdAt).toBeUndefined()
    }
  })

  it("resolves the window from an explicit year", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })

    const result = await PeriodService.list({ year: 2025 })

    expect(result.range).toEqual({ from: "2025-01", to: "2025-12" })
  })

  it("crosses a year boundary when from/to are both supplied", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })

    const result = await PeriodService.list({ from: "2025-11", to: "2026-02" })

    expect(result.periods.map((p) => p.period)).toEqual([
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ])
  })

  it("rejects an inverted range", async () => {
    await expect(
      PeriodService.list({ from: "2026-06", to: "2026-01" })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })

    expect(mockSend).not.toHaveBeenCalled()
  })

  it("rejects a range spanning more than 120 months", async () => {
    await expect(
      PeriodService.list({ from: "2000-01", to: "2026-12" })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "INVALID_INPUT",
      details: { maxMonths: 120 },
    })
  })

  it("filters to only locked rows, excluding synthetic OPEN months", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedRecord("2026-03", { status: "LOCKED", version: 1 })],
    })

    const result = await PeriodService.list({ status: "LOCKED" })

    expect(result.periods).toHaveLength(1)
    expect(result.periods[0].period).toBe("2026-03")
  })

  it("includes synthetic never-locked months when filtering by OPEN", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedRecord("2026-03", { status: "LOCKED", version: 1 })],
    })

    const result = await PeriodService.list({ status: "OPEN" })

    expect(result.periods).toHaveLength(11)
    expect(result.periods.every((p) => p.status === "OPEN")).toBe(true)
  })

  it("rolls up a fully-locked quarter", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [
        storedRecord("2026-01", { status: "LOCKED", version: 1 }),
        storedRecord("2026-02", { status: "LOCKED", version: 1 }),
        storedRecord("2026-03", { status: "LOCKED", version: 1 }),
      ],
    })

    const result = await PeriodService.list({ year: 2026 })

    const q1 = result.quarters.find((q) => q.quarter === "2026-Q1")
    expect(q1).toMatchObject({
      quarter: "2026-Q1",
      year: 2026,
      status: "LOCKED",
      months: ["2026-01", "2026-02", "2026-03"],
      lockedMonths: ["2026-01", "2026-02", "2026-03"],
    })
  })

  it("rolls up a partially-locked quarter", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedRecord("2026-02", { status: "LOCKED", version: 1 })],
    })

    const result = await PeriodService.list({ year: 2026 })

    const q1 = result.quarters.find((q) => q.quarter === "2026-Q1")
    expect(q1?.status).toBe("PARTIALLY_LOCKED")
    expect(q1?.lockedMonths).toEqual(["2026-02"])
  })

  it("rolls up an untouched quarter as OPEN", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })

    const result = await PeriodService.list({ year: 2026 })

    const q1 = result.quarters.find((q) => q.quarter === "2026-Q1")
    expect(q1?.status).toBe("OPEN")
    expect(q1?.lockedMonths).toEqual([])
  })

  it("queries GSI1 with the expected shape", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })

    await PeriodService.list({ year: 2026 })

    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(QueryCommand)
    expect(command.input).toMatchObject({
      IndexName: "GSI1",
      KeyConditionExpression:
        "GSI1PK = :gsi1pk AND GSI1SK BETWEEN :from AND :to",
      ExpressionAttributeValues: {
        ":gsi1pk": "PERIOD",
        ":from": "2026-01",
        ":to": "2026-12",
      },
      ScanIndexForward: true,
    })
  })
})
