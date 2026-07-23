/**
 * Audit Middleware
 * Automatic API call logging
 */

import { Context, Next } from 'hono';
import { AuditService } from '../services/audit.service';
import { ContextUser, HonoVariables } from '../types';

/**
 * Audit middleware - logs API calls for state-changing operations
 */
export const auditMiddleware = async (c: Context<{ Variables: HonoVariables }>, next: Next) => {
  const startTime = Date.now();
  const method = c.req.method;
  const path = c.req.path;

  // Get user info if available
  const user = c.get('user') as ContextUser | undefined;
  const userId = user?.userId;
  const email = user?.email;

  // Get request metadata
  const ipAddress = c.req.header('x-forwarded-for') || c.req.header('x-real-ip');
  const userAgent = c.req.header('user-agent');

  await next();

  const endTime = Date.now();
  const duration = endTime - startTime;
  const statusCode = c.res.status;

  // Only log state-changing operations
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    await AuditService.logApiCall(
      method,
      path,
      statusCode,
      userId,
      email,
      duration,
      ipAddress,
      userAgent
    );
  }
};
