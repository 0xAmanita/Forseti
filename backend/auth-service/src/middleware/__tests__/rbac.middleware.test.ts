import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Context } from 'hono';
import { requireRole, requirePermission, requireAnyPermission, adminOnly } from '../rbac.middleware';
import { HonoVariables, ContextUser } from '../../types';

vi.mock('../../utils/logger', () => ({
  logger: { warn: vi.fn(), debug: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

const mockLogPermissionDenied = vi.hoisted(() => vi.fn());
vi.mock('../../services/audit.service', () => ({
  AuditService: { logPermissionDenied: mockLogPermissionDenied },
}));

function createMockContext(user?: Partial<ContextUser>): Context<AppEnv> {
  const contextUser: ContextUser | undefined = user
    ? {
        userId: 'user-123',
        email: 'test@example.com',
        groups: ['Encoder'],
        role: 'Encoder',
        permissions: [],
        ...user,
      }
    : undefined;

  const json = vi.fn().mockReturnValue({} as any);

  return {
    get: vi.fn((key: string) => {
      if (key === 'user') return contextUser;
      return undefined;
    }),
    req: { path: '/test' },
    json,
    set: vi.fn(),
    var: {},
    // Hono runtime bits
    newResponse: vi.fn(),
    body: vi.fn(),
    text: vi.fn(),
    html: vi.fn(),
    redirect: vi.fn(),
    res: undefined as any,
    event: undefined as any,
    executionCtx: undefined as any,
    render: vi.fn(),
    notFound: vi.fn(),
    header: vi.fn(),
    status: vi.fn(),
  } as unknown as Context<AppEnv>;
}

function createNext() {
  return vi.fn().mockResolvedValue(undefined);
}

describe('requireRole', () => {
  beforeEach(() => {
    mockLogPermissionDenied.mockReset();
  });

  it('calls next when user has one of the allowed roles', async () => {
    const c = createMockContext({ groups: ['Admin'], role: 'Admin' });
    const next = createNext();
    const handler = requireRole('Admin');

    await handler(c, next);

    expect(next).toHaveBeenCalledOnce();
    expect(c.json).not.toHaveBeenCalled();
  });

  it('returns 403 when user does not have any allowed role', async () => {
    const c = createMockContext({ groups: ['ReadOnly'], role: 'ReadOnly' });
    const next = createNext();
    const handler = requireRole('Admin', 'Accountant');

    const result = await handler(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(c.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: 'Insufficient permissions',
      }),
      403
    );
    expect(mockLogPermissionDenied).toHaveBeenCalledOnce();
  });

  it('returns 401 when no user is present', async () => {
    const c = createMockContext();
    const next = createNext();
    const handler = requireRole('Admin');

    const result = await handler(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(c.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: 'Authentication required',
      }),
      401
    );
  });
});

describe('adminOnly', () => {
  beforeEach(() => {
    mockLogPermissionDenied.mockReset();
  });

  it('calls next for Admin user', async () => {
    const c = createMockContext({ groups: ['Admin'], role: 'Admin' });
    const next = createNext();

    await adminOnly(c, next);

    expect(next).toHaveBeenCalledOnce();
  });

  it('returns 403 for non-Admin user', async () => {
    const c = createMockContext({ groups: ['Encoder'], role: 'Encoder' });
    const next = createNext();

    await adminOnly(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(c.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false }),
      403
    );
  });
});

describe('requirePermission', () => {
  beforeEach(() => {
    mockLogPermissionDenied.mockReset();
  });

  it('calls next when user has the required permission', async () => {
    const c = createMockContext({ groups: ['Accountant'], role: 'Accountant' });
    const next = createNext();
    const handler = requirePermission('invoices:write');

    await handler(c, next);

    expect(next).toHaveBeenCalledOnce();
    expect(c.json).not.toHaveBeenCalled();
  });

  it('returns 403 when user lacks the required permission', async () => {
    const c = createMockContext({ groups: ['ReadOnly'], role: 'ReadOnly' });
    const next = createNext();
    const handler = requirePermission('invoices:write');

    const result = await handler(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(c.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: 'Insufficient permissions',
        details: { required: 'invoices:write' },
      }),
      403
    );
    expect(mockLogPermissionDenied).toHaveBeenCalledOnce();
  });

  it('returns 401 when no user is present', async () => {
    const c = createMockContext();
    const next = createNext();
    const handler = requirePermission('invoices:write');

    const result = await handler(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(c.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: 'Authentication required',
      }),
      401
    );
  });

  it('allows Admin for any permission', async () => {
    const c = createMockContext({ groups: ['Admin'], role: 'Admin' });
    const next = createNext();
    const handler = requirePermission('system:configure');

    await handler(c, next);

    expect(next).toHaveBeenCalledOnce();
  });
});

describe('requireAnyPermission', () => {
  beforeEach(() => {
    mockLogPermissionDenied.mockReset();
  });

  it('calls next when user has at least one required permission', async () => {
    const c = createMockContext({ groups: ['Encoder'], role: 'Encoder' });
    const next = createNext();
    const handler = requireAnyPermission('invoices:write', 'audit:read');

    await handler(c, next);

    expect(next).toHaveBeenCalledOnce();
  });

  it('returns 403 when user has none of the required permissions', async () => {
    const c = createMockContext({ groups: ['ReadOnly'], role: 'ReadOnly' });
    const next = createNext();
    const handler = requireAnyPermission('invoices:write', 'periods:lock');

    const result = await handler(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(c.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: 'Insufficient permissions',
        details: { required: ['invoices:write', 'periods:lock'] },
      }),
      403
    );
    expect(mockLogPermissionDenied).toHaveBeenCalledOnce();
  });

  it('returns 401 when no user is present', async () => {
    const c = createMockContext();
    const next = createNext();
    const handler = requireAnyPermission('invoices:write');

    const result = await handler(c, next);

    expect(next).not.toHaveBeenCalled();
    expect(c.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: 'Authentication required',
      }),
      401
    );
  });
});
