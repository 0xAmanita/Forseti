import { describe, it, expect, beforeEach, vi } from "vitest"
import type { PutCommandInput } from "@aws-sdk/lib-dynamodb"

type FakeItem = Record<string, unknown>

const { puts, send, PutCommand } = vi.hoisted(() => {
  class PutCommand {
    input: PutCommandInput
    constructor(input: PutCommandInput) {
      this.input = input
    }
  }

  const puts: FakeItem[] = []

  const send = vi.fn(async (command: PutCommand) => {
    if (command instanceof PutCommand) {
      puts.push(command.input.Item as FakeItem)
      return {}
    }
    throw new Error("Unhandled command in fake DynamoDB client")
  })

  return { puts, send, PutCommand }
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
  PutCommand,
}))

import { AuditService } from "../audit.service"

describe("AuditService", () => {
  beforeEach(() => {
    puts.length = 0
    send.mockClear()
  })

  describe("logInvoiceComputed", () => {
    it("writes a PutCommand targeting APP_TABLE with the AUDITLOG#/LOG# key scheme", async () => {
      await AuditService.logInvoiceComputed(
        "invoice-1",
        72.0,
        672.0,
        "user-1",
        "encoder@example.com"
      )

      expect(send).toHaveBeenCalledTimes(1)
      const putInput = (send.mock.calls[0][0] as { input: PutCommandInput })
        .input
      expect(putInput.TableName).toBe("test-app-table")

      const item = putInput.Item as FakeItem
      expect(item.PK).toBe("AUDITLOG#invoice-1")
      expect(item.SK).toMatch(/^LOG#/)
    })

    it("carries GSI2/GSI3/GSI4 keys matching event type, actor, and resource, sorted by timestamp", async () => {
      await AuditService.logInvoiceComputed(
        "invoice-2",
        90.0,
        690.0,
        "user-42",
        "actor@example.com"
      )

      const item = puts[0]
      expect(item.GSI2PK).toBe("AUDITLOG#EVENTTYPE#INVOICE_VAT_COMPUTED")
      expect(item.GSI3PK).toBe("AUDITLOG#ACTOR#user-42")
      expect(item.GSI4PK).toBe("AUDITLOG#RESOURCE#Invoice")
      expect(item.GSI2SK).toBe(item.timestamp)
      expect(item.GSI3SK).toBe(item.timestamp)
      expect(item.GSI4SK).toBe(item.timestamp)
    })

    it("sets a numeric ttl roughly 10 years in the future", async () => {
      const before = Math.floor(Date.now() / 1000)

      await AuditService.logInvoiceComputed(
        "invoice-3",
        0,
        0,
        "user-1",
        "encoder@example.com"
      )

      const item = puts[0]
      const tenYearsSeconds = 10 * 365 * 24 * 60 * 60
      expect(typeof item.ttl).toBe("number")
      expect(item.ttl as number).toBeGreaterThanOrEqual(
        before + tenYearsSeconds - 5
      )
      expect(item.ttl as number).toBeLessThanOrEqual(
        before + tenYearsSeconds + 5
      )
    })
  })

  describe("log", () => {
    it("swallows a DynamoDB write failure instead of throwing", async () => {
      send.mockImplementationOnce(async () => {
        throw new Error("simulated DynamoDB write failure")
      })

      await expect(
        AuditService.logInvoiceComputed(
          "invoice-4",
          10,
          110,
          "user-1",
          "encoder@example.com"
        )
      ).resolves.toBeUndefined()
    })
  })
})
