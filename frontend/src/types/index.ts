export type UserRole = 'Admin' | 'Accountant' | 'Encoder' | 'ReadOnly';

export interface User {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  status: string;
  permissions: string[];
  mfaEnabled: boolean;
  department?: string;
  employeeId?: string;
  createdAt: string;
  createdBy?: string;
}

export interface LoginResponse {
  success: boolean;
  data?: {
    accessToken: string;
    idToken: string;
    refreshToken: string;
    expiresIn: number;
    user: User;
  };
  challengeName?: string;
  session?: string;
  secretCode?: string;
  message?: string;
  error?: string;
  code?: string;
}

export interface ChallengeResponse {
  success: boolean;
  challengeName?: string;
  session?: string;
  secretCode?: string;
  message?: string;
  error?: string;
  code?: string;
  data?: {
    accessToken: string;
    idToken: string;
    refreshToken: string;
    expiresIn: number;
    user: User;
  };
}

export interface ApiError {
  success: false;
  error: string;
  code: string;
  details?: Record<string, unknown>;
}

export type AttachmentStatus = 'PENDING' | 'CONFIRMED' | 'ARCHIVED';

export interface PurchaseInvoiceAttachmentUploadRequest {
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  contentMD5: string;
}

export interface InitiatePurchaseInvoiceAttachmentResult {
  attachmentId: string;
  uploadUrl: string;
  expiresIn: number;
}

export interface ConfirmAttachmentResult {
  attachmentId: string;
  status: AttachmentStatus;
  confirmedAt: string;
}

export interface PurchaseInvoiceAttachmentListItem {
  attachmentId: string;
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  status: AttachmentStatus;
  uploadedByEmail: string;
  createdAt: string;
  url: string;
  expiresIn: number;
}

export const PERMISSIONS: Record<string, string[]> = {
  Admin: ['users:read', 'users:write', 'users:delete', 'periods:lock', 'reports:read', 'invoices:read', 'invoices:write'],
  Accountant: ['periods:lock', 'reports:read', 'invoices:read', 'invoices:write'],
  Encoder: ['invoices:read', 'invoices:write'],
  ReadOnly: ['invoices:read'],
};

export const RBAC_MATRIX: Record<string, Record<string, string>> = {
  'GET /users': { Admin: '✅', Accountant: '❌', Encoder: '❌', ReadOnly: '❌' },
  'POST /users': { Admin: '✅', Accountant: '❌', Encoder: '❌', ReadOnly: '❌' },
  'PATCH /users/:id': { Admin: '✅', Accountant: '❌', Encoder: '❌', ReadOnly: '❌' },
  'POST /users/:id/deactivate': { Admin: '✅', Accountant: '❌', Encoder: '❌', ReadOnly: '❌' },
  'POST /periods/:id/lock': { Admin: '✅', Accountant: '✅', Encoder: '❌', ReadOnly: '❌' },
  'POST /reports/tax': { Admin: '✅', Accountant: '✅', Encoder: '❌', ReadOnly: '❌' },
  'POST /invoices': { Admin: '✅', Accountant: '✅', Encoder: '✅', ReadOnly: '❌' },
  'GET /invoices': { Admin: '✅', Accountant: '✅', Encoder: '✅', ReadOnly: '✅' },
};
