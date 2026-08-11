import { describe, it, expect, vi, beforeEach } from "vitest"
import type {
  WithholdingWorksheet,
  WithholdingWorksheetItem,
} from "../../types"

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

// Keep describeMonth/isMonthCode real (pure date math); only
// PeriodLockRepository talks to DynamoDB and needs faking.
vi.mock("@ph-tax/shared", async () => {
  const actual =
    await vi.importActual<Record<string, unknown>>("@ph-tax/shared")
  return {
    ...actual,
    PeriodLockRepository: {
      getManyByCode: vi.fn(),
    },
  }
})

vi.mock("../withholding-agent.service", () => ({
  WithholdingAgentService: { get: vi.fn() },
}))

vi.mock("../transaction-source.service", () => ({
  TransactionSourceService: { collect: vi.fn() },
}))

vi.mock("../worksheet-0619e.service", () => ({
  Worksheet0619EService: { build: vi.fn() },
}))

vi.mock("../worksheet-1601eq.service", () => ({
  Worksheet1601EQService: { build: vi.fn() },
}))

vi.mock("../withholding-worksheet.repository", () => ({
  WithholdingWorksheetRepository: {
    getCurrent: vi.fn(),
    getRevision: vi.fn(),
    listByRange: vi.fn(),
    save: vi.fn(),
  },
}))

vi.mock("../audit.service", () => ({
  AuditService: {
    logWorksheetGenerated: vi.fn().mockResolvedValue(undefined),
    logWorksheetRegenerated: vi.fn().mockResolvedValue(undefined),
  },
}))

const { WithholdingService } = await import("../withholding.service")
const { PeriodLockRepository } = await import("@ph-tax/shared")
const { WithholdingAgentService } = await import("../withholding-agent.service")
const { TransactionSourceService } =
  await import("../transaction-source.service")
const { Worksheet0619EService } = await import("../worksheet-0619e.service")
const { Worksheet1601EQService } = await import("../worksheet-1601eq.service")
const { WithholdingWorksheetRepository } =
  await import("../withholding-worksheet.repository")
const { AuditService } = await import("../audit.service")

const actor = {
  userId: "user-1",
  email: "accountant@company.com",
  role: "Accountant",
}

const agent = {
  registeredName: "ACME PH INC.",
  tin: "123-456-789-00000",
  rdoCode: "050",
  registeredAddress: "123 Makati Ave",
  categoryOfWithholdingAgent: "PRIVATE" as const,
}

function builtWorksheet(
  overrides: Record<string, unknown> = {}
): Omit<
  WithholdingWorksheet,
  "worksheetId" | "revision" | "version" | "createdAt" | "updatedAt"
> {
  return {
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
    withholdingAgent: agent,
    summary: {
      totalTaxBase: 150000,
      totalTaxWithheld: 3000,
      transactionCount: 2,
      payeeCount: 1,
      atcCount: 1,
    },
    atcGroups: [
      {
        atcCode: "WC160",
        taxRate: 0.02,
        taxRatePercent: 2,
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 150000,
        taxWithheld: 3000,
        transactionCount: 2,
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
    sourceTransactionIds: ["pi-001", "pi-002"],
    sourceTransactionCount: 2,
    sourcePeriodLocks: [{ period: "2026-01", status: "OPEN" }],
    dataStability: "PROVISIONAL",
    truncated: false,
    generatedAt: "2026-02-01T00:00:00.000Z",
    generatedBy: actor.userId,
    generatedByEmail: actor.email,
    ...overrides,
  } as Omit<
    WithholdingWorksheet,
    "worksheetId" | "revision" | "version" | "createdAt" | "updatedAt"
  >
}

function savedItem(
  overrides: Record<string, unknown> = {}
): WithholdingWorksheetItem {
  return {
    ...builtWorksheet(),
    worksheetId: "ws-001",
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
  } as WithholdingWorksheetItem
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(PeriodLockRepository.getManyByCode).mockResolvedValue(new Map())
  vi.mocked(WithholdingAgentService.get).mockResolvedValue(agent)
  vi.mocked(TransactionSourceService.collect).mockResolvedValue({
    transactions: [],
    warnings: [],
    sourceCriteria: {
      entityType: "PURCHASE_INVOICE",
      status: "POSTED",
      dateField: "invoiceDate",
      dateFrom: "2026-01-01",
      dateTo: "2026-01-31",
      minTaxWithheld: 0,
    },
  })
  vi.mocked(Worksheet0619EService.build).mockReturnValue(builtWorksheet())
  vi.mocked(WithholdingWorksheetRepository.getCurrent).mockResolvedValue(null)
  vi.mocked(WithholdingWorksheetRepository.save).mockResolvedValue(savedItem())
  // Any period requested in these tests has already ended relative to "today".
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-08-09T00:00:00.000Z"))
})

describe("WithholdingService.generate", () => {
  it("rejects a duplicate generation without regenerate", async () => {
    vi.mocked(WithholdingWorksheetRepository.getCurrent).mockResolvedValue(
      savedItem({ revision: 1 })
    )

    await expect(
      WithholdingService.generate({
        request: { period: "2026-01" },
        actor,
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "WORKSHEET_ALREADY_EXISTS",
    })

    expect(WithholdingWorksheetRepository.save).not.toHaveBeenCalled()
  })

  it("succeeds with regenerate:true, producing revision 2 with the same worksheetId", async () => {
    const previous = savedItem({ worksheetId: "ws-001", revision: 1 })
    vi.mocked(WithholdingWorksheetRepository.getCurrent).mockResolvedValue(
      previous
    )
    vi.mocked(WithholdingWorksheetRepository.save).mockResolvedValue(
      savedItem({ worksheetId: "ws-001", revision: 2, version: 2 })
    )

    const result = await WithholdingService.generate({
      request: { period: "2026-01", regenerate: true },
      actor,
    })

    expect(result.revision).toBe(2)
    expect(result.worksheetId).toBe("ws-001")

    const saveCall = vi.mocked(WithholdingWorksheetRepository.save).mock
      .calls[0]
    expect(saveCall[0].worksheetId).toBe("ws-001")
    expect(saveCall[1]).toBe(previous)
  })

  it("writes a WITHHOLDING_WORKSHEET_REGENERATED audit entry on regeneration", async () => {
    const previous = savedItem({ worksheetId: "ws-001", revision: 1 })
    vi.mocked(WithholdingWorksheetRepository.getCurrent).mockResolvedValue(
      previous
    )
    vi.mocked(WithholdingWorksheetRepository.save).mockResolvedValue(
      savedItem({ worksheetId: "ws-001", revision: 2, version: 2 })
    )

    await WithholdingService.generate({
      request: { period: "2026-01", regenerate: true },
      actor,
    })

    expect(AuditService.logWorksheetRegenerated).toHaveBeenCalledOnce()
    expect(AuditService.logWorksheetGenerated).not.toHaveBeenCalled()
  })

  it("writes a WITHHOLDING_WORKSHEET_GENERATED audit entry on first generation", async () => {
    await WithholdingService.generate({
      request: { period: "2026-01" },
      actor,
    })

    expect(AuditService.logWorksheetGenerated).toHaveBeenCalledOnce()
    expect(AuditService.logWorksheetRegenerated).not.toHaveBeenCalled()
  })

  it("does not fail the request when the audit write rejects", async () => {
    vi.mocked(AuditService.logWorksheetGenerated).mockRejectedValueOnce(
      new Error("ddb offline")
    )

    await expect(
      WithholdingService.generate({
        request: { period: "2026-01" },
        actor,
      })
    ).resolves.toMatchObject({ worksheetId: "ws-001" })
  })

  it("rejects a non-ACCRUAL basis", async () => {
    await expect(
      WithholdingService.generate({
        request: { period: "2026-01", basis: "CASH" as never },
        actor,
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
  })

  it("rejects a missing period", async () => {
    await expect(
      WithholdingService.generate({
        request: { period: "" },
        actor,
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" })
  })

  it("builds via Worksheet1601EQService for a quarter period", async () => {
    vi.mocked(Worksheet1601EQService.build).mockReturnValue(
      builtWorksheet({
        formType: "1601EQ",
        periodCode: "2026-Q1",
        periodScope: "QUARTER",
        month: undefined,
        monthOfQuarter: undefined,
      })
    )
    vi.mocked(WithholdingWorksheetRepository.save).mockResolvedValue(
      savedItem({
        formType: "1601EQ",
        periodCode: "2026-Q1",
        periodScope: "QUARTER",
        GSI1SK: "2026-01-01#1601EQ",
      })
    )

    const result = await WithholdingService.generate({
      request: { period: "2026-Q1" },
      actor,
    })

    expect(result.formType).toBe("1601EQ")
    expect(Worksheet1601EQService.build).toHaveBeenCalledOnce()
    expect(Worksheet0619EService.build).not.toHaveBeenCalled()
  })
})

describe("WithholdingService.list", () => {
  it("never returns atcGroups on any element", async () => {
    vi.mocked(WithholdingWorksheetRepository.listByRange).mockResolvedValue([
      savedItem(),
      savedItem({
        formType: "1601EQ",
        periodCode: "2026-Q1",
        periodScope: "QUARTER",
        GSI1SK: "2026-01-01#1601EQ",
      }),
    ])

    const result = await WithholdingService.list({ year: 2026 })

    expect(result.worksheets).toHaveLength(2)
    for (const item of result.worksheets) {
      expect(item).not.toHaveProperty("atcGroups")
      expect(item).not.toHaveProperty("payeeSchedule")
      expect(item).not.toHaveProperty("sourceTransactionIds")
    }
  })

  it("filters by formType and status in-memory", async () => {
    vi.mocked(WithholdingWorksheetRepository.listByRange).mockResolvedValue([
      savedItem({ formType: "0619E", status: "GENERATED" }),
      savedItem({
        formType: "1601EQ",
        periodCode: "2026-Q1",
        GSI1SK: "2026-01-01#1601EQ",
        status: "GENERATED",
      }),
    ])

    const result = await WithholdingService.list({
      year: 2026,
      formType: "1601EQ",
    })

    expect(result.worksheets).toHaveLength(1)
    expect(result.worksheets[0].formType).toBe("1601EQ")
  })
})

describe("WithholdingService.getByPeriod", () => {
  it("returns related.monthlyRemittances for a quarter code", async () => {
    vi.mocked(WithholdingWorksheetRepository.getCurrent).mockImplementation(
      async (formType: string, periodCode: string) => {
        if (formType === "1601EQ" && periodCode === "2026-Q1") {
          return savedItem({
            formType: "1601EQ",
            periodCode: "2026-Q1",
            periodScope: "QUARTER",
            GSI1SK: "2026-01-01#1601EQ",
          })
        }
        if (formType === "0619E" && periodCode === "2026-01") {
          return savedItem({ periodCode: "2026-01" })
        }
        if (formType === "0619E" && periodCode === "2026-02") {
          return savedItem({ periodCode: "2026-02" })
        }
        return null
      }
    )

    const result = await WithholdingService.getByPeriod({
      period: "2026-Q1",
    })

    expect(result.related?.monthlyRemittances).toHaveLength(2)
    expect(result.related?.monthlyRemittances[0]).not.toHaveProperty(
      "atcGroups"
    )
  })

  it("returns no related block for a month code", async () => {
    vi.mocked(WithholdingWorksheetRepository.getCurrent).mockResolvedValue(
      savedItem()
    )

    const result = await WithholdingService.getByPeriod({ period: "2026-01" })

    expect(result.related).toBeUndefined()
  })

  it("throws 404 for a never-generated period", async () => {
    vi.mocked(WithholdingWorksheetRepository.getCurrent).mockResolvedValue(null)

    await expect(
      WithholdingService.getByPeriod({ period: "2026-05" })
    ).rejects.toMatchObject({ statusCode: 404, code: "NOT_FOUND" })
  })
})
