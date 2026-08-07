import { describe, it, expect, vi, beforeEach } from "vitest"
import { AttachmentRecord } from "../types"

const send = vi.hoisted(() => vi.fn())

vi.mock("@aws-sdk/client-dynamodb", () => ({
  DynamoDBClient: class {},
  ConditionalCheckFailedException: class extends Error {},
}))

vi.mock("@aws-sdk/lib-dynamodb", () => ({
  DynamoDBDocumentClient: { from: () => ({ send }) },
  PutCommand: class {
    input: unknown
    constructor(input: unknown) {
      this.input = input
    }
  },
  GetCommand: class {
    input: unknown
    constructor(input: unknown) {
      this.input = input
    }
  },
  UpdateCommand: class {
    input: unknown
    constructor(input: unknown) {
      this.input = input
    }
  },
  QueryCommand: class {
    input: unknown
    constructor(input: unknown) {
      this.input = input
    }
  },
}))

process.env.ATTACHMENTS_TABLE = "ph-tax-attachments"
process.env.REGION = "us-east-1"

const { AttachmentRepository } = await import("./repository")

function row(overrides: Partial<AttachmentRecord>): AttachmentRecord {
  return {
    attachmentId: "att-1",
    entityType: "PURCHASE_INVOICE",
    entityId: "pi-123",
    entityKey: "PURCHASE_INVOICE#pi-123",
    fileName: "a.pdf",
    contentType: "application/pdf",
    fileSizeBytes: 10,
    s3Bucket: "bucket",
    s3Key: "a.pdf",
    status: "CONFIRMED",
    uploadedBy: "u1",
    uploadedByEmail: "u1@example.com",
    createdAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("AttachmentRepository", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    send.mockReset()
  })

  it("queries the EntityIndex with the entityKey", async () => {
    send.mockResolvedValue({ Items: [] })

    await AttachmentRepository.listByEntityKey({
      entityKey: "PURCHASE_INVOICE#pi-123",
    })

    expect(send).toHaveBeenCalledTimes(1)
    const { input } = send.mock.calls[0][0]
    expect(input.IndexName).toBe("EntityIndex")
    expect(input.KeyConditionExpression).toBe("entityKey = :entityKey")
    expect(input.ExpressionAttributeValues[":entityKey"]).toBe(
      "PURCHASE_INVOICE#pi-123"
    )
  })

  it("excludes ARCHIVED rows by default (filter on archivedAt)", async () => {
    send.mockResolvedValue({ Items: [] })

    await AttachmentRepository.listByEntityKey({
      entityKey: "PURCHASE_INVOICE#pi-123",
    })

    const { input } = send.mock.calls[0][0]
    expect(input.FilterExpression).toBe("attribute_not_exists(#archivedAt)")
    expect(input.ExpressionAttributeNames).toEqual({
      "#archivedAt": "archivedAt",
    })
  })

  it("returns ARCHIVED rows when includeArchived=true (DS-01 retention)", async () => {
    send.mockResolvedValue({ Items: [] })

    await AttachmentRepository.listByEntityKey({
      entityKey: "PURCHASE_INVOICE#pi-123",
      includeArchived: true,
    })

    const { input } = send.mock.calls[0][0]
    expect(input.FilterExpression).toBeUndefined()
    expect(input.ExpressionAttributeNames).toBeUndefined()
  })

  it("sorts results by createdAt descending", async () => {
    send.mockResolvedValue({
      Items: [
        row({ attachmentId: "old", createdAt: "2026-08-01T00:00:00.000Z" }),
        row({ attachmentId: "new", createdAt: "2026-08-03T00:00:00.000Z" }),
        row({ attachmentId: "mid", createdAt: "2026-08-02T00:00:00.000Z" }),
      ],
    })

    const items = await AttachmentRepository.listByEntityKey({
      entityKey: "PURCHASE_INVOICE#pi-123",
    })

    expect(items.map((i) => i.attachmentId)).toEqual(["new", "mid", "old"])
  })
})
