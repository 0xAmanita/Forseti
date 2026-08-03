/**
 * Role & Permission Helper Utility for Supplier Service
 */

import { UserRole, Permission, ROLE_PERMISSIONS } from "../types"

export function getPermissionsForRole(role: UserRole): Permission[] {
  return ROLE_PERMISSIONS[role] || []
}

export function hasPermission(
  role: UserRole,
  permission: Permission
): boolean {
  const permissions = getPermissionsForRole(role)

  if (permissions.includes("*")) {
    return true
  }

  return permissions.includes(permission)
}

export function hasAnyPermission(
  role: UserRole,
  permissions: Permission[]
): boolean {
  return permissions.some((permission) => hasPermission(role, permission))
}
