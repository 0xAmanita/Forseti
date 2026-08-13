import { useAuth } from '../contexts/AuthHook';
import type { UserRole } from '../types';

export function useRBAC() {
  const { user } = useAuth();
  const role: UserRole | undefined = user?.role;

  const isAdmin = role === 'Admin';
  const isAccountant = role === 'Accountant';
  const isEncoder = role === 'Encoder';
  const isReadOnly = role === 'ReadOnly';

  // System Administration
  const canManageUsers = isAdmin;
  const canEditSellerProfile = isAdmin;
  const canManageTaxRates = isAdmin;
  const canManageInvoiceSeries = isAdmin;

  // Accounting Periods
  const canLockPeriods = isAdmin || isAccountant;
  const canUnlockPeriods = isAdmin;

  // Sales Invoices & Credit/Debit Memos
  const canCreateSalesInvoice = isAdmin || isAccountant || isEncoder;
  const canEditSalesInvoice = isAdmin || isAccountant || isEncoder;
  const canIssueSalesInvoice = isAdmin || isAccountant;
  const canVoidSalesInvoice = isAdmin || isAccountant;
  const canRecordPayments = isAdmin || isAccountant;
  const canIssueMemos = isAdmin || isAccountant;

  // Purchase Invoices & Withholding Tax
  const canCreatePurchaseInvoice = isAdmin || isAccountant || isEncoder;
  const canEditPurchaseInvoice = isAdmin || isAccountant || isEncoder;
  const canPostPurchaseInvoice = isAdmin || isAccountant;
  const canCancelPurchaseInvoice = isAdmin || isAccountant;
  const canComputeEwt = isAdmin || isAccountant;

  // Withholding tax worksheets & BIR returns (returns:prepare / returns:read)
  const canPrepareReturns = isAdmin || isAccountant;
  const canReadReturns = isAdmin || isAccountant || isReadOnly;

  // Master Data
  const canEditCustomers = isAdmin || isAccountant || isEncoder;
  const canEditSuppliers = isAdmin || isAccountant || isEncoder;

  // Audit Logs
  const canViewAuditLogs = isAdmin || isAccountant;

  return {
    role,
    isAdmin,
    isAccountant,
    isEncoder,
    isReadOnly,
    canManageUsers,
    canEditSellerProfile,
    canManageTaxRates,
    canManageInvoiceSeries,
    canLockPeriods,
    canUnlockPeriods,
    canCreateSalesInvoice,
    canEditSalesInvoice,
    canIssueSalesInvoice,
    canVoidSalesInvoice,
    canRecordPayments,
    canIssueMemos,
    canCreatePurchaseInvoice,
    canEditPurchaseInvoice,
    canPostPurchaseInvoice,
    canCancelPurchaseInvoice,
    canComputeEwt,
    canPrepareReturns,
    canReadReturns,
    canEditCustomers,
    canEditSuppliers,
    canViewAuditLogs,
  };
}
