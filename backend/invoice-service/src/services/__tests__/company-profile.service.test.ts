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
            taxpayerClassification: "Small",
            email: "finance@acme.ph",
            contactNumber: "09171234567",
            version: 3,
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
        zipCode: undefined,
        taxpayerClassification: "Small",
        email: "finance@acme.ph",
        contactNumber: "09171234567",
        version: 3,
      })
    })

    it("returns the most recently updated PROFILE when several exist", async () => {
      send.mockResolvedValueOnce({
        Items: [
          {
            PK: "PROFILE#seller-1",
            SK: "PROFILE#METADATA",
            entityType: "PROFILE",
            profileId: "seller-1",
            registeredName: "Older Profile Corp.",
            tin: "111-111-111-000",
            rdoCode: "044",
            registeredAddress: "Old St",
            lineOfBusiness: "Retail",
            taxType: "VAT",
            version: 2,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-02T00:00:00.000Z",
          },
          {
            PK: "PROFILE#seller-2",
            SK: "PROFILE#METADATA",
            entityType: "PROFILE",
            profileId: "seller-2",
            registeredName: "Newest Profile Corp.",
            tin: "222-222-222-000",
            rdoCode: "044",
            registeredAddress: "New St",
            lineOfBusiness: "Retail",
            taxType: "VAT",
            version: 5,
            createdAt: "2026-01-03T00:00:00.000Z",
            updatedAt: "2026-01-04T00:00:00.000Z",
          },
        ],
      })

      const result = await CompanyProfileService.getActive()

      expect(result).toMatchObject({
        registeredName: "Newest Profile Corp.",
        tin: "222-222-222-000",
        version: 5,
      })
    })
  })
})
