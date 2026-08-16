import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthHook';
import { useRBAC } from '../hooks/useRBAC';
import { Icon, type IconName } from './icons';
import ConfirmDialog from './ConfirmDialog';

const SIDEBAR_WIDTH = 240;
const SIDEBAR_COLLAPSED_WIDTH = 56;

const getLinkClass = ({ isActive, collapsed }: { isActive: boolean; collapsed: boolean }): string =>
  [
    'flex items-center gap-2.5 text-[13.5px] no-underline whitespace-nowrap overflow-hidden text-ellipsis rounded-md',
    collapsed ? 'justify-center py-2.5 px-0' : 'justify-start px-3.5 py-2',
    'my-0.5 mx-2',
    isActive
      ? 'font-semibold text-slate-50 bg-slate-950 [box-shadow:inset_3px_0_0_0_#2b8a87]'
      : 'font-normal text-slate-400',
    isActive ? '' : 'hover:bg-[#263449] hover:text-slate-200',
  ].join(' ');

interface NavItem {
  section: string;
  to: string;
  label: string;
  icon: IconName;
  adminOnly?: boolean;
  accountantOnly?: boolean;
  returnsOnly?: boolean;
  lockPeriodsOnly?: boolean;
  taxRatesOnly?: boolean;
}

const sections = [
  { key: 'overview', label: 'Overview' },
  { key: 'sales', label: 'Sales' },
  { key: 'purchases', label: 'Purchases' },
  { key: 'tax', label: 'Tax & Compliance' },
  { key: 'master', label: 'Master Data' },
  { key: 'admin', label: 'Administration' },
];

const navItems: NavItem[] = [
  { section: 'overview', to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },

  { section: 'sales', to: '/invoices', label: 'Sales Invoices', icon: 'fileText' },
  { section: 'sales', to: '/reports/sales', label: 'Sales Report', icon: 'report' },
  { section: 'sales', to: '/reports/ar-aging', label: 'AR Aging Report', icon: 'aging' },

  { section: 'purchases', to: '/purchase-invoices', label: 'Purchase Invoices', icon: 'fileText' },
  { section: 'purchases', to: '/reports/purchases', label: 'Purchase Report', icon: 'report' },
  { section: 'purchases', to: '/reports/ap-aging', label: 'AP Aging Report', icon: 'aging' },

  { section: 'tax', to: '/withholding-tax/2307', label: 'BIR Form 2307', icon: 'fileText' },
  { section: 'tax', to: '/tax/withholding', label: 'Withholding Worksheets', icon: 'fileText', returnsOnly: true },
  { section: 'tax', to: '/tax/vat/2550q', label: 'BIR Form 2550Q', icon: 'fileText' },
  { section: 'tax', to: '/tax/slsp', label: 'SLSP', icon: 'report' },
  { section: 'tax', to: '/reports/tax-register', label: 'Tax Register', icon: 'book' },
  { section: 'tax', to: '/invoice-series', label: 'Invoice Series', icon: 'list' },
  { section: 'tax', to: '/periods', label: 'Period Lock', icon: 'lock', lockPeriodsOnly: true },
  { section: 'tax', to: '/tax-rates', label: 'Tax Rates', icon: 'percent', taxRatesOnly: true },

  { section: 'master', to: '/customers', label: 'Customers', icon: 'users' },
  { section: 'master', to: '/suppliers', label: 'Suppliers', icon: 'truck' },
  { section: 'master', to: '/seller-profile', label: 'Company Profile', icon: 'building' },

  { section: 'admin', to: '/users', label: 'Users', icon: 'user', adminOnly: true },
  { section: 'admin', to: '/audit-logs', label: 'Audit Logs', icon: 'shield', accountantOnly: true },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const {
    isAdmin,
    isAccountant,
    canLockPeriods,
    canManageTaxRates,
    canReadReturns,
  } = useRBAC();

  const [collapsed, setCollapsed] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const sidebarWidth = collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH;

  const isVisible = (item: NavItem) => {
    if (item.adminOnly && !isAdmin) return false;
    if (item.accountantOnly && !(isAdmin || isAccountant)) return false;
    if (item.returnsOnly && !canReadReturns) return false;
    if (item.lockPeriodsOnly && !canLockPeriods) return false;
    if (item.taxRatesOnly && !canManageTaxRates) return false;
    return true;
  };

  const handleLogout = () => {
    setShowLogoutConfirm(true);
  };

  const performLogout = async () => {
    setLoggingOut(true);
    await logout();
    navigate('/login');
  };

  const accountInitial = (user?.firstName?.charAt(0) || user?.email?.charAt(0) || 'U').toUpperCase();

  return (
    <div className="flex min-h-screen bg-slate-950">
      <aside
        className="fixed inset-y-0 left-0 z-[100] flex flex-col bg-slate-900 border-r border-slate-700"
        style={{ width: sidebarWidth, transition: 'width 0.2s ease' }}
      >
        <div
          className="px-3 py-4 flex items-center gap-2 border-b border-slate-700"
          style={{ justifyContent: collapsed ? 'center' : 'space-between' }}
        >
          {!collapsed && (
            <span className="font-bold text-slate-50 text-[15px] whitespace-nowrap">
              PH Tax Invoicing
            </span>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="inline-flex items-center justify-center bg-transparent border-none text-slate-400 cursor-pointer p-1"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={16} />
          </button>
        </div>

        <nav className="flex-1 py-2 overflow-y-auto overflow-x-hidden">
          {sections.map((sec) => {
            const secItems = navItems.filter((item) => item.section === sec.key && isVisible(item));
            if (secItems.length === 0) return null;
            return (
              <div key={sec.key}>
                {!collapsed && (
                  <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-[0.6px] px-4 pt-4 pb-1.5 whitespace-nowrap overflow-hidden">
                    {sec.label}
                  </div>
                )}
                {secItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) => getLinkClass({ isActive, collapsed })}
                  >
                    <span className="inline-flex flex-shrink-0 w-[18px] justify-center">
                      <Icon name={item.icon} size={16} />
                    </span>
                    {!collapsed && <span>{item.label}</span>}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>

        {/* Account / Logout section */}
        <div className="border-t border-slate-700 px-3 py-3">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2.5">
              <div
                className="w-[30px] h-[30px] rounded-full bg-slate-700 flex items-center justify-center text-slate-400 font-bold text-[13px]"
                title={user?.email}
              >
                {accountInitial}
              </div>
              <button onClick={handleLogout} title="Log out" className="bg-transparent border-none text-slate-400 cursor-pointer p-1 hover:bg-slate-700 hover:text-slate-200">
                <Icon name="logout" size={16} />
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2.5">
                <div
                  className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-slate-400 font-bold text-[13px] flex-shrink-0"
                >
                  {accountInitial}
                </div>
                <div className="min-w-0">
                  <div className="text-slate-200 text-[13px] font-semibold overflow-hidden text-ellipsis whitespace-nowrap">
                    {user?.firstName ? `${user.firstName}${user.lastName ? ` ${user.lastName}` : ''}` : user?.email}
                  </div>
                  <div className="text-slate-500 text-[11px] mt-0.5">{user?.role}</div>
                </div>
              </div>
              <button
                onClick={handleLogout}
                className="flex items-center justify-center gap-2 w-full mt-3 px-3 py-2 bg-transparent border border-slate-700 rounded-md text-slate-400 text-[13px] font-semibold cursor-pointer hover:bg-slate-700 hover:text-slate-200 hover:border-slate-600"
                title="Log out"
              >
                <Icon name="logout" size={15} />
                <span>Log out</span>
              </button>
            </>
          )}
        </div>
      </aside>

      <main
        className="flex-1 min-w-0 p-6"
        style={{ marginLeft: sidebarWidth, transition: 'margin-left 0.2s ease' }}
      >
        {children}
      </main>

      {showLogoutConfirm && (
        <ConfirmDialog
          open={showLogoutConfirm}
          title="Sign Out"
          message="Are you sure you want to sign out?"
          confirmLabel="Sign Out"
          busy={loggingOut}
          onConfirm={performLogout}
          onClose={() => {
            if (!loggingOut) setShowLogoutConfirm(false);
          }}
        />
      )}
    </div>
  );
}