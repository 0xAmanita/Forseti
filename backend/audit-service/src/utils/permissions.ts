/**
 * Role and Permission Evaluation Utility
 *
 * Helper functions to check if a user role possesses a specific permission
 * based on the central ROLE_PERMISSIONS matrix.
 */

import { UserRole, Permission, ROLE_PERMISSIONS } from "../types"

/**
 * Returns array of permissions granted to a given role
 */
export function getPermissionsForRole(role: UserRole): Permission[] {
  return ROLE_PERMISSIONS[role] || []
}

/**
 * Evaluates whether a role possesses a specific permission (supports wildcard '*')
 */
export function hasPermission(role: UserRole, permission: Permission): boolean {
  const permissions = getPermissionsForRole(role)

  // Wildcard permission granted (e.g. Admin role)
  if (permissions.includes("*")) {
    return true
  }

  return permissions.includes(permission)
}

/**
 * Evaluates whether a role possesses ANY of the provided permissions
 */
export function hasAnyPermission(
  role: UserRole,
  permissions: Permission[]
): boolean {
  return permissions.some((permission) => hasPermission(role, permission))
}
