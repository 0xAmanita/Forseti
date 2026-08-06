import { describe, it, expect } from "vitest"
import {
  assertValidCustomerTin,
  assertValidSupplierTin,
  assertValidVatRate,
  assertValidLineItems,
  assertValidPurchaseLineItems,
  assertValidDates,
  assertValidVoidReason,
  generateInvoiceNumber,
} from "../validators"

describe("assertValidCustomerTin", () => {
  it("accepts a valid 9-digit TIN", () => {
    expect(() => assertValidCustomerTin("123456789")).not.toThrow()
  })

  it("accepts a valid 12-digit TIN with branch code", () => {
    expect(() => assertValidCustomerTin("123456789000")).not.toThrow()
  })

  it("rejects all-zeros TIN", () => {
    expect(() => assertValidCustomerTin("000000000")).toThrow()
  })

  it("rejects TIN with letters", () => {
    expect(() => assertValidCustomerTin("12345A789")).toThrow()
  })

  it("rejects empty TIN", () => {
    expect(() => assertValidCustomerTin("")).toThrow()
  })
})

describe("assertValidSupplierTin", () => {
  it("accepts valid supplier TIN", () => {
    expect(() => assertValidSupplierTin("987654321000")).not.toThrow()
  })

  it("rejects invalid supplier TIN", () => {
    expect(() => assertValidSupplierTin("invalid-tin")).toThrow()
  })
})

describe("assertValidPurchaseLineItems", () => {
  it("accepts valid purchase line items with vatType", () => {
    expect(() =>
      assertValidPurchaseLineItems([
        {
          description: "Raw Material A",
          quantity: 10,
          unitPrice: 150,
          vatType: "VATABLE",
        },
        {
          description: "Exempt Goods B",
          quantity: 5,
          unitPrice: 200,
          vatType: "EXEMPT",
        },
      ])
    ).not.toThrow()
  })

  it("rejects invalid vatType", () => {
    expect(() =>
      assertValidPurchaseLineItems([
        {
          description: "Raw Material",
          quantity: 1,
          unitPrice: 100,
          vatType: "INVALID_TYPE",
        },
      ])
    ).toThrow("Invalid line item vatType")
  })
})

describe("assertValidVatRate", () => {
  it("accepts 0.12", () => {
    expect(() => assertValidVatRate(0.12)).not.toThrow()
  })

  it("accepts 0", () => {
    expect(() => assertValidVatRate(0)).not.toThrow()
  })

  it("rejects negative rate", () => {
    expect(() => assertValidVatRate(-0.1)).toThrow()
  })

  it("rejects rate above 1", () => {
    expect(() => assertValidVatRate(1.5)).toThrow()
  })
})

describe("assertValidLineItems", () => {
  it("accepts valid line items", () => {
    expect(() =>
      assertValidLineItems([
        { description: "Item A", quantity: 2, unitPrice: 100 },
        { description: "Item B", quantity: 1, unitPrice: 50 },
      ])
    ).not.toThrow()
  })

  it("rejects empty line items", () => {
    expect(() => assertValidLineItems([])).toThrow("At least one line item")
  })

  it("rejects zero quantity", () => {
    expect(() =>
      assertValidLineItems([
        { description: "Item", quantity: 0, unitPrice: 100 },
      ])
    ).toThrow("quantity must be greater than 0")
  })

  it("rejects negative unit price", () => {
    expect(() =>
      assertValidLineItems([
        { description: "Item", quantity: 1, unitPrice: -10 },
      ])
    ).toThrow("unit price cannot be negative")
  })
})

describe("assertValidDates", () => {
  it("accepts valid date range", () => {
    expect(() => assertValidDates("2024-07-01", "2024-07-15")).not.toThrow()
  })

  it("accepts same day dates", () => {
    expect(() => assertValidDates("2024-07-01", "2024-07-01")).not.toThrow()
  })

  it("rejects due date before invoice date", () => {
    expect(() => assertValidDates("2024-07-15", "2024-07-01")).toThrow(
      "Due date must be on or after"
    )
  })

  it("rejects invalid invoice date", () => {
    expect(() => assertValidDates("not-a-date", "2024-07-15")).toThrow(
      "Invalid invoice date"
    )
  })
})

describe("assertValidVoidReason", () => {
  it("accepts a valid trimmed reason", () => {
    expect(() =>
      assertValidVoidReason("Duplicate billing, cancelled per customer request")
    ).not.toThrow()
  })

  it("rejects an empty string", () => {
    expect(() => assertValidVoidReason("")).toThrow("Void reason is required")
  })

  it("rejects a whitespace-only string", () => {
    expect(() => assertValidVoidReason("   ")).toThrow(
      "Void reason is required"
    )
  })

  it("rejects undefined", () => {
    expect(() => assertValidVoidReason(undefined)).toThrow(
      "Void reason is required"
    )
  })

  it("rejects a non-string value", () => {
    expect(() => assertValidVoidReason(12345)).toThrow(
      "Void reason is required"
    )
  })

  it("rejects a reason over 500 characters", () => {
    expect(() => assertValidVoidReason("a".repeat(501))).toThrow(
      "500 characters or fewer"
    )
  })

  it("accepts a reason exactly at the 500 character limit", () => {
    expect(() => assertValidVoidReason("a".repeat(500))).not.toThrow()
  })
})

describe("generateInvoiceNumber", () => {
  it("generates a string in INV-YYMMDD-XXXX format", () => {
    const num = generateInvoiceNumber()
    expect(num).toMatch(/^INV-\d{6}-[A-Z0-9]{4}$/)
  })

  it("generates unique values on successive calls", () => {
    const a = generateInvoiceNumber()
    const b = generateInvoiceNumber()
    expect(a).not.toBe(b)
  })
})
