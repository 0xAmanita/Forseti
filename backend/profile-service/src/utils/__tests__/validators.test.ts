import { describe, it, expect } from "vitest"
import {
  assertValidTIN,
  assertValidRdoCode,
  assertValidTaxType,
  assertValidClassification,
  assertValidEmail,
  assertValidContactNumber,
} from "../validators"

describe("assertValidTIN", () => {
  it("accepts a valid 9-digit TIN", () => {
    expect(() => assertValidTIN("123456789")).not.toThrow()
  })

  it("accepts a valid 12-digit TIN with branch code", () => {
    expect(() => assertValidTIN("123456789000")).not.toThrow()
  })

  it("accepts TIN with hyphens", () => {
    expect(() => assertValidTIN("123-456-789")).not.toThrow()
  })

  it("rejects all-zeros TIN", () => {
    expect(() => assertValidTIN("000000000")).toThrow(
      "TIN cannot contain all zeros"
    )
  })

  it("rejects TIN with letters", () => {
    expect(() => assertValidTIN("12345A789")).toThrow(
      "TIN must contain digits only"
    )
  })

  it("accepts a valid 14-digit TIN with 5-digit branch code", () => {
    expect(() => assertValidTIN("12345678900000")).not.toThrow()
  })

  it("rejects TIN with wrong length", () => {
    expect(() => assertValidTIN("12345")).toThrow(
      "TIN must contain 9 to 14 digits"
    )
  })

  it("rejects empty TIN", () => {
    expect(() => assertValidTIN("")).toThrow("TIN is required")
  })
})

describe("assertValidRdoCode", () => {
  it("accepts a 3-digit RDO code", () => {
    expect(() => assertValidRdoCode("042")).not.toThrow()
  })

  it("rejects RDO code with wrong length", () => {
    expect(() => assertValidRdoCode("42")).toThrow()
  })
})

describe("assertValidTaxType", () => {
  it("accepts VAT", () => {
    expect(() => assertValidTaxType("VAT")).not.toThrow()
  })

  it("rejects invalid tax type", () => {
    expect(() => assertValidTaxType("Invalid")).toThrow()
  })
})

describe("assertValidClassification", () => {
  it("accepts all valid classifications", () => {
    expect(() => assertValidClassification("Micro")).not.toThrow()
    expect(() => assertValidClassification("Small")).not.toThrow()
    expect(() => assertValidClassification("Medium")).not.toThrow()
    expect(() => assertValidClassification("Large")).not.toThrow()
  })

  it("rejects invalid classification", () => {
    expect(() => assertValidClassification("Giant")).toThrow()
  })
})

describe("assertValidEmail", () => {
  it("accepts undefined or empty email", () => {
    expect(() => assertValidEmail(undefined)).not.toThrow()
    expect(() => assertValidEmail("")).not.toThrow()
    expect(() => assertValidEmail("   ")).not.toThrow()
  })

  it("accepts valid email addresses", () => {
    expect(() => assertValidEmail("finance@company.com")).not.toThrow()
    expect(() => assertValidEmail("tax.compliance@acme.ph")).not.toThrow()
    expect(() => assertValidEmail("admin+bir@corp.org.ph")).not.toThrow()
  })

  it("rejects malformed email addresses", () => {
    expect(() => assertValidEmail("plainaddress")).toThrow(
      "Invalid email address format"
    )
    expect(() => assertValidEmail("@missingusername.com")).toThrow(
      "Invalid email address format"
    )
    expect(() => assertValidEmail("user@domain")).toThrow(
      "Invalid email address format"
    )
    expect(() => assertValidEmail("user@domain.c")).toThrow(
      "Invalid email address format"
    )
  })
})

describe("assertValidContactNumber", () => {
  it("accepts undefined or empty contact number", () => {
    expect(() => assertValidContactNumber(undefined)).not.toThrow()
    expect(() => assertValidContactNumber("")).not.toThrow()
    expect(() => assertValidContactNumber("   ")).not.toThrow()
  })

  it("accepts valid Philippine mobile numbers", () => {
    expect(() => assertValidContactNumber("09171234567")).not.toThrow()
    expect(() => assertValidContactNumber("0918-123-4567")).not.toThrow()
    expect(() => assertValidContactNumber("+639171234567")).not.toThrow()
    expect(() => assertValidContactNumber("+63 917 123 4567")).not.toThrow()
  })

  it("accepts valid Philippine landlines", () => {
    expect(() => assertValidContactNumber("(02) 8123-4567")).not.toThrow()
    expect(() => assertValidContactNumber("02-8123-4567")).not.toThrow()
    expect(() => assertValidContactNumber("0281234567")).not.toThrow()
    expect(() => assertValidContactNumber("+63281234567")).not.toThrow()
    expect(() => assertValidContactNumber("(032) 123-4567")).not.toThrow()
    expect(() => assertValidContactNumber("082-123-4567")).not.toThrow()
  })

  it("rejects invalid contact numbers", () => {
    expect(() => assertValidContactNumber("12345")).toThrow(
      "Invalid contact number"
    )
    expect(() => assertValidContactNumber("08171234567")).toThrow(
      "Invalid contact number"
    )
    expect(() => assertValidContactNumber("091712345")).toThrow(
      "Invalid contact number"
    )
    expect(() => assertValidContactNumber("abcdefghijk")).toThrow(
      "Invalid contact number"
    )
  })
})
