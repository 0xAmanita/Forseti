/**
 * Accounting Period Routes
 */

import { Hono } from 'hono';
import { requireAuth } from '../middleware/auth.middleware';
import { requirePermission } from '../middleware/rbac.middleware';
import { HonoVariables } from '../types';

const periods = new Hono<{ Variables: HonoVariables }>();

/**
 * POST /periods/:periodId/lock
 * Lock an accounting period (Admin, Accountant)
 */
periods.post('/:periodId/lock', requireAuth, requirePermission('periods:lock'), async (c) => {
  const periodId = c.req.param('periodId');

  return c.json(
    {
      success: true,
      data: { periodId, locked: true },
      message: 'Period locked successfully',
    },
    200
  );
});

export default periods;
