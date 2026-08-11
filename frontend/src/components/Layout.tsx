import { NavLink } from 'react-router-dom';
import { useAuth } from '../contexts/AuthHook';

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();

  return (
    <div style={{ minHeight: '100vh', background: '#0f172a' }}>
      <nav style={{
        background: '#1e293b', borderBottom: '1px solid #334155', padding: '0 24px',
        display: 'flex', alignItems: 'center', height: 56, gap: 24,
      }}>
        <span style={{ color: '#fff', fontWeight: 700, fontSize: 16 }}>PH Tax App</span>
        <NavLink to="/" end style={getLinkStyle}>Dashboard</NavLink>
        <NavLink to="/customers" style={getLinkStyle}>Customers</NavLink>
        <NavLink to="/invoices" style={getLinkStyle}>Invoices</NavLink>
        <NavLink to="/reports/sales" style={getLinkStyle}>Sales Report</NavLink>
        <NavLink to="/reports/purchases" style={getLinkStyle}>Purchase Report</NavLink>
        <NavLink to="/reports/ar-aging" style={getLinkStyle}>AR Aging</NavLink>
        <NavLink to="/reports/ap-aging" style={getLinkStyle}>AP Aging</NavLink>
        <NavLink to="/tax/slsp" style={getLinkStyle}>SLSP</NavLink>
        <NavLink to="/purchase-invoices" style={getLinkStyle}>Purchase Invoices</NavLink>
        <NavLink to="/withholding-tax/2307" style={getLinkStyle}>BIR 2307</NavLink>
        <NavLink to="/invoice-series" style={getLinkStyle}>Invoice Series</NavLink>
        <NavLink to="/seller-profile" style={getLinkStyle}>Seller Profile</NavLink>
        {user?.role === 'Admin' && <NavLink to="/users" style={getLinkStyle}>Users</NavLink>}
        {(user?.role === 'Admin' || user?.role === 'Accountant') && (
          <NavLink to="/tax-rates" style={getLinkStyle}>Tax Rates</NavLink>
        )}
        {(user?.role === 'Admin' || user?.role === 'Accountant') && (
          <NavLink to="/audit-logs" style={getLinkStyle}>Audit Logs</NavLink>
        )}
        <div style={{ marginLeft: 'auto', color: '#94a3b8', fontSize: 13 }}>
          {user?.email} ({user?.role})
        </div>
      </nav>
      <main style={{ padding: 24, maxWidth: 1200, margin: '0 auto' }}>
        {children}
      </main>
    </div>
  );
}

const getLinkStyle = ({ isActive }: { isActive: boolean }): React.CSSProperties => ({
  color: isActive ? '#38bdf8' : '#94a3b8',
  fontWeight: isActive ? 600 : 400,
  textDecoration: 'none',
  fontSize: 14,
  padding: '4px 0',
  borderBottom: isActive ? '2px solid #38bdf8' : 'none',
});
