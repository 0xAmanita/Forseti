import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  PutCommandInput,
  GetCommandInput,
  UpdateCommandInput,
} from "@aws-sdk/lib-dynamodb"

type FakeItem = Record<string, unknown>

const { store, send, PutCommand, GetCommand, UpdateCommand } = vi.hoisted(
  () => {
    class PutCommand {
      input: PutCommandInput
      constructor(input: PutCommandInput) {
        this.input = input
      }
    }
    class GetCommand {
      input: GetCommandInput
      constructor(input: GetCommandInput) {
        this.input = input
      }
    }
    class UpdateCommand {
      input: UpdateCommandInput
      constructor(input: UpdateCommandInput) {
        this.input = input
      }
    }

    const store = new Map<string, FakeItem>()

    const send = vi.fn(
      async (command: PutCommand | GetCommand | UpdateCommand) => {
        if (command instanceof PutCommand) {
          const item = command.input.Item as FakeItem
          store.set(item.PK as string, { ...item })
          return {}
        }

        if (command instanceof GetCommand) {
          const key = (command.input.Key as FakeItem).PK as string
          return { Item: store.get(key) || null }
        }

        if (command instanceof UpdateCommand) {
          const key = (command.input.Key as FakeItem).PK as string
          const item = store.get(key)
          const values = command.input.ExpressionAttributeValues as FakeItem
          const expectedVersion = values[":expectedVersion"]

          if (!item || item.version !== expectedVersion) {
            const { ConditionalCheckFailedException } =
              await import("@aws-sdk/client-dynamodb")
            throw new ConditionalCheckFailedException({
              message: "Conditional check failed",
              $metadata: {},
            })
          }

          const updated: FakeItem = {
            ...item,
            registeredName:
              (values[":registeredName"] as string) ?? item.registeredName,
            version: values[":newVersion"] ?? item.version,
            updatedBy: (values[":updatedBy"] as string) ?? item.updatedBy,
            updatedAt: (values[":updatedAt"] as string) ?? item.updatedAt,
          }
          store.set(key, updated)
          return { Attributes: updated }
        }

        throw new Error("Unhandled command in fake DynamoDB client")
      }
    )

    return { store, send, PutCommand, GetCommand, UpdateCommand }
  }
)

vi.mock("../../utils/config", () => ({
  config: {
    get: (key: string) => {
      const values: Record<string, string> = {
        REGION: "ap-southeast-1",
        APP_TABLE: "test-table",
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
  PutCommand,
  GetCommand,
  UpdateCommand,
}))

import { ProfileService } from "../profile.service"

const testUser = {
  userId: "user-1",
  email: "user1@example.com",
  groups: ["Admin"],
  role: "Admin" as const,
}

const validProfile = {
  registeredName: "Acme Corp",
  tin: "123456789",
  rdoCode: "042",
  registeredAddress: "123 Main St, Makati City",
  lineOfBusiness: "Retail",
  taxType: "VAT" as const,
  taxpayerClassification: "Medium" as const,
  email: "finance@acmecorp.ph",
  contactNumber: "09171234567",
}

describe("ProfileService", () => {
  beforeEach(() => {
    store.clear()
    send.mockClear()
  })

  it("creates a profile and assigns a profileId and version 1", async () => {
    const profile = await ProfileService.create(validProfile, testUser)

    expect(profile.profileId).toBeDefined()
    expect(profile.version).toBe(1)
    expect(profile.registeredName).toBe("Acme Corp")
    expect(profile.tin).toBe("123456789")
    expect(profile.rdoCode).toBe("042")
    expect(profile.taxType).toBe("VAT")
    expect(profile.taxpayerClassification).toBe("Medium")
    expect(profile.email).toBe("finance@acmecorp.ph")
    expect(profile.contactNumber).toBe("09171234567")
    expect(profile.createdBy).toBe("user-1")
    expect(profile.createdAt).toBeDefined()
  })

  it("retrieves a profile by profileId", async () => {
    const created = await ProfileService.create(validProfile, testUser)
    const fetched = await ProfileService.getById(created.profileId)

    expect(fetched).not.toBeNull()
    expect(fetched?.profileId).toBe(created.profileId)
    expect(fetched?.registeredName).toBe("Acme Corp")
    expect(fetched?.email).toBe("finance@acmecorp.ph")
    expect(fetched?.contactNumber).toBe("09171234567")
  })

  it("returns null when profile is not found", async () => {
    const result = await ProfileService.getById("nonexistent-id")
    expect(result).toBeNull()
  })

  it("updates a profile when version matches", async () => {
    const created = await ProfileService.create(validProfile, testUser)

    const updated = await ProfileService.update(
      created.profileId,
      {
        registeredName: "Acme Corp Updated",
        email: "billing@acmecorp.ph",
        contactNumber: "0281234567",
      },
      created.version,
      testUser
    )

    expect(updated).not.toBeNull()
    expect(updated?.registeredName).toBe("Acme Corp Updated")
    expect(updated?.version).toBe(2)
    expect(updated?.updatedBy).toBe("user-1")
  })

  it("rejects update when version does not match (optimistic locking)", async () => {
    const created = await ProfileService.create(validProfile, testUser)

    const result = await ProfileService.update(
      created.profileId,
      { registeredName: "Should Fail" },
      99,
      testUser
    )

    expect(result).toBeNull()
  })

  it("returns null when there are no fields to update", async () => {
    const created = await ProfileService.create(validProfile, testUser)

    const result = await ProfileService.update(
      created.profileId,
      {},
      created.version,
      testUser
    )

    expect(result).toBeNull()
  })
})
