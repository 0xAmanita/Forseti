/**
 * Invoice Routes
 */

import { Hono } from 'hono';
import { v4 as uuidv4 } from 'uuid';
import { requireAuth } from '../middleware/auth.middleware';
import { requirePermission } from '../middleware/rbac.middleware';
import { HonoVariables } from '../types';

const invoices = new Hono<{ Variables: HonoVariables }>();

/**
 * POST /invoices
 * Create an invoice record (Admin, Accountant, Encoder)
 */
invoices.post('/', requireAuth, requirePermission('invoices:write'), async (c) => {
  const body = await c.req.json().catch(() => ({}));

  return c.json(
    {
      success: true,
      data: { invoiceId: uuidv4(), ...body },
      message: 'Invoice created successfully',
    },
    201
  );
});

export default invoices;
