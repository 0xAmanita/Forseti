/**
 * Permissions Utility
 * Role-based permission checking
 */

import { UserRole, Permission, ROLE_PERMISSIONS } from '../types';

/**
 * Get permissions for a role
 */
export function getPermissionsForRole(role: UserRole): Permission[] {
  return ROLE_PERMISSIONS[role] || [];
}

/**
 * Check if a role has a specific permission
 */
export function hasPermission(role: UserRole, permission: Permission): boolean {
  const permissions = getPermissionsForRole(role);
  
  // Admin has all permissions
  if (permissions.includes('*')) {
    return true;
  }
  
  // Check exact match
  if (permissions.includes(permission)) {
    return true;
  }
  
  // Check wildcard match (e.g., 'invoices:*' matches 'invoices:read')
  const wildcardMatch = permissions.some((p) => {
    if (p.endsWith(':*')) {
      const prefix = p.slice(0, -1); // Remove '*'
      return permission.startsWith(prefix);
    }
    return false;
  });
  
  return wildcardMatch;
}

/**
 * Check if user has any of the required permissions
 */
export function hasAnyPermission(
  role: UserRole,
  permissions: Permission[]
): boolean {
  return permissions.some((permission) => hasPermission(role, permission));
}

/**
 * Check if user has all of the required permissions
 */
export function hasAllPermissions(
  role: UserRole,
  permissions: Permission[]
): boolean {
  return permissions.every((permission) => hasPermission(role, permission));
}

/**
 * Check if a role can perform an action on a resource
 */
export function canAccessResource(
  role: UserRole,
  resource: string,
  action: 'read' | 'write' | 'delete'
): boolean {
  const permission = `${resource}:${action}` as Permission;
  return hasPermission(role, permission);
}

/**
 * Get all unique permissions across multiple roles
 */
export function mergePermissions(...roles: UserRole[]): Permission[] {
  const allPermissions = roles.flatMap((role) => getPermissionsForRole(role));
  return Array.from(new Set(allPermissions));
}
