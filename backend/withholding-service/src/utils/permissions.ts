/**
 * Role & Permission Helper Utility for Withholding Service
 */

import { UserRole, WithholdingPermission, ROLE_PERMISSIONS } from "../types"

export function getPermissionsForRole(role: UserRole): WithholdingPermission[] {
  return ROLE_PERMISSIONS[role] || []
}

export function hasPermission(
  role: UserRole,
  permission: WithholdingPermission
): boolean {
  return getPermissionsForRole(role).includes(permission)
}
