import { describe, it, expect, vi, beforeEach } from "vitest"
import { SupplierService } from "../supplier.service"

// Mock config
vi.mock("../../utils/config", () => ({
  config: {
    get: vi.fn((key: string) => {
      if (key === "REGION") return "ap-southeast-1"
      if (key === "APP_TABLE") return "ph-tax-table"
      return ""
    }),
    isDevelopment: vi.fn(() => true),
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
  }
})

describe("SupplierService", () => {
  beforeEach(() => {
    mockSend.mockReset()
  })

  it("creates a supplier with valid TIN and assigns version 1", async () => {
    mockSend.mockResolvedValue({})

    const input = {
      name: "Acme Industrial Corp",
      tin: "123-456-789-000",
      defaultAtcCode: "WC160",
      defaultEwtRate: 0.02,
    }

    const result = await SupplierService.createSupplier(input, "user-1")

    expect(result.supplierId).toBeDefined()
    expect(result.name).toBe("Acme Industrial Corp")
    expect(result.tin).toBe("123456789000")
    expect(result.missingTin).toBe(false)
    expect(result.defaultAtcCode).toBe("WC160")
    expect(result.version).toBe(1)
    expect(result.isActive).toBe(true)

    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it("creates a supplier without TIN and flags missingTin: true", async () => {
    mockSend.mockResolvedValue({})

    const input = {
      name: "Sari Sari Store",
    }

    const result = await SupplierService.createSupplier(input, "user-1")

    expect(result.supplierId).toBeDefined()
    expect(result.tin).toBeNull()
    expect(result.missingTin).toBe(true)
    expect(result.version).toBe(1)

    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it("retrieves a supplier by ID", async () => {
    const mockSupplier = {
      PK: "SUPPLIER#sup-1",
      SK: "METADATA#sup-1",
      supplierId: "sup-1",
      name: "ABC Supplies",
      tin: "987654321000",
      version: 1,
      isActive: true,
    }
    mockSend.mockResolvedValue({ Item: mockSupplier })

    const result = await SupplierService.getSupplier("sup-1")

    expect(result).toEqual(mockSupplier)
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it("updates a supplier when version matches (optimistic locking)", async () => {
    const existingSupplier = {
      PK: "SUPPLIER#sup-1",
      SK: "METADATA#sup-1",
      supplierId: "sup-1",
      name: "ABC Supplies",
      registeredName: "ABC Supplies Inc",
      tin: "987654321000",
      missingTin: false,
      vatType: "VAT_REGISTERED",
      taxpayerClassification: "CORPORATION",
      version: 1,
      isActive: true,
    }

    mockSend.mockResolvedValueOnce({ Item: existingSupplier })
    mockSend.mockResolvedValueOnce({})

    const updated = await SupplierService.updateSupplier(
      "sup-1",
      { name: "ABC Supplies Updated", defaultAtcCode: "WC160" },
      "user-2",
      1
    )

    expect(updated.name).toBe("ABC Supplies Updated")
    expect(updated.version).toBe(2)
    expect(updated.updatedBy).toBe("user-2")
  })

  it("rejects update when expected version does not match", async () => {
    const existingSupplier = {
      PK: "SUPPLIER#sup-1",
      SK: "METADATA#sup-1",
      supplierId: "sup-1",
      name: "ABC Supplies",
      version: 2,
    }

    mockSend.mockResolvedValueOnce({ Item: existingSupplier })

    await expect(
      SupplierService.updateSupplier("sup-1", { name: "New Name" }, "user-1", 1)
    ).rejects.toThrowError("Optimistic lock conflict")
  })
})
