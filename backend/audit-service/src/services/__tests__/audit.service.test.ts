import { describe, it, expect, vi, beforeEach } from "vitest"
import { AuditService } from "../audit.service"
import { QueryCommand, ScanCommand } from "@aws-sdk/lib-dynamodb"

// Mock config
vi.mock("../../../../auth-service/src/utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "AUDIT_LOG_TABLE") return "ph-tax-audit-log"
      return ""
    }),
  },
}))

// Mock logger
vi.mock("../../../../auth-service/src/utils/logger", () => ({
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
  const actual = await vi.importActual<any>("@aws-sdk/lib-dynamodb")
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

    expect(mockSend).toHaveBeenCalledOnce()
    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(QueryCommand)
    expect(command.input).toMatchObject({
      TableName: "ph-tax-audit-log",
      KeyConditionExpression: "entityId = :entityId",
      ExpressionAttributeValues: { ":entityId": "invoice-1" },
      ScanIndexForward: false,
    })
    expect(result.items).toHaveLength(1)
  })

  it("queries the ActorIndex GSI when actorId is provided", async () => {
    mockSend.mockResolvedValue({ Items: [] })

    await AuditService.listAuditLogs({ actorId: "user-123" })

    expect(mockSend).toHaveBeenCalledOnce()
    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(QueryCommand)
    expect(command.input).toMatchObject({
      TableName: "ph-tax-audit-log",
      IndexName: "ActorIndex",
      KeyConditionExpression: "actorId = :actorId",
      ExpressionAttributeValues: { ":actorId": "user-123" },
      ScanIndexForward: false,
    })
  })

  it("queries the EventTypeIndex GSI when eventType is provided", async () => {
    mockSend.mockResolvedValue({ Items: [] })

    await AuditService.listAuditLogs({ eventType: "INVOICE_CREATED" })

    const command = mockSend.mock.calls[0][0]
    expect(command.input).toMatchObject({
      IndexName: "EventTypeIndex",
      KeyConditionExpression: "eventType = :eventType",
      ExpressionAttributeValues: { ":eventType": "INVOICE_CREATED" },
    })
  })

  it("queries the ResourceIndex GSI when resource is provided", async () => {
    mockSend.mockResolvedValue({ Items: [] })

    await AuditService.listAuditLogs({ resource: "Invoice" })

    const command = mockSend.mock.calls[0][0]
    expect(command.input).toMatchObject({
      IndexName: "ResourceIndex",
      KeyConditionExpression: "resource = :resource",
      ExpressionAttributeValues: { ":resource": "Invoice" },
    })
  })

  it("applies date filters using BETWEEN inside key condition expressions", async () => {
    mockSend.mockResolvedValue({ Items: [] })

    await AuditService.listAuditLogs({
      actorId: "user-123",
      startDate: "2026-07-24T00:00:00Z",
      endDate: "2026-07-24T23:59:59Z",
    })

    const command = mockSend.mock.calls[0][0]
    expect(command.input.KeyConditionExpression).toContain(
      "AND #ts BETWEEN :start AND :end"
    )
    expect(command.input.ExpressionAttributeValues).toMatchObject({
      ":actorId": "user-123",
      ":start": "2026-07-24T00:00:00Z",
      ":end": "2026-07-24T23:59:59Z",
    })
  })

  it("falls back to ScanCommand when no partition key filter is provided", async () => {
    mockSend.mockResolvedValue({ Items: [] })

    await AuditService.listAuditLogs({ startDate: "2026-07-24T00:00:00Z" })

    expect(mockSend).toHaveBeenCalledOnce()
    const command = mockSend.mock.calls[0][0]
    expect(command).toBeInstanceOf(ScanCommand)
    expect(command.input).toMatchObject({
      TableName: "ph-tax-audit-log",
      FilterExpression: "#ts >= :start",
      ExpressionAttributeValues: { ":start": "2026-07-24T00:00:00Z" },
    })
  })
})
