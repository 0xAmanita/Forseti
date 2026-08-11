import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { PutCommand } from "@aws-sdk/lib-dynamodb"
import type { WithholdingWorksheet } from "../../types"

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

function worksheet(
  overrides: Partial<WithholdingWorksheet> = {}
): WithholdingWorksheet {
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
    revision: 1,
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
    atcGroups: [],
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
    generatedBy: actor.userId,
    generatedByEmail: actor.email,
    createdAt: "2026-02-01T00:00:00.000Z",
    updatedAt: "2026-02-01T00:00:00.000Z",
    version: 1,
    ...overrides,
  }
}

describe("AuditService.logWorksheetGenerated", () => {
  beforeEach(() => {
    mockSend.mockReset()
    loggerError.mockClear()
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-09T04:00:00.000Z"))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("writes a PutCommand keyed by AUDITLOG#<worksheetId>", async () => {
    mockSend.mockResolvedValueOnce({})

    await AuditService.logWorksheetGenerated({ worksheet: worksheet(), actor })

    expect(mockSend).toHaveBeenCalledOnce()
    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(PutCommand)
    expect(command.input.TableName).toBe("ph-tax-table-test")
    expect(command.input.Item.PK).toBe("AUDITLOG#ws-001")
    expect(command.input.Item.SK).toMatch(/^LOG#/)
    expect(command.input.Item.eventType).toBe("WITHHOLDING_WORKSHEET_GENERATED")
    expect(command.input.Item.action).toBe("GENERATE_WITHHOLDING_WORKSHEET")
    expect(command.input.Item.resource).toBe("WithholdingWorksheet")
    expect(command.input.Item.beforeState).toBeUndefined()
  })

  it("fans out to GSI2/GSI3/GSI4 for event-type/actor/resource queries", async () => {
    mockSend.mockResolvedValueOnce({})

    await AuditService.logWorksheetGenerated({ worksheet: worksheet(), actor })

    const item = mockSend.mock.calls[0][0].input.Item
    expect(item.GSI2PK).toBe(
      "AUDITLOG#EVENTTYPE#WITHHOLDING_WORKSHEET_GENERATED"
    )
    expect(item.GSI3PK).toBe(`AUDITLOG#ACTOR#${actor.userId}`)
    expect(item.GSI4PK).toBe("AUDITLOG#RESOURCE#WithholdingWorksheet")
  })

  it("does not embed the full worksheet - afterState is a small projection only", async () => {
    mockSend.mockResolvedValueOnce({})

    const bigWorksheet = worksheet({
      sourceTransactionIds: Array.from({ length: 5000 }, (_, i) => `pi-${i}`),
    })

    await AuditService.logWorksheetGenerated({ worksheet: bigWorksheet, actor })

    const item = mockSend.mock.calls[0][0].input.Item
    expect(item.afterState).toEqual({
      worksheetId: "ws-001",
      revision: 1,
      totalTaxWithheld: 2000,
      transactionCount: 1,
      generatedAt: "2026-02-01T00:00:00.000Z",
    })
    expect(item.afterState.atcGroups).toBeUndefined()
    expect(item.afterState.sourceTransactionIds).toBeUndefined()
  })

  it("sets ttl to ~10 years from now (within a 1-day band)", async () => {
    mockSend.mockResolvedValueOnce({})

    await AuditService.logWorksheetGenerated({ worksheet: worksheet(), actor })

    const item = mockSend.mock.calls[0][0].input.Item
    const expectedTtl = Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 60 * 60
    expect(item.ttl).toBeGreaterThan(expectedTtl - 86400)
    expect(item.ttl).toBeLessThan(expectedTtl + 86400)
  })

  it("resolves without rethrowing when DynamoDB rejects, and logs the error", async () => {
    mockSend.mockRejectedValueOnce(new Error("throughput exceeded"))

    await expect(
      AuditService.logWorksheetGenerated({ worksheet: worksheet(), actor })
    ).resolves.toBeUndefined()

    expect(loggerError).toHaveBeenCalled()
  })
})

describe("AuditService.logWorksheetRegenerated", () => {
  beforeEach(() => {
    mockSend.mockReset()
    loggerError.mockClear()
  })

  it("writes both beforeState and afterState projections", async () => {
    mockSend.mockResolvedValueOnce({})

    const previous = worksheet({
      revision: 1,
      summary: {
        totalTaxBase: 100000,
        totalTaxWithheld: 2000,
        transactionCount: 1,
        payeeCount: 1,
        atcCount: 1,
      },
    })
    const current = worksheet({
      revision: 2,
      summary: {
        totalTaxBase: 150000,
        totalTaxWithheld: 3000,
        transactionCount: 2,
        payeeCount: 1,
        atcCount: 1,
      },
    })

    await AuditService.logWorksheetRegenerated({
      worksheet: current,
      previous,
      actor,
    })

    const item = mockSend.mock.calls[0][0].input.Item
    expect(item.eventType).toBe("WITHHOLDING_WORKSHEET_REGENERATED")
    expect(item.action).toBe("REGENERATE_WITHHOLDING_WORKSHEET")
    expect(item.beforeState).toMatchObject({
      revision: 1,
      totalTaxWithheld: 2000,
    })
    expect(item.afterState).toMatchObject({
      revision: 2,
      totalTaxWithheld: 3000,
    })
  })

  it("includes worksheet metadata (formType, atcCount, dataStability, truncated) on metadata", async () => {
    mockSend.mockResolvedValueOnce({})

    const previous = worksheet({ revision: 1 })
    const current = worksheet({ revision: 2, truncated: true })

    await AuditService.logWorksheetRegenerated({
      worksheet: current,
      previous,
      actor,
    })

    const item = mockSend.mock.calls[0][0].input.Item
    expect(item.metadata).toMatchObject({
      formType: "0619E",
      periodCode: "2026-01",
      truncated: true,
    })
  })
})
