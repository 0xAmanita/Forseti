/**
 * RBAC Middleware
 * Role-based and permission-based access control
 */

import { Context, Next } from 'hono';
import { logger } from '../utils/logger';
import { hasPermission, hasAnyPermission } from '../utils/permissions';
import { AuditService } from '../services/audit.service';
import { UserRole, Permission, ErrorCode, ContextUser, HonoVariables } from '../types';

/**
 * Require specific role(s)
 */
export const requireRole = (...allowedRoles: UserRole[]) => {
  return async (c: Context<{ Variables: HonoVariables }>, next: Next) => {
    const user = c.get('user') as ContextUser;

    if (!user) {
      return c.json(
        {
          success: false,
          error: 'Authentication required',
          code: ErrorCode.UNAUTHORIZED,
        },
        401 as const
      );
    }

    const hasRole = allowedRoles.some((role) => user.groups.includes(role));

    if (!hasRole) {
      logger.warn('Role check failed', {
        userId: user.userId,
        userRole: user.role,
        requiredRoles: allowedRoles,
      });

      // Log permission denied
      await AuditService.logPermissionDenied(
        user.userId,
        user.email,
        user.role,
        `Access with roles: ${allowedRoles.join(', ')}`,
        c.req.path
      );

      return c.json(
        {
          success: false,
          error: 'Insufficient permissions',
          code: ErrorCode.FORBIDDEN,
          details: { required: allowedRoles },
        },
        403 as const
      );
    }

    return await next();
  };
};

/**
 * Require specific permission
 */
export const requirePermission = (permission: Permission) => {
  return async (c: Context<{ Variables: HonoVariables }>, next: Next) => {
    const user = c.get('user') as ContextUser;

    if (!user) {
      return c.json(
        {
          success: false,
          error: 'Authentication required',
          code: ErrorCode.UNAUTHORIZED,
        },
        401 as const
      );
    }

    if (!hasPermission(user.role, permission)) {
      logger.warn('Permission check failed', {
        userId: user.userId,
        userRole: user.role,
        requiredPermission: permission,
      });

      // Log permission denied
      await AuditService.logPermissionDenied(
        user.userId,
        user.email,
        user.role,
        permission,
        c.req.path
      );

      return c.json(
        {
          success: false,
          error: 'Insufficient permissions',
          code: ErrorCode.FORBIDDEN,
          details: { required: permission },
        },
        403 as const
      );
    }

    return await next();
  };
};

/**
 * Require any of the specified permissions
 */
export const requireAnyPermission = (...permissions: Permission[]) => {
  return async (c: Context<{ Variables: HonoVariables }>, next: Next) => {
    const user = c.get('user') as ContextUser;

    if (!user) {
      return c.json(
        {
          success: false,
          error: 'Authentication required',
          code: ErrorCode.UNAUTHORIZED,
        },
        401 as const
      );
    }

    if (!hasAnyPermission(user.role, permissions)) {
      logger.warn('Permission check failed', {
        userId: user.userId,
        userRole: user.role,
        requiredPermissions: permissions,
      });

      // Log permission denied
      await AuditService.logPermissionDenied(
        user.userId,
        user.email,
        user.role,
        `Any of: ${permissions.join(', ')}`,
        c.req.path
      );

      return c.json(
        {
          success: false,
          error: 'Insufficient permissions',
          code: ErrorCode.FORBIDDEN,
          details: { required: permissions },
        },
        403 as const
      );
    }

    return await next();
  };
};

/**
 * Admin only middleware
 */
export const adminOnly = requireRole('Admin');

/**
 * Admin or Accountant only
 */
export const adminOrAccountant = requireRole('Admin', 'Accountant');
