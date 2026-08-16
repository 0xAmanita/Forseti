import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  QueryCommand,
  PutCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb"
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb"
import { TransactionCanceledException } from "@aws-sdk/client-dynamodb"

// Mock config
vi.mock("../../utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "APP_TABLE") return "ph-tax-table"
      return ""
    }),
    isDevelopment: () => true,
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

// Mock DynamoDB Document Client - keep the real command classes so
// `instanceof` assertions on the captured calls still work, only the
// network-facing `send` is faked.
const mockSend = vi.hoisted(() => vi.fn())
vi.mock("@aws-sdk/lib-dynamodb", async () => {
  const actual = await vi.importActual<Record<string, unknown>>(
    "@aws-sdk/lib-dynamodb"
  )
  return {
    ...actual,
    DynamoDBDocumentClient: {
      from: vi.fn(() => ({
        send: mockSend,
      })),
    },
  }
})

const { TaxRateService } = await import("../tax-rate.service")

// Helper to build a raw stored item as DynamoDB would return it, with the
// single-table PK/SK baked in alongside the domain fields.
function storedItem(
  rateKey: string,
  effectiveFrom: string,
  effectiveTo: string | null,
  rate: number
) {
  return {
    PK: `TAXRATE#${rateKey}`,
    SK: `RATE#${effectiveFrom}`,
    entityType: "TAX_RATE",
    rateKey,
    effectiveFrom,
    effectiveTo,
    rate,
    createdBy: "admin",
    createdAt: "2024-01-01T00:00:00.000Z",
  }
}

describe("TaxRateService.resolveRate", () => {
  beforeEach(() => {
    mockSend.mockReset()
  })

  it("returns null when no version matches", async () => {
    mockSend.mockResolvedValue({ Items: [] })

    const result = await TaxRateService.resolveRate("VAT", "2026-01-01")

    expect(result).toBeNull()
    expect(mockSend).toHaveBeenCalledOnce()
    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(QueryCommand)
    expect(command.input).toMatchObject({
      TableName: "ph-tax-table",
      KeyConditionExpression: "PK = :pk AND SK <= :sk",
      ExpressionAttributeValues: {
        ":pk": "TAXRATE#VAT",
        ":sk": "RATE#2026-01-01",
      },
      ScanIndexForward: false,
      Limit: 1,
    })
  })

  it("returns the open-ended version covering the date, stripped of PK/SK/entityType", async () => {
    mockSend.mockResolvedValue({
      Items: [storedItem("VAT", "2024-01-01", null, 0.12)],
    })

    const result = await TaxRateService.resolveRate("VAT", "2026-07-30")

    expect(result?.rate).toBe(0.12)
    expect(result).not.toHaveProperty("PK")
    expect(result).not.toHaveProperty("SK")
    expect(result).not.toHaveProperty("entityType")
  })

  it("returns null when the found version's effectiveTo equals asOfDate (exclusive boundary)", async () => {
    mockSend.mockResolvedValue({
      Items: [storedItem("VAT", "2024-01-01", "2026-07-30", 0.12)],
    })

    const result = await TaxRateService.resolveRate("VAT", "2026-07-30")

    expect(result).toBeNull()
  })

  it("returns the version when asOfDate is one day before the exclusive effectiveTo", async () => {
    mockSend.mockResolvedValue({
      Items: [storedItem("VAT", "2024-01-01", "2026-07-30", 0.12)],
    })

    const result = await TaxRateService.resolveRate("VAT", "2026-07-29")

    expect(result?.rate).toBe(0.12)
  })

  it("builds the PK from a compound EWT#<atcCode> rateKey", async () => {
    mockSend.mockResolvedValue({ Items: [] })

    await TaxRateService.resolveRate("EWT#WC160", "2026-01-01")

    const command = mockSend.mock.calls[0][0]
    expect(command.input.ExpressionAttributeValues[":pk"]).toBe(
      "TAXRATE#EWT#WC160"
    )
  })
})

describe("TaxRateService.createRate - input validation", () => {
  beforeEach(() => {
    mockSend.mockReset()
  })

  it("rejects an empty rateKey", async () => {
    await expect(
      TaxRateService.createRate({
        rateKey: "",
        effectiveFrom: "2024-01-01",
        rate: 0.12,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
    expect(mockSend).not.toHaveBeenCalled()
  })

  it("rejects a negative rate", async () => {
    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        rate: -0.1,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
  })

  it("rejects a non-numeric rate", async () => {
    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        rate: "0.12" as unknown as number,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
  })

  it("rejects a non-finite rate", async () => {
    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        rate: Infinity,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
  })

  it("rejects a malformed effectiveFrom", async () => {
    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "01-01-2024",
        rate: 0.12,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
  })

  it("rejects a calendar-invalid effectiveFrom (Feb 30)", async () => {
    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2024-02-30",
        rate: 0.12,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
  })

  it("rejects a malformed effectiveTo", async () => {
    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        effectiveTo: "not-a-date",
        rate: 0.12,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
  })

  it("rejects effectiveFrom >= effectiveTo", async () => {
    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2024-06-01",
        effectiveTo: "2024-01-01",
        rate: 0.12,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
  })

  it("rejects effectiveFrom === effectiveTo (zero-length range)", async () => {
    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        effectiveTo: "2024-01-01",
        rate: 0.12,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
  })
})

describe("TaxRateService.createRate - first version for a rateKey", () => {
  beforeEach(() => {
    mockSend.mockReset()
  })

  it("plain-inserts when no versions exist yet, keyed by PK/SK", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] }) // listVersions
    mockSend.mockResolvedValueOnce({}) // PutCommand

    const result = await TaxRateService.createRate({
      rateKey: "VAT",
      effectiveFrom: "2024-01-01",
      rate: 0.12,
      createdBy: "admin",
    })

    expect(mockSend).toHaveBeenCalledTimes(2)

    const listCall = mockSend.mock.calls[0][0]
    expect(listCall).toBeInstanceOf(QueryCommand)
    expect(listCall.input).toMatchObject({
      TableName: "ph-tax-table",
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": "TAXRATE#VAT" },
    })

    const putCall = mockSend.mock.calls[1][0]
    expect(putCall).toBeInstanceOf(PutCommand)
    expect(putCall.input).toMatchObject({
      TableName: "ph-tax-table",
      ConditionExpression: "attribute_not_exists(PK)",
    })
    expect(putCall.input.Item).toMatchObject({
      PK: "TAXRATE#VAT",
      SK: "RATE#2024-01-01",
      entityType: "TAX_RATE",
      rateKey: "VAT",
      effectiveFrom: "2024-01-01",
      effectiveTo: null,
      rate: 0.12,
      createdBy: "admin",
    })

    // The returned domain object never leaks the storage-only fields.
    expect(result.effectiveTo).toBeNull()
    expect(result).not.toHaveProperty("PK")
    expect(result).not.toHaveProperty("SK")
    expect(result).not.toHaveProperty("entityType")
  })

  it("builds a compound PK for an EWT#<atcCode> rateKey", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })
    mockSend.mockResolvedValueOnce({})

    await TaxRateService.createRate({
      rateKey: "EWT#WC160",
      effectiveFrom: "2024-01-01",
      rate: 0.02,
      createdBy: "admin",
    })

    const putCall = mockSend.mock.calls[1][0]
    expect(putCall.input.Item.PK).toBe("TAXRATE#EWT#WC160")
  })

  it("omits the description field entirely when not provided", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })
    mockSend.mockResolvedValueOnce({})

    await TaxRateService.createRate({
      rateKey: "VAT",
      effectiveFrom: "2024-01-01",
      rate: 0.12,
      createdBy: "admin",
    })

    const putCall = mockSend.mock.calls[1][0]
    expect("description" in putCall.input.Item).toBe(false)
  })

  it("includes the description field when provided", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })
    mockSend.mockResolvedValueOnce({})

    await TaxRateService.createRate({
      rateKey: "EWT#WC160",
      effectiveFrom: "2024-01-01",
      rate: 0.02,
      description: "Income payments to certain contractors",
      createdBy: "admin",
    })

    const putCall = mockSend.mock.calls[1][0]
    expect(putCall.input.Item.description).toBe(
      "Income payments to certain contractors"
    )
  })

  it("stores an explicit effectiveTo when the new version is bounded", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })
    mockSend.mockResolvedValueOnce({})

    await TaxRateService.createRate({
      rateKey: "VAT",
      effectiveFrom: "2024-01-01",
      effectiveTo: "2025-01-01",
      rate: 0.12,
      createdBy: "admin",
    })

    const putCall = mockSend.mock.calls[1][0]
    expect(putCall.input.Item.effectiveTo).toBe("2025-01-01")
    expect(putCall.input.Item.SK).toBe("RATE#2024-01-01")
  })
})

describe("TaxRateService.createRate - auto-close", () => {
  beforeEach(() => {
    mockSend.mockReset()
  })

  it("auto-closes the currently-open version via TransactWriteItems when the new version is open-ended", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedItem("VAT", "2024-01-01", null, 0.12)],
    })
    mockSend.mockResolvedValueOnce({}) // TransactWriteCommand

    const result = await TaxRateService.createRate({
      rateKey: "VAT",
      effectiveFrom: "2027-01-01",
      rate: 0.15,
      createdBy: "admin",
    })

    expect(mockSend).toHaveBeenCalledTimes(2)
    const transactCall = mockSend.mock.calls[1][0]
    expect(transactCall).toBeInstanceOf(TransactWriteCommand)

    const items = transactCall.input.TransactItems
    expect(items).toHaveLength(2)

    expect(items[0].Update).toMatchObject({
      TableName: "ph-tax-table",
      Key: { PK: "TAXRATE#VAT", SK: "RATE#2024-01-01" },
      UpdateExpression: "SET effectiveTo = :newEffectiveTo",
      ConditionExpression: "effectiveTo = :expectedCurrentEffectiveTo",
    })
    expect(items[0].Update.ExpressionAttributeValues).toEqual({
      ":newEffectiveTo": "2027-01-01",
      ":expectedCurrentEffectiveTo": null,
    })

    expect(items[1].Put).toMatchObject({
      TableName: "ph-tax-table",
      ConditionExpression: "attribute_not_exists(PK)",
    })
    expect(items[1].Put.Item).toMatchObject({
      PK: "TAXRATE#VAT",
      SK: "RATE#2027-01-01",
      rateKey: "VAT",
      effectiveFrom: "2027-01-01",
      effectiveTo: null,
      rate: 0.15,
    })

    expect(result.rateKey).toBe("VAT")
    expect(result.effectiveFrom).toBe("2027-01-01")
  })

  it("targets only the currently-open version when older, already-closed versions also exist", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [
        storedItem("VAT", "2020-01-01", "2024-01-01", 0.1),
        storedItem("VAT", "2024-01-01", null, 0.12),
      ],
    })
    mockSend.mockResolvedValueOnce({})

    await TaxRateService.createRate({
      rateKey: "VAT",
      effectiveFrom: "2027-01-01",
      rate: 0.15,
      createdBy: "admin",
    })

    const transactCall = mockSend.mock.calls[1][0]
    expect(transactCall.input.TransactItems[0].Update.Key).toEqual({
      PK: "TAXRATE#VAT",
      SK: "RATE#2024-01-01",
    })
  })

  it("auto-closes the currently-open version via TransactWriteItems when the new version is bounded", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedItem("VAT", "2024-01-01", null, 0.12)],
    })
    mockSend.mockResolvedValueOnce({}) // TransactWriteCommand

    const result = await TaxRateService.createRate({
      rateKey: "VAT",
      effectiveFrom: "2027-01-01",
      effectiveTo: "2027-06-01",
      rate: 0.15,
      createdBy: "admin",
    })

    expect(mockSend).toHaveBeenCalledTimes(2)
    const transactCall = mockSend.mock.calls[1][0]
    expect(transactCall).toBeInstanceOf(TransactWriteCommand)

    const items = transactCall.input.TransactItems
    expect(items).toHaveLength(2)

    expect(items[0].Update).toMatchObject({
      TableName: "ph-tax-table",
      Key: { PK: "TAXRATE#VAT", SK: "RATE#2024-01-01" },
      UpdateExpression: "SET effectiveTo = :newEffectiveTo",
      ConditionExpression: "effectiveTo = :expectedCurrentEffectiveTo",
    })
    expect(items[0].Update.ExpressionAttributeValues).toEqual({
      ":newEffectiveTo": "2027-01-01",
      ":expectedCurrentEffectiveTo": null,
    })

    expect(items[1].Put).toMatchObject({
      TableName: "ph-tax-table",
      ConditionExpression: "attribute_not_exists(PK)",
    })
    expect(items[1].Put.Item).toMatchObject({
      PK: "TAXRATE#VAT",
      SK: "RATE#2027-01-01",
      rateKey: "VAT",
      effectiveFrom: "2027-01-01",
      effectiveTo: "2027-06-01",
      rate: 0.15,
    })

    expect(result.rateKey).toBe("VAT")
    expect(result.effectiveFrom).toBe("2027-01-01")
    expect(result.effectiveTo).toBe("2027-06-01")
  })

  it("returns null when resolving a rate for a date after a bounded version's effectiveTo", async () => {
    // When a bounded version expires, resolveRate returns null for dates on or after effectiveTo
    mockSend.mockResolvedValueOnce({
      Items: [storedItem("VAT", "2027-01-01", "2027-06-01", 0.15)],
    })

    const result = await TaxRateService.resolveRate("VAT", "2027-07-01")
    expect(result).toBeNull()
  })
})

describe("TaxRateService.createRate - overlap rejection", () => {
  beforeEach(() => {
    mockSend.mockReset()
  })

  it("rejects a backdated bounded version that overlaps an open-ended version", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedItem("VAT", "2024-01-01", null, 0.12)],
    })

    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2023-01-01",
        effectiveTo: "2025-01-01",
        rate: 0.1,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" })

    // Overlap is detected purely from the listVersions read - no write attempted.
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it("rejects two bounded versions that overlap each other", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedItem("EWT#WC160", "2024-01-01", "2025-01-01", 0.02)],
    })

    await expect(
      TaxRateService.createRate({
        rateKey: "EWT#WC160",
        effectiveFrom: "2024-06-01",
        effectiveTo: "2024-12-01",
        rate: 0.03,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" })
  })

  it("rejects a duplicate effectiveFrom against an existing open version", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedItem("VAT", "2024-01-01", null, 0.12)],
    })

    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        rate: 0.15,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" })
  })

  it("allows a bounded version starting exactly when the previous one ends (adjacent, half-open, not overlapping)", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedItem("EWT#WC160", "2024-01-01", "2025-01-01", 0.02)],
    })
    mockSend.mockResolvedValueOnce({}) // PutCommand

    await TaxRateService.createRate({
      rateKey: "EWT#WC160",
      effectiveFrom: "2025-01-01",
      effectiveTo: "2025-06-01",
      rate: 0.03,
      createdBy: "admin",
    })

    expect(mockSend).toHaveBeenCalledTimes(2)
    expect(mockSend.mock.calls[1][0]).toBeInstanceOf(PutCommand)
  })

  it("allows a bounded version ending exactly when an existing version begins (adjacent from the other side)", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedItem("EWT#WC160", "2025-01-01", "2025-06-01", 0.03)],
    })
    mockSend.mockResolvedValueOnce({})

    await TaxRateService.createRate({
      rateKey: "EWT#WC160",
      effectiveFrom: "2024-01-01",
      effectiveTo: "2025-01-01",
      rate: 0.02,
      createdBy: "admin",
    })

    expect(mockSend).toHaveBeenCalledTimes(2)
    expect(mockSend.mock.calls[1][0]).toBeInstanceOf(PutCommand)
  })
})

describe("TaxRateService.createRate - concurrent write races", () => {
  beforeEach(() => {
    mockSend.mockReset()
  })

  it("maps a ConditionalCheckFailedException on a plain insert to 409", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })
    mockSend.mockRejectedValueOnce(
      new ConditionalCheckFailedException({
        message: "already exists",
        $metadata: {},
      })
    )

    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        rate: 0.12,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" })
  })

  it("maps a TransactionCanceledException on auto-close to 409", async () => {
    mockSend.mockResolvedValueOnce({
      Items: [storedItem("VAT", "2024-01-01", null, 0.12)],
    })
    mockSend.mockRejectedValueOnce(
      new TransactionCanceledException({
        message: "transaction cancelled",
        $metadata: {},
        CancellationReasons: [],
      })
    )

    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2027-01-01",
        rate: 0.15,
        createdBy: "admin",
      })
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" })
  })

  it("rethrows unrelated errors instead of swallowing them into a 409", async () => {
    mockSend.mockResolvedValueOnce({ Items: [] })
    mockSend.mockRejectedValueOnce(new Error("network blip"))

    await expect(
      TaxRateService.createRate({
        rateKey: "VAT",
        effectiveFrom: "2024-01-01",
        rate: 0.12,
        createdBy: "admin",
      })
    ).rejects.toThrow("network blip")
  })
})
