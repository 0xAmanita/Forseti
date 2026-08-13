/**
 * Multi-entity round-trip and partition-correctness tests (DS-03 Phase 4).
 *
 * The AWS SDK's DynamoDB document client is faked with a small in-memory
 * store so these tests exercise AttachmentService's actual query/update
 * logic (entityKey partitioning, status transitions, visibility rules)
 * without needing a real table.
 */

import { describe, it, expect, beforeEach, vi } from "vitest"
import { ATTACHMENT_ENTITY_TYPES, AttachmentEntityType } from "@ph-tax/shared"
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

    const send = vi.fn(
      async (
        command: PutCommand | GetCommand | UpdateCommand | QueryCommand
      ) => {
        if (command instanceof PutCommand) {
          const item = command.input.Item as FakeItem
          store.set(item.attachmentId as string, { ...item })
          return {}
        }

        if (command instanceof GetCommand) {
          const rawKey = command.input.Key as FakeItem
          const key = (rawKey.attachmentId ||
            (rawKey.PK as string)?.replace("ATTACHMENT#", "")) as string
          return { Item: store.get(key) }
        }

        if (command instanceof UpdateCommand) {
          const rawKey = command.input.Key as FakeItem
          const key = (rawKey.attachmentId ||
            (rawKey.PK as string)?.replace("ATTACHMENT#", "")) as string
          const item = store.get(key)
          const values = command.input.ExpressionAttributeValues as FakeItem
          const expectedStatus = values[":pending"]

          if (!item || item.status !== expectedStatus) {
            const { ConditionalCheckFailedException } =
              await import("@aws-sdk/client-dynamodb")
            throw new ConditionalCheckFailedException({
              message: "Conditional check failed",
              $metadata: {},
            })
          }

          const updated: FakeItem = {
            ...item,
            status: values[":confirmed"],
            confirmedAt: values[":confirmedAt"],
          }
          store.set(key, updated)
          return { Attributes: updated }
        }

        if (command instanceof QueryCommand) {
          const values = command.input.ExpressionAttributeValues as FakeItem
          const rawEntityKey =
            values[":entityKey"] ||
            (values[":gsi1pk"] as string)?.replace("ATTACHMENT#ENTITY#", "")
          let items = Array.from(store.values()).filter(
            (item) => item.entityKey === rawEntityKey
          )

          const filter = command.input.FilterExpression

          if (filter === "#status = :confirmed") {
            items = items.filter((item) => item.status === "CONFIRMED")
          } else if (
            filter === "#status = :confirmed OR uploadedBy = :requesterId"
          ) {
            items = items.filter(
              (item) =>
                item.status === "CONFIRMED" ||
                item.uploadedBy === values[":requesterId"]
            )
          }
          // no filter: includePending && isAdmin - every status visible

          return { Items: items }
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
        ATTACHMENTS_TABLE: "test-attachments",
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

import { AttachmentService } from "../attachment.service"

function buildParams(entityType: AttachmentEntityType, suffix: string) {
  const entityId = `${entityType.toLowerCase()}-${suffix}`
  const attachmentId = `att-${entityType}-${suffix}`
  return {
    attachmentId,
    entityType,
    entityId,
    fileName: "doc.pdf",
    contentType: "application/pdf",
    fileSizeBytes: 1024,
    s3Bucket: "test-bucket",
    s3Key: `${entityType}/${entityId}/${attachmentId}/doc.pdf`,
    uploadedBy: "user-1",
    uploadedByEmail: "user1@example.com",
    createdAt: new Date().toISOString(),
  }
}

describe("AttachmentService multi-entity support", () => {
  beforeEach(() => {
    store.clear()
    send.mockClear()
  })

  it.each(ATTACHMENT_ENTITY_TYPES)(
    "round-trips upload -> confirm -> list for entityType %s",
    async (entityType) => {
      const params = buildParams(entityType, "1")

      await AttachmentService.createPendingAttachment(params)

      const beforeConfirm = await AttachmentService.listByEntity({
        entityType: params.entityType,
        entityId: params.entityId,
        includePending: false,
        requesterId: "user-1",
        isAdmin: false,
      })
      expect(beforeConfirm).toHaveLength(0)

      const confirmed = await AttachmentService.confirmAttachment(
        params.attachmentId,
        new Date().toISOString()
      )
      expect(confirmed?.status).toBe("CONFIRMED")

      const afterConfirm = await AttachmentService.listByEntity({
        entityType: params.entityType,
        entityId: params.entityId,
        includePending: false,
        requesterId: "user-1",
        isAdmin: false,
      })
      expect(afterConfirm).toHaveLength(1)
      expect(afterConfirm[0].attachmentId).toBe(params.attachmentId)
    }
  )

  it("never leaks attachments across different entities (EntityIndex partition correctness)", async () => {
    for (const entityType of ATTACHMENT_ENTITY_TYPES) {
      const params = buildParams(entityType, "2")
      await AttachmentService.createPendingAttachment(params)
      await AttachmentService.confirmAttachment(
        params.attachmentId,
        new Date().toISOString()
      )
    }

    for (const entityType of ATTACHMENT_ENTITY_TYPES) {
      const entityId = `${entityType.toLowerCase()}-2`
      const results = await AttachmentService.listByEntity({
        entityType,
        entityId,
        includePending: false,
        requesterId: "user-1",
        isAdmin: false,
      })

      expect(results).toHaveLength(1)
      expect(results[0].entityType).toBe(entityType)
      expect(results[0].entityId).toBe(entityId)
    }
  })

  it("hides PENDING attachments from other users but shows them to the uploader or an admin", async () => {
    const params = buildParams("INVOICE", "3")
    await AttachmentService.createPendingAttachment(params)

    const asOtherUser = await AttachmentService.listByEntity({
      entityType: params.entityType,
      entityId: params.entityId,
      includePending: true,
      requesterId: "someone-else",
      isAdmin: false,
    })
    expect(asOtherUser).toHaveLength(0)

    const asUploader = await AttachmentService.listByEntity({
      entityType: params.entityType,
      entityId: params.entityId,
      includePending: true,
      requesterId: params.uploadedBy,
      isAdmin: false,
    })
    expect(asUploader).toHaveLength(1)

    const asAdmin = await AttachmentService.listByEntity({
      entityType: params.entityType,
      entityId: params.entityId,
      includePending: true,
      requesterId: "admin-1",
      isAdmin: true,
    })
    expect(asAdmin).toHaveLength(1)
  })

  it("rejects confirming the same attachment twice", async () => {
    const params = buildParams("PURCHASE", "4")
    await AttachmentService.createPendingAttachment(params)

    const first = await AttachmentService.confirmAttachment(
      params.attachmentId,
      new Date().toISOString()
    )
    expect(first?.status).toBe("CONFIRMED")

    const second = await AttachmentService.confirmAttachment(
      params.attachmentId,
      new Date().toISOString()
    )
    expect(second).toBeNull()
  })
})
