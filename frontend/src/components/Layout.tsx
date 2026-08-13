import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import type { CSSProperties } from 'react';
import { useAuth } from '../contexts/AuthHook';
import { useRBAC } from '../hooks/useRBAC';
import { Icon, type IconName } from './icons';

const SIDEBAR_WIDTH = 240;
const SIDEBAR_COLLAPSED_WIDTH = 56;

const sectionLabelStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  color: '#64748b',
  textTransform: 'uppercase',
  letterSpacing: '0.6px',
  padding: '16px 16px 6px',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
};

const getLinkStyle = ({ isActive, collapsed }: { isActive: boolean; collapsed: boolean }): CSSProperties => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: collapsed ? 'center' : 'flex-start',
  gap: 10,
  color: isActive ? '#f8fafc' : '#94a3b8',
  fontWeight: isActive ? 600 : 400,
  textDecoration: 'none',
  fontSize: 13.5,
  padding: collapsed ? '10px 0' : '8px 14px',
  margin: '1px 8px',
  borderRadius: 6,
  background: isActive ? '#0f172a' : 'transparent',
  boxShadow: isActive ? 'inset 3px 0 0 0 #38bdf8' : 'none',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

const logoutBtnStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  width: '100%',
  marginTop: 12,
  padding: '8px 12px',
  background: 'transparent',
  border: '1px solid #334155',
  borderRadius: 6,
  color: '#94a3b8',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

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
  { section: 'master', to: '/seller-profile', label: 'Seller Profile', icon: 'building' },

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

  const sidebarWidth = collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH;

  const isVisible = (item: NavItem) => {
    if (item.adminOnly && !isAdmin) return false;
    if (item.accountantOnly && !(isAdmin || isAccountant)) return false;
    if (item.returnsOnly && !canReadReturns) return false;
    if (item.lockPeriodsOnly && !canLockPeriods) return false;
    if (item.taxRatesOnly && !canManageTaxRates) return false;
    return true;
  };

  const handleLogout = async () => {
    if (!window.confirm('Are you sure you want to sign out?')) return;
    await logout();
    navigate('/login');
  };

  const accountInitial = (user?.firstName?.charAt(0) || user?.email?.charAt(0) || 'U').toUpperCase();

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#0f172a' }}>
      <aside
        style={{
          width: sidebarWidth,
          background: '#1e293b',
          borderRight: '1px solid #334155',
          display: 'flex',
          flexDirection: 'column',
          transition: 'width 0.2s ease',
          position: 'fixed',
          top: 0,
          bottom: 0,
          left: 0,
          zIndex: 100,
        }}
      >
        <div
          style={{
            padding: '16px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'space-between',
            gap: 8,
            borderBottom: '1px solid #334155',
          }}
        >
          {!collapsed && (
            <span style={{ fontWeight: 700, color: '#f8fafc', fontSize: 15, whiteSpace: 'nowrap' }}>
              PH Tax Invoicing
            </span>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: 4,
            }}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={16} />
          </button>
        </div>

        <nav style={{ flex: 1, padding: '8px 0', overflowY: 'auto', overflowX: 'hidden' }}>
          {sections.map((sec) => {
            const secItems = navItems.filter((item) => item.section === sec.key && isVisible(item));
            if (secItems.length === 0) return null;
            return (
              <div key={sec.key}>
                {!collapsed && <div style={sectionLabelStyle}>{sec.label}</div>}
                {secItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className="nav-link"
                    title={collapsed ? item.label : undefined}
                    style={({ isActive }) => getLinkStyle({ isActive, collapsed })}
                  >
                    <span style={{ display: 'inline-flex', flexShrink: 0, width: 18, justifyContent: 'center' }}>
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
        <div style={{ borderTop: '1px solid #334155', padding: '12px 12px' }}>
          {collapsed ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  background: '#334155',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#94a3b8',
                  fontWeight: 700,
                  fontSize: 13,
                }}
                title={user?.email}
              >
                {accountInitial}
              </div>
              <button onClick={handleLogout} title="Log out" className="logout-btn" style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 4 }}>
                <Icon name="logout" size={16} />
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    background: '#334155',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#94a3b8',
                    fontWeight: 700,
                    fontSize: 13,
                    flexShrink: 0,
                  }}
                >
                  {accountInitial}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ color: '#e2e8f0', fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {user?.firstName ? `${user.firstName}${user.lastName ? ` ${user.lastName}` : ''}` : user?.email}
                  </div>
                  <div style={{ color: '#64748b', fontSize: 11, marginTop: 2 }}>{user?.role}</div>
                </div>
              </div>
              <button onClick={handleLogout} className="logout-btn" style={logoutBtnStyle} title="Log out">
                <Icon name="logout" size={15} />
                <span>Log out</span>
              </button>
            </>
          )}
        </div>
      </aside>

      <main
        style={{
          flex: '1 1 0%',
          marginLeft: sidebarWidth,
          padding: 24,
          minWidth: 0,
          transition: 'margin-left 0.2s ease',
        }}
      >
        {children}
      </main>
    </div>
  );
}
