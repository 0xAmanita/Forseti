import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb"
import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from "@aws-sdk/client-dynamodb"
import type {
  WithholdingWorksheet,
  WithholdingWorksheetItem,
} from "../../types"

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

const { WithholdingWorksheetRepository } =
  await import("../withholding-worksheet.repository")

function baseWorksheet(
  overrides: Partial<WithholdingWorksheet> = {}
): Omit<
  WithholdingWorksheet,
  "revision" | "version" | "createdAt" | "updatedAt"
> {
  return {
    worksheetId: "ws-001",
    formType: "0619E",
    formName: "BIR Form No. 0619-E",
    formRevision: "January 2018 (ENCS)",
    periodCode: "2026-01",
    periodScope: "MONTH",
    periodStart: "2026-01-01",
    periodEnd: "2026-01-31",
    year: 2026,
    quarter: 1,
    month: 1,
    monthOfQuarter: 1,
    basis: "ACCRUAL",
    status: "GENERATED",
    withholdingAgent: {
      registeredName: "ACME PH INC.",
      tin: "123-456-789-00000",
      rdoCode: "050",
      registeredAddress: "123 Makati Ave",
      categoryOfWithholdingAgent: "PRIVATE",
    },
    summary: {
      totalTaxBase: 100000,
      totalTaxWithheld: 2000,
      transactionCount: 1,
      payeeCount: 1,
      atcCount: 1,
    },
    atcGroups: [
      {
        atcCode: "WC160",
        taxRate: 0.02,
        taxRatePercent: 2,
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 100000,
        taxWithheld: 2000,
        transactionCount: 1,
        payeeCount: 1,
      },
    ],
    formLines: [],
    warnings: [],
    sourceCriteria: {
      entityType: "PURCHASE_INVOICE",
      status: "POSTED",
      dateField: "invoiceDate",
      dateFrom: "2026-01-01",
      dateTo: "2026-01-31",
      minTaxWithheld: 0,
    },
    sourceTransactionIds: ["pi-001"],
    sourceTransactionCount: 1,
    sourcePeriodLocks: [{ period: "2026-01", status: "OPEN" }],
    dataStability: "PROVISIONAL",
    truncated: false,
    generatedAt: "2026-02-01T00:00:00.000Z",
    generatedBy: "user-1",
    generatedByEmail: "accountant@company.com",
    ...overrides,
  }
}

function storedItem(
  overrides: Partial<WithholdingWorksheetItem> = {}
): WithholdingWorksheetItem {
  return {
    ...baseWorksheet(),
    revision: 1,
    version: 1,
    createdAt: "2026-02-01T00:00:00.000Z",
    updatedAt: "2026-02-01T00:00:00.000Z",
    PK: "WHTAX#0619E#2026-01",
    SK: "WORKSHEET#METADATA",
    GSI1PK: "WHTAX_WORKSHEET",
    GSI1SK: "2026-01-01#0619E",
    entityType: "WITHHOLDING_WORKSHEET",
    ...overrides,
  }
}

describe("WithholdingWorksheetRepository", () => {
  beforeEach(() => {
    mockSend.mockReset()
  })

  describe("getCurrent", () => {
    it("GetItems the current-row key", async () => {
      mockSend.mockResolvedValueOnce({ Item: storedItem() })

      const result = await WithholdingWorksheetRepository.getCurrent(
        "0619E",
        "2026-01"
      )

      expect(result?.worksheetId).toBe("ws-001")
      const command = mockSend.mock.calls[0][0]
      expect(command).toBeInstanceOf(GetCommand)
      expect(command.input).toMatchObject({
        TableName: "ph-tax-table",
        Key: { PK: "WHTAX#0619E#2026-01", SK: "WORKSHEET#METADATA" },
      })
    })

    it("returns null when no row exists", async () => {
      mockSend.mockResolvedValueOnce({})
      const result = await WithholdingWorksheetRepository.getCurrent(
        "0619E",
        "2026-05"
      )
      expect(result).toBeNull()
    })
  })

  describe("getRevision", () => {
    it("GetItems the zero-padded revision key", async () => {
      mockSend.mockResolvedValueOnce({
        Item: storedItem({ SK: "REVISION#000001" }),
      })

      await WithholdingWorksheetRepository.getRevision("0619E", "2026-01", 1)

      const command = mockSend.mock.calls[0][0]
      expect(command.input.Key).toEqual({
        PK: "WHTAX#0619E#2026-01",
        SK: "REVISION#000001",
      })
    })
  })

  describe("listByRange", () => {
    it("queries GSI1 with a BETWEEN on GSI1SK", async () => {
      mockSend.mockResolvedValueOnce({ Items: [storedItem()] })

      const result = await WithholdingWorksheetRepository.listByRange(
        "2026-01-01",
        "2026-12-31"
      )

      expect(result).toHaveLength(1)
      const command = mockSend.mock.calls[0][0]
      expect(command).toBeInstanceOf(QueryCommand)
      expect(command.input).toMatchObject({
        TableName: "ph-tax-table",
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND GSI1SK BETWEEN :from AND :to",
        ExpressionAttributeValues: expect.objectContaining({
          ":pk": "WHTAX_WORKSHEET",
          ":from": "2026-01-01#",
        }),
        ScanIndexForward: true,
      })
    })
  })

  describe("GSI1SK ordering regression (periodStart, not periodCode)", () => {
    it("sorts 0619-E before 1601-EQ within the same periodStart, and both before the next month", () => {
      const keys = ["2026-01-01#0619E", "2026-01-01#1601EQ", "2026-02-01#0619E"]
      const sorted = [...keys].sort()
      expect(sorted).toEqual(keys)
    })

    it("would have broken under a periodCode-keyed scheme (regression guard)", () => {
      // "2026-Q1" sorts after "2026-12" lexicographically ("Q" > "1") -
      // this is exactly why GSI1SK is keyed on periodStart instead.
      expect("2026-Q1" > "2026-12").toBe(true)
    })
  })

  describe("save - first generation", () => {
    it("issues a conditional PutCommand with revision 1", async () => {
      mockSend.mockResolvedValueOnce({})

      const result = await WithholdingWorksheetRepository.save(
        { ...baseWorksheet(), worksheetId: "ws-001" },
        null
      )

      expect(result.revision).toBe(1)
      expect(result.version).toBe(1)
      expect(result.PK).toBe("WHTAX#0619E#2026-01")
      expect(result.SK).toBe("WORKSHEET#METADATA")
      expect(result.GSI1PK).toBe("WHTAX_WORKSHEET")
      expect(result.GSI1SK).toBe("2026-01-01#0619E")

      const command = mockSend.mock.calls[0][0]
      expect(command).toBeInstanceOf(PutCommand)
      expect(command.input.ConditionExpression).toBe("attribute_not_exists(PK)")
      expect(command.input.Item.revision).toBe(1)
    })

    it("maps a ConditionalCheckFailedException to 409 CONFLICT", async () => {
      mockSend.mockRejectedValueOnce(
        new ConditionalCheckFailedException({
          message: "conditional check failed",
          $metadata: {},
        })
      )

      await expect(
        WithholdingWorksheetRepository.save(
          { ...baseWorksheet(), worksheetId: "ws-001" },
          null
        )
      ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" })
    })
  })

  describe("save - regeneration", () => {
    it("issues a TransactWriteCommand with exactly two Puts, demoting the previous row to REVISION#000001/SUPERSEDED", async () => {
      mockSend.mockResolvedValueOnce({})

      const previous = storedItem({ revision: 1, version: 1 })

      const result = await WithholdingWorksheetRepository.save(
        { ...baseWorksheet(), worksheetId: previous.worksheetId },
        previous
      )

      expect(result.revision).toBe(2)
      expect(result.version).toBe(2)
      expect(result.createdAt).toBe(previous.createdAt)

      const command = mockSend.mock.calls[0][0]
      expect(command).toBeInstanceOf(TransactWriteCommand)
      expect(command.input.TransactItems).toHaveLength(2)

      const [revisionPut, currentPut] = command.input.TransactItems
      expect(revisionPut.Put.Item.SK).toBe("REVISION#000001")
      expect(revisionPut.Put.Item.status).toBe("SUPERSEDED")
      expect(revisionPut.Put.Item.entityType).toBe(
        "WITHHOLDING_WORKSHEET_REVISION"
      )
      expect(revisionPut.Put.Item.GSI1PK).toBeUndefined()
      expect(revisionPut.Put.Item.GSI1SK).toBeUndefined()
      expect(revisionPut.Put.ConditionExpression).toBe(
        "attribute_not_exists(SK)"
      )

      expect(currentPut.Put.Item.SK).toBe("WORKSHEET#METADATA")
      expect(currentPut.Put.ConditionExpression).toBe(
        "#version = :previousVersion"
      )
      expect(currentPut.Put.ExpressionAttributeValues[":previousVersion"]).toBe(
        1
      )
    })

    it("maps a TransactionCanceledException to 409 CONFLICT", async () => {
      mockSend.mockRejectedValueOnce(
        new TransactionCanceledException({
          message: "transaction cancelled",
          $metadata: {},
          CancellationReasons: [],
        })
      )

      const previous = storedItem()

      await expect(
        WithholdingWorksheetRepository.save(
          { ...baseWorksheet(), worksheetId: previous.worksheetId },
          previous
        )
      ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" })
    })
  })

  describe("save - item-size guard", () => {
    it("sheds sourceTransactionIds and sets truncated=true when the item exceeds 380KB, while atcGroups survive", async () => {
      mockSend.mockResolvedValueOnce({})

      const manyIds = Array.from({ length: 50_000 }, (_, i) => `pi-${i}`)

      const result = await WithholdingWorksheetRepository.save(
        {
          ...baseWorksheet(),
          worksheetId: "ws-001",
          sourceTransactionIds: manyIds,
        },
        null
      )

      expect(result.truncated).toBe(true)
      expect(result.sourceTransactionIds).toEqual([])
      expect(result.atcGroups).toHaveLength(1)
      expect(result.truncationReason).toContain("sourceTransactionIds")

      const command = mockSend.mock.calls[0][0]
      expect(command.input.Item.sourceTransactionIds).toEqual([])
      expect(command.input.Item.truncated).toBe(true)
    })

    it("does not shed anything when the item is comfortably under the limit", async () => {
      mockSend.mockResolvedValueOnce({})

      const result = await WithholdingWorksheetRepository.save(
        { ...baseWorksheet(), worksheetId: "ws-001" },
        null
      )

      expect(result.truncated).toBe(false)
      expect(result.sourceTransactionIds).toEqual(["pi-001"])
    })
  })
})
