import { describe, it, expect, vi, beforeEach } from "vitest"
import { AuditService } from "../audit.service"
import { QueryCommand, ScanCommand } from "@aws-sdk/lib-dynamodb"

// Mock config
vi.mock("../../utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "AUDIT_LOG_TABLE") return "ph-tax-audit-log"
      return ""
    }),
  },
}))

// Mock logger
vi.mock("../../utils/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
  },
}))

// Mock DynamoDB Client
const mockSend = vi.hoisted(() => vi.fn())
vi.mock("@aws-sdk/lib-dynamodb", async () => {
  const actual = await vi.importActual<Record<string, unknown>>(
    "@aws-sdk/lib-dynamodb"
  )
  return {
    ...actual,
    DynamoDBDocumentClient: {
      from: vi.fn(() => ({
        send: mockSend,
      })),
    },
    QueryCommand: actual.QueryCommand,
    ScanCommand: actual.ScanCommand,
  }
})

describe("AuditService.listAuditLogs", () => {
  beforeEach(() => {
    mockSend.mockReset()
  })

  it("queries the main table directly when entityId is provided", async () => {
    mockSend.mockResolvedValue({
      Items: [
        {
          eventId: "1",
          entityId: "invoice-1",
          timestamp: "2026-07-24T12:00:00Z",
        },
      ],
    })

    const result = await AuditService.listAuditLogs({ entityId: "invoice-1" })

    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(QueryCommand)
    expect(command.input).toMatchObject({
      TableName: "ph-tax-audit-log",
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": "AUDITLOG#invoice-1" },
      ScanIndexForward: false,
    })
    expect(result.items).toHaveLength(1)
  })

  it("queries the GSI3 index when actorId is provided", async () => {
    mockSend.mockResolvedValue({ Items: [{ eventId: "1" }] })

    await AuditService.listAuditLogs({ actorId: "user-123" })

    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(QueryCommand)
    expect(command.input).toMatchObject({
      TableName: "ph-tax-audit-log",
      IndexName: "GSI3",
      KeyConditionExpression: "GSI3PK = :pk",
      ExpressionAttributeValues: { ":pk": "AUDITLOG#ACTOR#user-123" },
      ScanIndexForward: false,
    })
  })

  it("queries the GSI2 index when eventType is provided", async () => {
    mockSend.mockResolvedValue({ Items: [{ eventId: "1" }] })

    await AuditService.listAuditLogs({ eventType: "INVOICE_CREATED" })

    const command = mockSend.mock.calls[0][0]
    expect(command.input).toMatchObject({
      IndexName: "GSI2",
      KeyConditionExpression: "GSI2PK = :pk",
      ExpressionAttributeValues: {
        ":pk": "AUDITLOG#EVENTTYPE#INVOICE_CREATED",
      },
    })
  })

  it("queries the GSI4 index when resource is provided", async () => {
    mockSend.mockResolvedValue({ Items: [{ eventId: "1" }] })

    await AuditService.listAuditLogs({ resource: "Invoice" })

    const command = mockSend.mock.calls[0][0]
    expect(command.input).toMatchObject({
      IndexName: "GSI4",
      KeyConditionExpression: "GSI4PK = :pk",
      ExpressionAttributeValues: { ":pk": "AUDITLOG#RESOURCE#Invoice" },
    })
  })

  it("applies date filters using BETWEEN inside key condition expressions", async () => {
    mockSend.mockResolvedValue({ Items: [{ eventId: "1" }] })

    await AuditService.listAuditLogs({
      actorId: "user-123",
      startDate: "2026-07-24T00:00:00Z",
      endDate: "2026-07-24T23:59:59Z",
    })

    const command = mockSend.mock.calls[0][0]
    expect(command.input.KeyConditionExpression).toContain(
      "GSI3PK = :pk AND GSI3SK BETWEEN :start AND :end"
    )
    expect(command.input.ExpressionAttributeValues).toMatchObject({
      ":pk": "AUDITLOG#ACTOR#user-123",
      ":start": "2026-07-24T00:00:00Z",
      ":end": "2026-07-24T23:59:59Z",
    })
  })

  it("queries GSI1 index when no partition key filter is provided", async () => {
    mockSend.mockResolvedValue({ Items: [{ eventId: "1" }] })

    await AuditService.listAuditLogs({ startDate: "2026-07-24T00:00:00Z" })

    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(QueryCommand)
    expect(command.input).toMatchObject({
      TableName: "ph-tax-audit-log",
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk AND GSI1SK >= :start",
      ExpressionAttributeValues: {
        ":pk": "AUDITLOG",
        ":start": "2026-07-24T00:00:00Z",
      },
    })
  })
})
