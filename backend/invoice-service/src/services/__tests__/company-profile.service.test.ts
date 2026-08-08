import { describe, it, expect, beforeEach, vi } from "vitest"
import type { ScanCommandInput } from "@aws-sdk/lib-dynamodb"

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
        REGION: "ap-southeast-1",
        APP_TABLE: "test-app-table",
      }
      return values[key] ?? ""
    },
    isDevelopment: () => false,
    isProduction: () => true,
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

const { CompanyProfileService } = await import("../company-profile.service")

beforeEach(() => {
  send.mockReset()
})

describe("CompanyProfileService", () => {
  describe("getActive", () => {
    it("returns null when the Scan finds no PROFILE item", async () => {
      send.mockResolvedValueOnce({ Items: [] })

      const result = await CompanyProfileService.getActive()

      expect(result).toBeNull()
      expect(send).toHaveBeenCalledWith(expect.any(ScanCommand))
    })

    it("returns the mapped CompanyProfileForPdf when a PROFILE item exists", async () => {
      send.mockResolvedValueOnce({
        Items: [
          {
            PK: "PROFILE#seller-1",
            SK: "PROFILE#METADATA",
            entityType: "PROFILE",
            registeredName: "Acme Trading Inc.",
            tin: "123-456-789-000",
            rdoCode: "044",
            registeredAddress: "123 Rizal St, Makati City",
            lineOfBusiness: "Retail",
            taxType: "VAT",
          },
        ],
      })

      const result = await CompanyProfileService.getActive()

      expect(result).toEqual({
        registeredName: "Acme Trading Inc.",
        tin: "123-456-789-000",
        rdoCode: "044",
        registeredAddress: "123 Rizal St, Makati City",
        lineOfBusiness: "Retail",
        taxType: "VAT",
      })
    })
  })
})
