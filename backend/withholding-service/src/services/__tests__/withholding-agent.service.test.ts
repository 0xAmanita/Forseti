import { describe, it, expect, beforeEach, vi } from "vitest"
import type { ScanCommandInput } from "@aws-sdk/lib-dynamodb"
import { AppError, ErrorCode } from "../../types"

const { send, ScanCommand } = vi.hoisted(() => {
  class ScanCommand {
    input: ScanCommandInput
    constructor(input: ScanCommandInput) {
      this.input = input
    }
  }

  return { send: vi.fn(), ScanCommand }
})

vi.mock("../../utils/config", () => ({
  config: {
    get: (key: string) => {
      const values: Record<string, string> = {
        APP_TABLE: "ph-tax-table-test",
        REGION: "ap-southeast-1",
      }
      return values[key] ?? ""
    },
  },
}))

vi.mock("../../utils/logger", () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}))

vi.mock("@aws-sdk/client-dynamodb", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@aws-sdk/client-dynamodb")>()
  return { ...actual, DynamoDBClient: vi.fn() }
})

vi.mock("@aws-sdk/lib-dynamodb", () => ({
  DynamoDBDocumentClient: { from: () => ({ send }) },
  ScanCommand,
}))

// The service's static `client` field is evaluated at import time, so the
// import must happen after the mocks above are registered (vi.mock calls are
// hoisted; this dynamic import is not).
const { WithholdingAgentService } = await import("../withholding-agent.service")

describe("WithholdingAgentService", () => {
  beforeEach(() => {
    send.mockReset()
  })

  it("returns WithholdingAgent when PROFILE exists with all required fields", async () => {
    send.mockResolvedValueOnce({
      Items: [
        {
          entityType: "PROFILE",
          registeredName: "TEST COMPANY INC.",
          tin: "123-456-789-00000",
          rdoCode: "CAG",
          registeredAddress: "123 Main St, Manila",
          zipCode: "1000",
          lineOfBusiness: "Wholesale",
          taxType: "VAT",
        },
      ],
    })

    const result = await WithholdingAgentService.get()

    expect(send).toHaveBeenCalledWith(expect.any(ScanCommand))
    expect(result).toEqual({
      registeredName: "TEST COMPANY INC.",
      tin: "123-456-789-00000",
      rdoCode: "CAG",
      registeredAddress: "123 Main St, Manila",
      zipCode: "1000",
      lineOfBusiness: "Wholesale",
      taxType: "VAT",
      categoryOfWithholdingAgent: "PRIVATE",
    })
  })

  it("does not cap the Scan with a Limit (would filter out the PROFILE row on a multi-entity table)", async () => {
    send.mockResolvedValueOnce({
      Items: [
        {
          entityType: "PROFILE",
          registeredName: "TEST COMPANY INC.",
          tin: "123-456-789-00000",
          rdoCode: "CAG",
          registeredAddress: "123 Main St, Manila",
        },
      ],
    })

    await WithholdingAgentService.get()

    const command = send.mock.calls[0][0] as InstanceType<typeof ScanCommand>
    expect(command.input.Limit).toBeUndefined()
  })

  it("throws WITHHOLDING_AGENT_NOT_CONFIGURED when no PROFILE row exists", async () => {
    send.mockResolvedValueOnce({
      Items: [],
    })

    await expect(WithholdingAgentService.get()).rejects.toThrow()

    send.mockResolvedValueOnce({
      Items: [],
    })
    try {
      await WithholdingAgentService.get()
    } catch (e: unknown) {
      const err = e as AppError
      expect(err.code).toBe(ErrorCode.WITHHOLDING_AGENT_NOT_CONFIGURED)
    }
  })

  it("throws error when PROFILE missing registeredName", async () => {
    send.mockResolvedValueOnce({
      Items: [
        {
          entityType: "PROFILE",
          tin: "123-456-789-00000",
          rdoCode: "CAG",
          registeredAddress: "123 Main St, Manila",
        },
      ],
    })

    await expect(WithholdingAgentService.get()).rejects.toThrow()

    send.mockResolvedValueOnce({
      Items: [
        {
          entityType: "PROFILE",
          tin: "123-456-789-00000",
          rdoCode: "CAG",
          registeredAddress: "123 Main St, Manila",
        },
      ],
    })
    try {
      await WithholdingAgentService.get()
    } catch (e: unknown) {
      const err = e as AppError
      expect(err.code).toBe(ErrorCode.WITHHOLDING_AGENT_NOT_CONFIGURED)
      expect(err.details?.missingFields).toContain("registeredName")
    }
  })

  it("throws error when PROFILE missing rdoCode", async () => {
    send.mockResolvedValueOnce({
      Items: [
        {
          entityType: "PROFILE",
          registeredName: "TEST COMPANY INC.",
          tin: "123-456-789-00000",
          registeredAddress: "123 Main St, Manila",
        },
      ],
    })

    await expect(WithholdingAgentService.get()).rejects.toThrow()

    send.mockResolvedValueOnce({
      Items: [
        {
          entityType: "PROFILE",
          registeredName: "TEST COMPANY INC.",
          tin: "123-456-789-00000",
          registeredAddress: "123 Main St, Manila",
        },
      ],
    })
    try {
      await WithholdingAgentService.get()
    } catch (e: unknown) {
      const err = e as AppError
      expect(err.code).toBe(ErrorCode.WITHHOLDING_AGENT_NOT_CONFIGURED)
      expect(err.details?.missingFields).toContain("rdoCode")
    }
  })

  it("AD-8: never includes placeholder TIN 987-654-321-00000", async () => {
    send.mockResolvedValueOnce({
      Items: [
        {
          entityType: "PROFILE",
          registeredName: "TEST COMPANY INC.",
          tin: "123-456-789-00000",
          rdoCode: "CAG",
          registeredAddress: "123 Main St, Manila",
        },
      ],
    })

    const result = await WithholdingAgentService.get()

    expect(JSON.stringify(result)).not.toContain("987-654-321-00000")
  })

  it("handles optional fields gracefully", async () => {
    send.mockResolvedValueOnce({
      Items: [
        {
          entityType: "PROFILE",
          registeredName: "TEST COMPANY INC.",
          tin: "123-456-789-00000",
          rdoCode: "CAG",
          registeredAddress: "123 Main St, Manila",
        },
      ],
    })

    const result = await WithholdingAgentService.get()

    expect(result.zipCode).toBeUndefined()
    expect(result.lineOfBusiness).toBeUndefined()
    expect(result.taxType).toBeUndefined()
  })

  it("throws error when PROFILE has empty registeredName", async () => {
    send.mockResolvedValueOnce({
      Items: [
        {
          entityType: "PROFILE",
          registeredName: "   ",
          tin: "123-456-789-00000",
          rdoCode: "CAG",
          registeredAddress: "123 Main St, Manila",
        },
      ],
    })

    await expect(WithholdingAgentService.get()).rejects.toThrow()
  })
})
