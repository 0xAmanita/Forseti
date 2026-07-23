/**
 * Reporting Routes
 *
 * The reporting module itself hasn't been built yet - this route exists
 * so the 'reports:export' permission has a real endpoint to enforce RBAC on
 * ahead of that module landing.
 */

import { Hono } from 'hono';
import { v4 as uuidv4 } from 'uuid';
import { requireAuth } from '../middleware/auth.middleware';
import { requirePermission } from '../middleware/rbac.middleware';
import { HonoVariables } from '../types';

const reports = new Hono<{ Variables: HonoVariables }>();

/**
 * POST /reports/tax
 * Generate a tax report (Admin, Accountant)
 */
reports.post('/tax', requireAuth, requirePermission('reports:export'), async (c) => {
  return c.json(
    {
      success: true,
      data: { reportId: uuidv4(), type: 'tax', status: 'GENERATED' },
      message: 'Tax report generated successfully',
    },
    200
  );
});

export default reports;
