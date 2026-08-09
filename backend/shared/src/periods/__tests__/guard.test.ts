import { describe, it, expect, vi, beforeEach } from "vitest"
import { AccountingPeriodRecord } from "../types"

const getByCode = vi.hoisted(() => vi.fn())
const getManyByCode = vi.hoisted(() => vi.fn())

vi.mock("../repository", () => ({
  PeriodLockRepository: { getByCode, getManyByCode },
}))

const {
  assertPeriodOpen,
  assertPeriodsOpen,
  getPeriodStatusForDate,
  PeriodLockedError,
} = await import("../guard")

function lockedRecord(
  overrides: Partial<AccountingPeriodRecord> = {}
): AccountingPeriodRecord {
  return {
    PK: "PERIOD#2026-01",
    SK: "PERIOD#METADATA",
    GSI1PK: "PERIOD",
    GSI1SK: "2026-01",
    entityType: "ACCOUNTING_PERIOD",
    period: "2026-01",
    year: 2026,
    month: 1,
    quarter: 1,
    periodStart: "2026-01-01",
    periodEnd: "2026-01-31",
    status: "LOCKED",
    version: 1,
    lockedAt: "2026-02-05T02:11:47.913Z",
    lockedBy: "user-1",
    lockedByEmail: "accountant@company.com",
    lockReason: "Q1 close",
    lockCount: 1,
    unlockCount: 0,
    createdAt: "2026-02-05T02:11:47.913Z",
    updatedAt: "2026-02-05T02:11:47.913Z",
    ...overrides,
  }
}

beforeEach(() => {
  getByCode.mockReset()
  getManyByCode.mockReset()
})

describe("assertPeriodOpen", () => {
  it("resolves when no record exists for the date's period", async () => {
    getByCode.mockResolvedValue(null)
    await expect(
      assertPeriodOpen("2026-01-05", "create sales invoice")
    ).resolves.toBeUndefined()
  })

  it("resolves when the record is OPEN", async () => {
    getByCode.mockResolvedValue(lockedRecord({ status: "OPEN" }))
    await expect(
      assertPeriodOpen("2026-01-05", "create sales invoice")
    ).resolves.toBeUndefined()
  })

  it("throws PeriodLockedError carrying period, lockedAt, lockedBy, lockReason, attemptedDate, action", async () => {
    getByCode.mockResolvedValue(lockedRecord())

    await expect(
      assertPeriodOpen("2026-01-05", "create sales invoice")
    ).rejects.toMatchObject({
      period: "2026-01",
      attemptedDate: "2026-01-05",
      action: "create sales invoice",
      lockedAt: "2026-02-05T02:11:47.913Z",
      lockedBy: "user-1",
      lockReason: "Q1 close",
    })
  })

  it("throws an instance of PeriodLockedError", async () => {
    getByCode.mockResolvedValue(lockedRecord())
    await expect(
      assertPeriodOpen("2026-01-05", "create sales invoice")
    ).rejects.toBeInstanceOf(PeriodLockedError)
  })
})

describe("assertPeriodsOpen", () => {
  it("throws naming the first locked period, evaluating in supplied order", async () => {
    getManyByCode.mockResolvedValue(
      new Map([
        ["2026-02", lockedRecord({ period: "2026-02", PK: "PERIOD#2026-02" })],
      ])
    )

    await expect(
      assertPeriodsOpen(["2026-01-05", "2026-02-05"], "create sales invoice")
    ).rejects.toMatchObject({ period: "2026-02" })
  })

  it("issues one BatchGetItem call with de-duplicated period codes", async () => {
    getManyByCode.mockResolvedValue(new Map())

    await assertPeriodsOpen(
      ["2026-01-05", "2026-01-20"],
      "create sales invoice"
    )

    expect(getManyByCode).toHaveBeenCalledTimes(1)
    expect(getManyByCode).toHaveBeenCalledWith(["2026-01"])
  })

  it("resolves without calling the repository when all dates are undefined/empty/null", async () => {
    await expect(
      assertPeriodsOpen([undefined, "", null], "create sales invoice")
    ).resolves.toBeUndefined()
    expect(getManyByCode).not.toHaveBeenCalled()
  })

  it("resolves without calling the repository for an empty array", async () => {
    await expect(
      assertPeriodsOpen([], "create sales invoice")
    ).resolves.toBeUndefined()
    expect(getManyByCode).not.toHaveBeenCalled()
  })

  it("propagates RangeError for a malformed date", async () => {
    await expect(
      assertPeriodsOpen(["not-a-date"], "create sales invoice")
    ).rejects.toThrow(RangeError)
  })
})

describe("getPeriodStatusForDate", () => {
  it("returns a synthetic OPEN status when no record exists", async () => {
    getByCode.mockResolvedValue(null)
    await expect(getPeriodStatusForDate("2026-01-05")).resolves.toEqual({
      period: "2026-01",
      status: "OPEN",
    })
  })
})
