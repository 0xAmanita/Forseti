/**
 * Isolated unit tests for CustomerService (MD-01 Phase 2).
 *
 * The AWS SDK's DynamoDB document client is faked with a small in-memory
 * store so these tests exercise CustomerService's actual create/update/
 * list logic (missing-TIN sparse-index behavior, name-prefix search,
 * optimistic locking, pagination) without needing a real table or API
 * Gateway - same isolation level as attachment.service.test.ts.
 */

import { describe, it, expect, beforeEach, vi } from "vitest"
import type {
  PutCommandInput,
  GetCommandInput,
  UpdateCommandInput,
  QueryCommandInput,
} from "@aws-sdk/lib-dynamodb"

type FakeItem = Record<string, unknown>

const { store, send, PutCommand, GetCommand, UpdateCommand, QueryCommand } =
  vi.hoisted(() => {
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
    class QueryCommand {
      input: QueryCommandInput
      constructor(input: QueryCommandInput) {
        this.input = input
      }
    }

    const store = new Map<string, FakeItem>()

    /** Parses "SET #a = :a, #b = :b REMOVE #c, #d" into structured clauses. */
    function parseUpdateExpression(expr: string): {
      sets: [string, string][]
      removes: string[]
    } {
      const setMatch = expr.match(/SET (.+?)(?: REMOVE |$)/)
      const removeMatch = expr.match(/REMOVE (.+)$/)

      const sets: [string, string][] = setMatch
        ? setMatch[1].split(", ").map((pair) => {
            const [name, value] = pair.split(" = ").map((part) => part.trim())
            return [name, value] as [string, string]
          })
        : []

      const removes = removeMatch
        ? removeMatch[1].split(", ").map((name) => name.trim())
        : []

      return { sets, removes }
    }

    const send = vi.fn(
      async (
        command: PutCommand | GetCommand | UpdateCommand | QueryCommand
      ) => {
        if (command instanceof PutCommand) {
          const item = command.input.Item as FakeItem
          store.set(item.PK as string, { ...item })
          return {}
        }

        if (command instanceof GetCommand) {
          const key = (command.input.Key as FakeItem).PK as string
          return { Item: store.get(key) }
        }

        if (command instanceof UpdateCommand) {
          const key = (command.input.Key as FakeItem).PK as string
          const item = store.get(key)
          const names = (command.input.ExpressionAttributeNames ??
            {}) as Record<string, string>
          const values = (command.input.ExpressionAttributeValues ??
            {}) as FakeItem
          const expectedVersion = values[":expectedVersion"]

          if (!item || item.version !== expectedVersion) {
            const { ConditionalCheckFailedException } =
              await import("@aws-sdk/client-dynamodb")
            throw new ConditionalCheckFailedException({
              message: "Conditional check failed",
              $metadata: {},
            })
          }

          const { sets, removes } = parseUpdateExpression(
            command.input.UpdateExpression as string
          )

          const updated: FakeItem = { ...item }
          for (const [namePlaceholder, valuePlaceholder] of sets) {
            const attrName = names[namePlaceholder]
            updated[attrName] = values[valuePlaceholder]
          }
          for (const namePlaceholder of removes) {
            const attrName = names[namePlaceholder]
            delete updated[attrName]
          }

          store.set(key, updated)
          return { Attributes: updated }
        }

        if (command instanceof QueryCommand) {
          const names = (command.input.ExpressionAttributeNames ??
            {}) as Record<string, string>
          const values = (command.input.ExpressionAttributeValues ??
            {}) as FakeItem
          const pkAttr = names["#pk"]
          const pkValue = values[":pk"]
          const prefix = values[":prefix"] as string | undefined

          let items = Array.from(store.values()).filter(
            (item) => item[pkAttr] === pkValue
          )

          if (prefix !== undefined) {
            items = items.filter(
              (item) =>
                typeof item.nameLower === "string" &&
                (item.nameLower as string).startsWith(prefix)
            )
          }

          items.sort((a, b) =>
            (a.nameLower as string).localeCompare(b.nameLower as string)
          )

          const exclusiveStartKey = command.input.ExclusiveStartKey as
            FakeItem | undefined
          let startIndex = 0
          if (exclusiveStartKey) {
            const idx = items.findIndex(
              (item) => item.PK === exclusiveStartKey.PK
            )
            startIndex = idx >= 0 ? idx + 1 : 0
          }

          const limit =
            (command.input.Limit as number | undefined) ?? items.length
          const page = items.slice(startIndex, startIndex + limit)
          const lastEvaluatedKey =
            startIndex + limit < items.length
              ? { PK: page[page.length - 1].PK, SK: page[page.length - 1].SK }
              : undefined

          return { Items: page, LastEvaluatedKey: lastEvaluatedKey }
        }

        throw new Error("Unhandled command in fake DynamoDB client")
      }
    )

    return { store, send, PutCommand, GetCommand, UpdateCommand, QueryCommand }
  })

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
  QueryCommand,
}))

import { CustomerService } from "../customer.service"

const testUser = {
  userId: "user-1",
  email: "user1@example.com",
  groups: ["Admin"],
  role: "Admin" as const,
}

function baseListQuery(
  overrides: Partial<{
    search: string
    missingTin: boolean
    limit: number
    cursor: string
  }> = {}
) {
  return { limit: 20, ...overrides }
}

describe("CustomerService", () => {
  beforeEach(() => {
    store.clear()
    send.mockClear()
  })

  describe("create", () => {
    it("creates a customer with a valid TIN", async () => {
      const customer = await CustomerService.create(
        { customerName: "Dela Cruz Trading", tin: "123456789" },
        testUser
      )

      expect(customer.customerId).toBeDefined()
      expect(customer.version).toBe(1)
      expect(customer.customerName).toBe("Dela Cruz Trading")
      expect(customer.tin).toBe("123456789")
      expect(customer.createdBy).toBe("user-1")

      const stored = store.get(`CUSTOMER#${customer.customerId}`)
      expect(stored?.missingTinFlag).toBeUndefined()
    })

    it("rejects an invalid TIN format", async () => {
      await expect(
        CustomerService.create(
          { customerName: "Bad TIN Co", tin: "not-a-tin" },
          testUser
        )
      ).rejects.toThrow()
    })

    it("allows a customer without a TIN and tags it as missing", async () => {
      const customer = await CustomerService.create(
        { customerName: "Santos Sari-Sari Store" },
        testUser
      )

      expect(customer.tin).toBeUndefined()

      const stored = store.get(`CUSTOMER#${customer.customerId}`)
      expect(stored?.missingTinFlag).toBe("CUSTOMER")
    })
  })

  describe("getById", () => {
    it("retrieves a customer by customerId", async () => {
      const created = await CustomerService.create(
        { customerName: "Dela Cruz Trading", tin: "123456789" },
        testUser
      )
      const fetched = await CustomerService.getById(created.customerId)

      expect(fetched).not.toBeNull()
      expect(fetched?.customerName).toBe("Dela Cruz Trading")
    })

    it("returns null when the customer is not found", async () => {
      const result = await CustomerService.getById("nonexistent-id")
      expect(result).toBeNull()
    })
  })

  describe("update", () => {
    it("updates customerName and keeps tin untouched", async () => {
      const created = await CustomerService.create(
        { customerName: "Dela Cruz Trading", tin: "123456789" },
        testUser
      )

      const updated = await CustomerService.update(
        created.customerId,
        { customerName: "Dela Cruz Trading Co." },
        created.version,
        testUser
      )

      expect(updated?.customerName).toBe("Dela Cruz Trading Co.")
      expect(updated?.tin).toBe("123456789")
      expect(updated?.version).toBe(2)
      expect(updated?.updatedBy).toBe("user-1")

      const stored = store.get(`CUSTOMER#${created.customerId}`)
      expect(stored?.nameLower).toBe("dela cruz trading co.")
    })

    it("adds a TIN to a customer that had none, removing missingTinFlag", async () => {
      const created = await CustomerService.create(
        { customerName: "Santos Sari-Sari Store" },
        testUser
      )

      const updated = await CustomerService.update(
        created.customerId,
        { tin: "987654321" },
        created.version,
        testUser
      )

      expect(updated?.tin).toBe("987654321")

      const stored = store.get(`CUSTOMER#${created.customerId}`)
      expect(stored?.missingTinFlag).toBeUndefined()
      expect(stored?.tin).toBe("987654321")
    })

    it("clears a TIN, reinstating missingTinFlag", async () => {
      const created = await CustomerService.create(
        { customerName: "Dela Cruz Trading", tin: "123456789" },
        testUser
      )

      const updated = await CustomerService.update(
        created.customerId,
        { tin: null },
        created.version,
        testUser
      )

      expect(updated?.tin).toBeUndefined()

      const stored = store.get(`CUSTOMER#${created.customerId}`)
      expect(stored?.missingTinFlag).toBe("CUSTOMER")
      expect(stored?.tin).toBeUndefined()
    })

    it("rejects an update when the version does not match (optimistic locking)", async () => {
      const created = await CustomerService.create(
        { customerName: "Dela Cruz Trading", tin: "123456789" },
        testUser
      )

      const result = await CustomerService.update(
        created.customerId,
        { customerName: "Should Fail" },
        99,
        testUser
      )

      expect(result).toBeNull()
    })

    it("returns null when there are no fields to update", async () => {
      const created = await CustomerService.create(
        { customerName: "Dela Cruz Trading", tin: "123456789" },
        testUser
      )

      const result = await CustomerService.update(
        created.customerId,
        {},
        created.version,
        testUser
      )

      expect(result).toBeNull()
    })
  })

  describe("list", () => {
    it("returns all customers sorted by name when no filters are given", async () => {
      await CustomerService.create({ customerName: "Charlie Co" }, testUser)
      await CustomerService.create({ customerName: "Alpha Inc" }, testUser)
      await CustomerService.create({ customerName: "Bravo Ltd" }, testUser)

      const result = await CustomerService.list(baseListQuery())

      expect(result.items.map((c) => c.customerName)).toEqual([
        "Alpha Inc",
        "Bravo Ltd",
        "Charlie Co",
      ])
      expect(result.nextCursor).toBeNull()
    })

    it("searches customers by case-insensitive name prefix", async () => {
      await CustomerService.create(
        { customerName: "Dela Cruz Trading" },
        testUser
      )
      await CustomerService.create(
        { customerName: "Dela Cruz Hardware" },
        testUser
      )
      await CustomerService.create({ customerName: "Santos Store" }, testUser)

      const result = await CustomerService.list(
        baseListQuery({ search: "DELA" })
      )

      expect(result.items.map((c) => c.customerName).sort()).toEqual([
        "Dela Cruz Hardware",
        "Dela Cruz Trading",
      ])
    })

    it("queries customers with a missing TIN, and a customer drops out once it gets one", async () => {
      const noTin = await CustomerService.create(
        { customerName: "Santos Sari-Sari Store" },
        testUser
      )
      await CustomerService.create(
        { customerName: "Dela Cruz Trading", tin: "123456789" },
        testUser
      )

      const before = await CustomerService.list(
        baseListQuery({ missingTin: true })
      )
      expect(before.items.map((c) => c.customerId)).toEqual([noTin.customerId])

      await CustomerService.update(
        noTin.customerId,
        { tin: "111222333" },
        noTin.version,
        testUser
      )

      const after = await CustomerService.list(
        baseListQuery({ missingTin: true })
      )
      expect(after.items).toHaveLength(0)
    })

    it("combines a name prefix with the missing-TIN filter", async () => {
      await CustomerService.create(
        { customerName: "Dela Cruz Trading" }, // no TIN, matches
        testUser
      )
      await CustomerService.create(
        { customerName: "Dela Cruz Bakery", tin: "123456789" }, // has TIN, excluded
        testUser
      )
      await CustomerService.create(
        { customerName: "Santos Store" }, // no TIN, wrong prefix
        testUser
      )

      const result = await CustomerService.list(
        baseListQuery({ search: "dela", missingTin: true })
      )

      expect(result.items.map((c) => c.customerName)).toEqual([
        "Dela Cruz Trading",
      ])
    })

    it("paginates using limit and cursor", async () => {
      await CustomerService.create({ customerName: "Alpha Inc" }, testUser)
      await CustomerService.create({ customerName: "Bravo Ltd" }, testUser)
      await CustomerService.create({ customerName: "Charlie Co" }, testUser)

      const page1 = await CustomerService.list(baseListQuery({ limit: 1 }))
      expect(page1.items.map((c) => c.customerName)).toEqual(["Alpha Inc"])
      expect(page1.nextCursor).not.toBeNull()

      const page2 = await CustomerService.list(
        baseListQuery({ limit: 1, cursor: page1.nextCursor as string })
      )
      expect(page2.items.map((c) => c.customerName)).toEqual(["Bravo Ltd"])
      expect(page2.nextCursor).not.toBeNull()

      const page3 = await CustomerService.list(
        baseListQuery({ limit: 1, cursor: page2.nextCursor as string })
      )
      expect(page3.items.map((c) => c.customerName)).toEqual(["Charlie Co"])
      expect(page3.nextCursor).toBeNull()
    })
  })
})
