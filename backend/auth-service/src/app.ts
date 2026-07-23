/**
 * Main Hono Application
 * API setup with middleware and routes
 */

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger as honoLogger } from 'hono/logger';
import { auditMiddleware } from './middleware/audit.middleware';
import authRoutes from './routes/auth.routes';
import usersRoutes from './routes/users.routes';
import periodsRoutes from './routes/periods.routes';
import reportsRoutes from './routes/reports.routes';
import invoicesRoutes from './routes/invoices.routes';
import { logger } from './utils/logger';
import { ErrorCode, AppError, HonoVariables } from './types';

// Create Hono app with typed context variables
const app = new Hono<{ Variables: HonoVariables }>();

// Global middleware
app.use('*', honoLogger());

app.use(
  '*',
  cors({
    origin: (origin) => {
      // Allow all origins in development, specific origins in production
      const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',') || [
        'http://localhost:3000',
        'http://localhost:5173',
      ];
      
      if (process.env.NODE_ENV === 'development') {
        return origin;
      }
      
      return allowedOrigins.includes(origin) ? origin : allowedOrigins[0];
    },
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    exposeHeaders: ['Content-Length', 'X-Request-Id'],
    maxAge: 86400, // 24 hours
  })
);

// Audit middleware
app.use('*', auditMiddleware);

// Health check endpoint
app.get('/health', (c) => {
  return c.json({
    status: 'healthy',
    service: 'ph-tax-auth-service',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
  });
});

// API routes
app.route('/auth', authRoutes);
app.route('/users', usersRoutes);
app.route('/periods', periodsRoutes);
app.route('/reports', reportsRoutes);
app.route('/invoices', invoicesRoutes);

// 404 handler
app.notFound((c) => {
  return c.json(
    {
      success: false,
      error: 'Resource not found',
      code: ErrorCode.NOT_FOUND,
      path: c.req.path,
    },
    404
  );
});

// Global error handler
app.onError((err, c) => {
  logger.error('Unhandled error', err, {
    path: c.req.path,
    method: c.req.method,
  });

  if (err instanceof AppError) {
    return c.json(
      {
        success: false,
        error: err.message,
        code: err.code,
        details: err.details,
      },
      err.statusCode as any
    );
  }

  // Generic error response
  return c.json(
    {
      success: false,
      error: process.env.NODE_ENV === 'development' ? err.message : 'Internal server error',
      code: ErrorCode.INTERNAL_ERROR,
    },
    500 as const
  );
});

export default app;
