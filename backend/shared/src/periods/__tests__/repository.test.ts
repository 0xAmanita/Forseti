import { describe, it, expect, vi, beforeEach } from "vitest"
import { AccountingPeriodRecord } from "../types"

const send = vi.hoisted(() => vi.fn())

vi.mock("@aws-sdk/client-dynamodb", () => ({
  DynamoDBClient: class {},
}))

vi.mock("@aws-sdk/lib-dynamodb", () => ({
  DynamoDBDocumentClient: { from: () => ({ send }) },
  GetCommand: class {
    input: unknown
    constructor(input: unknown) {
      this.input = input
    }
  },
  BatchGetCommand: class {
    input: unknown
    constructor(input: unknown) {
      this.input = input
    }
  },
  QueryCommand: class {
    input: unknown
    constructor(input: unknown) {
      this.input = input
    }
  },
}))

process.env.APP_TABLE = "ph-tax-table-test"
process.env.REGION = "us-east-1"

const { PeriodLockRepository } = await import("../repository")

function row(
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
    status: "OPEN",
    version: 1,
    lockCount: 0,
    unlockCount: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("PeriodLockRepository", () => {
  beforeEach(() => {
    send.mockReset()
  })

  describe("getByCode", () => {
    it("issues a GetCommand keyed on PERIOD#<code> / PERIOD#METADATA", async () => {
      send.mockResolvedValue({ Item: row() })

      await PeriodLockRepository.getByCode("2026-01")

      expect(send).toHaveBeenCalledTimes(1)
      const { input } = send.mock.calls[0][0]
      expect(input.Key).toEqual({ PK: "PERIOD#2026-01", SK: "PERIOD#METADATA" })
      expect(input.TableName).toBe("ph-tax-table-test")
    })

    it("returns null on an empty response", async () => {
      send.mockResolvedValue({})

      const result = await PeriodLockRepository.getByCode("2026-01")

      expect(result).toBeNull()
    })
  })

  describe("getManyByCode", () => {
    it("de-duplicates period codes before building BatchGetItem keys", async () => {
      send.mockResolvedValue({ Responses: { "ph-tax-table-test": [] } })

      await PeriodLockRepository.getManyByCode([
        "2026-01",
        "2026-01",
        "2026-02",
      ])

      expect(send).toHaveBeenCalledTimes(1)
      const { input } = send.mock.calls[0][0]
      expect(input.RequestItems["ph-tax-table-test"].Keys).toHaveLength(2)
    })

    it("chunks 150 codes into two BatchGetCommand calls of 100 and 50", async () => {
      send.mockResolvedValue({ Responses: { "ph-tax-table-test": [] } })

      const codes = Array.from({ length: 150 }, (_, i) => {
        const month = String((i % 12) + 1).padStart(2, "0")
        const year = 2000 + Math.floor(i / 12)
        return `${year}-${month}`
      })

      await PeriodLockRepository.getManyByCode(codes)

      expect(send).toHaveBeenCalledTimes(2)
      const firstKeys =
        send.mock.calls[0][0].input.RequestItems["ph-tax-table-test"].Keys
      const secondKeys =
        send.mock.calls[1][0].input.RequestItems["ph-tax-table-test"].Keys
      expect(firstKeys).toHaveLength(100)
      expect(secondKeys).toHaveLength(50)
    })

    it("retries UnprocessedKeys once and merges the result", async () => {
      send
        .mockResolvedValueOnce({
          Responses: { "ph-tax-table-test": [row({ period: "2026-01" })] },
          UnprocessedKeys: {
            "ph-tax-table-test": {
              Keys: [{ PK: "PERIOD#2026-02", SK: "PERIOD#METADATA" }],
            },
          },
        })
        .mockResolvedValueOnce({
          Responses: {
            "ph-tax-table-test": [
              row({
                period: "2026-02",
                PK: "PERIOD#2026-02",
                GSI1SK: "2026-02",
              }),
            ],
          },
        })

      const result = await PeriodLockRepository.getManyByCode([
        "2026-01",
        "2026-02",
      ])

      expect(send).toHaveBeenCalledTimes(2)
      expect(result.size).toBe(2)
      expect(result.get("2026-01")?.period).toBe("2026-01")
      expect(result.get("2026-02")?.period).toBe("2026-02")
    })
  })

  describe("listByRange", () => {
    it("queries GSI1 with a GSI1SK BETWEEN condition, ascending", async () => {
      send.mockResolvedValue({ Items: [] })

      await PeriodLockRepository.listByRange("2026-01", "2026-06")

      const { input } = send.mock.calls[0][0]
      expect(input.IndexName).toBe("GSI1")
      expect(input.KeyConditionExpression).toBe(
        "GSI1PK = :gsi1pk AND GSI1SK BETWEEN :from AND :to"
      )
      expect(input.ExpressionAttributeValues).toEqual({
        ":gsi1pk": "PERIOD",
        ":from": "2026-01",
        ":to": "2026-06",
      })
      expect(input.ScanIndexForward).toBe(true)
    })
  })
})
