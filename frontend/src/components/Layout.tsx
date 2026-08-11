import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import type { CSSProperties } from 'react';
import { useAuth } from '../contexts/AuthHook';

const SIDEBAR_WIDTH = 240;
const SIDEBAR_COLLAPSED_WIDTH = 48;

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

const getLinkStyle = ({ isActive }: { isActive: boolean }): CSSProperties => ({
  display: 'block',
  color: isActive ? '#38bdf8' : '#94a3b8',
  fontWeight: isActive ? 600 : 400,
  textDecoration: 'none',
  fontSize: 14,
  padding: '8px 16px',
  background: isActive ? '#0f172a' : 'transparent',
  borderLeft: isActive ? '3px solid #38bdf8' : '3px solid transparent',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [collapsed, setCollapsed] = useState(false);

  const sidebarWidth = collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH;

  return (
    <div style={{ minHeight: '100vh', background: '#0f172a' }}>
      <aside
        style={{
          width: sidebarWidth,
          background: '#1e293b',
          borderRight: '1px solid #334155',
          position: 'fixed',
          top: 0,
          bottom: 0,
          left: 0,
          display: 'flex',
          flexDirection: 'column',
          zIndex: 50,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          transition: 'width 0.2s ease',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'space-between',
            gap: 8,
            padding: collapsed ? '0 7px' : '0 12px',
            height: 56,
            borderBottom: '1px solid #334155',
            flexShrink: 0,
          }}
        >
          {!collapsed && (
            <div style={{ overflow: 'hidden' }}>
              <div style={{ color: '#fff', fontWeight: 700, fontSize: 16 }}>
                PH Tax App
              </div>
              <div style={{ color: '#64748b', fontSize: 11, marginTop: 2 }}>
                Invoicing &amp; Tax Management
              </div>
            </div>
          )}
          <button
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            style={{
              background: 'transparent',
              color: '#94a3b8',
              border: '1px solid #334155',
              borderRadius: 6,
              width: 34,
              height: 34,
              flexShrink: 0,
              cursor: 'pointer',
              fontSize: 15,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {collapsed ? '»' : '«'}
          </button>
        </div>

        <nav style={{ flex: 1, overflowY: 'auto', paddingBottom: 12 }}>
          {!collapsed && (
            <>
              <div style={sectionLabelStyle}>Overview</div>
              <NavLink to="/" end style={getLinkStyle}>
                Dashboard
              </NavLink>

              <div style={sectionLabelStyle}>Sales</div>
              <NavLink to="/invoices" style={getLinkStyle}>
                Sales Invoices
              </NavLink>
              <NavLink to="/reports/sales" style={getLinkStyle}>
                Sales Report
              </NavLink>
              <NavLink to="/reports/ar-aging" style={getLinkStyle}>
                AR Aging Report
              </NavLink>

              <div style={sectionLabelStyle}>Purchases</div>
              <NavLink to="/purchase-invoices" style={getLinkStyle}>
                Purchase Invoices
              </NavLink>
              <NavLink to="/reports/purchases" style={getLinkStyle}>
                Purchase Report
              </NavLink>
              <NavLink to="/reports/ap-aging" style={getLinkStyle}>
                AP Aging Report
              </NavLink>

              <div style={sectionLabelStyle}>Tax &amp; Compliance</div>
              {(user?.role === 'Admin' || user?.role === 'Accountant') && (
                <NavLink to="/periods" style={getLinkStyle}>
                  Period Lock
                </NavLink>
              )}
              <NavLink to="/withholding-tax/2307" style={getLinkStyle}>
                BIR Form 2307
              </NavLink>
              <NavLink to="/invoice-series" style={getLinkStyle}>
                Invoice Series
              </NavLink>
              {(user?.role === 'Admin' || user?.role === 'Accountant') && (
                <NavLink to="/tax-rates" style={getLinkStyle}>
                  Tax Rates
                </NavLink>
              )}

              <div style={sectionLabelStyle}>Master Data</div>
              <NavLink to="/customers" style={getLinkStyle}>
                Customers
              </NavLink>
              <NavLink to="/seller-profile" style={getLinkStyle}>
                Seller Profile
              </NavLink>

              <div style={sectionLabelStyle}>Administration</div>
              {user?.role === 'Admin' && (
                <NavLink to="/users" style={getLinkStyle}>
                  Users
                </NavLink>
              )}
              {(user?.role === 'Admin' || user?.role === 'Accountant') && (
                <NavLink to="/audit-logs" style={getLinkStyle}>
                  Audit Logs
                </NavLink>
              )}
            </>
          )}
        </nav>

        {!collapsed && (
          <div style={{ padding: 14, borderTop: '1px solid #334155' }}>
            <div
              style={{
                color: '#e2e8f0',
                fontSize: 13,
                fontWeight: 600,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {user?.email}
            </div>
            <div style={{ color: '#64748b', fontSize: 11, marginTop: 2 }}>
              {user?.role}
            </div>
          </div>
        )}
      </aside>

      <main
        style={{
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
