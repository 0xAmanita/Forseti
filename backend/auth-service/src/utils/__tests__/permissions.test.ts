import { describe, it, expect } from "vitest"
import {
  getPermissionsForRole,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  canAccessResource,
  mergePermissions,
} from "../permissions"
import type { UserRole } from "../../types"

describe("getPermissionsForRole", () => {
  it("returns wildcard for Admin", () => {
    const result = getPermissionsForRole("Admin")
    expect(result).toEqual(["*"])
  })

  it("returns correct permissions for Accountant", () => {
    const result = getPermissionsForRole("Accountant")
    expect(result).toContain("invoices:read")
    expect(result).toContain("invoices:write")
    expect(result).toContain("invoices:delete")
    expect(result).toContain("purchases:read")
    expect(result).toContain("purchases:write")
    expect(result).toContain("purchases:delete")
    expect(result).toContain("returns:read")
    expect(result).toContain("returns:prepare")
    expect(result).toContain("periods:read")
    expect(result).toContain("periods:lock")
    expect(result).not.toContain("periods:unlock")
    expect(result).toContain("reports:read")
    expect(result).toContain("reports:export")
    expect(result).toContain("audit:read")
    expect(result).toContain("tax-rates:read")
    expect(result).toContain("tax-rates:write")
    expect(result).toContain("customers:read")
    expect(result).toContain("customers:write")
    expect(result).not.toContain("users:read")
    expect(result).not.toContain("system:configure")
  })

  it("returns correct permissions for Encoder", () => {
    const result = getPermissionsForRole("Encoder")
    expect(result).toEqual([
      "invoices:read",
      "invoices:write",
      "purchases:read",
      "purchases:write",
      "periods:read",
      "reports:read",
      "tax-rates:read",
      "customers:read",
      "customers:write",
      "suppliers:read",
      "suppliers:write",
    ])
  })

  it("returns correct permissions for ReadOnly", () => {
    const result = getPermissionsForRole("ReadOnly")
    expect(result).toEqual([
      "invoices:read",
      "purchases:read",
      "returns:read",
      "periods:read",
      "reports:read",
      "tax-rates:read",
      "customers:read",
      "suppliers:read",
    ])
  })

  it("returns empty array for unknown role", () => {
    const result = getPermissionsForRole("Unknown" as UserRole)
    expect(result).toEqual([])
  })
})

describe("hasPermission", () => {
  it("allows Admin to do anything via wildcard", () => {
    expect(hasPermission("Admin", "users:read")).toBe(true)
    expect(hasPermission("Admin", "system:configure")).toBe(true)
    expect(hasPermission("Admin", "audit:read")).toBe(true)
  })

  it("allows Accountant to access own permissions", () => {
    expect(hasPermission("Accountant", "invoices:read")).toBe(true)
    expect(hasPermission("Accountant", "invoices:write")).toBe(true)
    expect(hasPermission("Accountant", "periods:lock")).toBe(true)
    expect(hasPermission("Accountant", "audit:read")).toBe(true)
  })

  it("denies Accountant from accessing Admin-only permissions", () => {
    expect(hasPermission("Accountant", "users:read")).toBe(false)
    expect(hasPermission("Accountant", "users:write")).toBe(false)
    expect(hasPermission("Accountant", "system:configure")).toBe(false)
  })

  it("allows Encoder to access own permissions", () => {
    expect(hasPermission("Encoder", "invoices:read")).toBe(true)
    expect(hasPermission("Encoder", "invoices:write")).toBe(true)
    expect(hasPermission("Encoder", "purchases:read")).toBe(true)
  })

  it("denies Encoder from accessing restricted permissions", () => {
    expect(hasPermission("Encoder", "invoices:delete")).toBe(false)
    expect(hasPermission("Encoder", "returns:prepare")).toBe(false)
    expect(hasPermission("Encoder", "periods:lock")).toBe(false)
    expect(hasPermission("Encoder", "audit:read")).toBe(false)
    expect(hasPermission("Encoder", "users:read")).toBe(false)
  })

  it("allows ReadOnly to access read-only permissions", () => {
    expect(hasPermission("ReadOnly", "invoices:read")).toBe(true)
    expect(hasPermission("ReadOnly", "purchases:read")).toBe(true)
    expect(hasPermission("ReadOnly", "returns:read")).toBe(true)
    expect(hasPermission("ReadOnly", "reports:read")).toBe(true)
  })

  it("denies ReadOnly from write/delete/prepare/lock permissions", () => {
    expect(hasPermission("ReadOnly", "invoices:write")).toBe(false)
    expect(hasPermission("ReadOnly", "invoices:delete")).toBe(false)
    expect(hasPermission("ReadOnly", "returns:prepare")).toBe(false)
    expect(hasPermission("ReadOnly", "periods:lock")).toBe(false)
  })
})

describe("hasAnyPermission", () => {
  it("returns true when role has at least one permission", () => {
    expect(hasAnyPermission("Encoder", ["audit:read", "invoices:write"])).toBe(
      true
    )
  })

  it("returns false when role has none of the permissions", () => {
    expect(
      hasAnyPermission("ReadOnly", ["invoices:write", "periods:lock"])
    ).toBe(false)
  })

  it("returns true for Admin regardless of permissions", () => {
    expect(
      hasAnyPermission("Admin", ["system:configure", "users:delete"])
    ).toBe(true)
  })
})

describe("hasAllPermissions", () => {
  it("returns true when role has all permissions", () => {
    expect(
      hasAllPermissions("Accountant", [
        "invoices:read",
        "invoices:write",
        "reports:read",
      ])
    ).toBe(true)
  })

  it("returns false when role lacks any permission", () => {
    expect(
      hasAllPermissions("Encoder", ["invoices:read", "invoices:delete"])
    ).toBe(false)
  })

  it("returns true for Admin regardless of permissions", () => {
    expect(
      hasAllPermissions("Admin", [
        "system:configure",
        "users:delete",
        "audit:read",
      ])
    ).toBe(true)
  })
})

describe("canAccessResource", () => {
  it("returns true when role has the resource:action permission", () => {
    expect(canAccessResource("Encoder", "invoices", "read")).toBe(true)
    expect(canAccessResource("Accountant", "periods", "lock")).toBe(true)
  })

  it("returns false when role lacks the resource:action permission", () => {
    expect(canAccessResource("ReadOnly", "invoices", "write")).toBe(false)
    expect(canAccessResource("Encoder", "returns", "prepare")).toBe(false)
  })

  it("returns true for Admin on any resource and action", () => {
    expect(canAccessResource("Admin", "users", "delete")).toBe(true)
    expect(canAccessResource("Admin", "system", "read")).toBe(true)
  })
})

describe("mergePermissions", () => {
  it("combines permissions from multiple roles", () => {
    const merged = mergePermissions("Encoder", "ReadOnly")
    expect(merged).toContain("invoices:read")
    expect(merged).toContain("invoices:write")
    expect(merged).toContain("purchases:read")
    expect(merged).toContain("purchases:write")
    expect(merged).toContain("returns:read")
    expect(merged).toContain("reports:read")
  })

  it("deduplicates permissions", () => {
    const merged = mergePermissions("ReadOnly", "ReadOnly")
    expect(merged.length).toBe(getPermissionsForRole("ReadOnly").length)
  })
})
