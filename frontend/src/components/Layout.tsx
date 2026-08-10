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
        <NavLink to="/" end style={linkStyle}>Dashboard</NavLink>
        <NavLink to="/customers" style={linkStyle}>Customers</NavLink>
        <NavLink to="/suppliers" style={linkStyle}>Suppliers</NavLink>
        <NavLink to="/invoices" style={linkStyle}>Invoices</NavLink>
        <NavLink to="/reports/sales" style={linkStyle}>Sales Report</NavLink>
        <NavLink to="/reports/purchases" style={linkStyle}>Purchase Report</NavLink>
        <NavLink to="/purchase-invoices" style={linkStyle}>Purchase Invoices</NavLink>
        <NavLink to="/withholding-tax/2307" style={linkStyle}>BIR 2307</NavLink>
        <NavLink to="/invoice-series" style={linkStyle}>Invoice Series</NavLink>
        <NavLink to="/seller-profile" style={linkStyle}>Seller Profile</NavLink>
        {user?.role === 'Admin' && <NavLink to="/users" style={linkStyle}>Users</NavLink>}
        {(user?.role === 'Admin' || user?.role === 'Accountant') && (
          <NavLink to="/tax-rates" style={linkStyle}>Tax Rates</NavLink>
        )}
        {(user?.role === 'Admin' || user?.role === 'Accountant') && (
          <NavLink to="/audit-logs" style={linkStyle}>Audit Logs</NavLink>
        )}
        <div style={{ marginLeft: 'auto', color: '#94a3b8', fontSize: 13 }}>
          {user?.email} ({user?.role})
        </div>
      </nav>
      <main style={{ padding: 24, maxWidth: 960, margin: '0 auto' }}>
        {children}
      </main>
    </div>
  );
}

const linkStyle: React.CSSProperties = {
  color: '#94a3b8', textDecoration: 'none', fontSize: 14, padding: '4px 0',
};
