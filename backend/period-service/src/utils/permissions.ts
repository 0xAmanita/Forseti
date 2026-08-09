/**
 * Role & Permission Helper Utility for Period Service
 */

import { UserRole, PeriodPermission, ROLE_PERMISSIONS } from "../types"

export function getPermissionsForRole(role: UserRole): PeriodPermission[] {
  return ROLE_PERMISSIONS[role] || []
}

export function hasPermission(
  role: UserRole,
  permission: PeriodPermission
): boolean {
  return getPermissionsForRole(role).includes(permission)
}
