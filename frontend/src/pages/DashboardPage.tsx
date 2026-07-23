import { useAuth } from '../contexts/AuthContext';
import { RBAC_MATRIX, type UserRole } from '../types';

const ROLES: UserRole[] = ['Admin', 'Accountant', 'Encoder', 'ReadOnly'];

export default function DashboardPage() {
  const { user, logout } = useAuth();

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 32 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: '#fff' }}>Dashboard</h1>
          <p style={{ color: '#94a3b8', fontSize: 14, marginTop: 4 }}>
            Signed in as <strong style={{ color: '#fff' }}>{user?.email}</strong> ({user?.role})
          </p>
        </div>
        <button onClick={logout} style={logoutBtnStyle}>Sign Out</button>
      </div>

      <div style={{ background: '#1e293b', borderRadius: 12, padding: 24, marginBottom: 24 }}>
        <h2 style={{ color: '#fff', fontSize: 18, marginBottom: 16 }}>Your Permissions</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {user?.permissions?.map(p => (
            <span key={p} style={{ background: '#2d4a7a', color: '#93c5fd', padding: '4px 12px', borderRadius: 16, fontSize: 12 }}>
              {p}
            </span>
          ))}
        </div>
      </div>

      <div style={{ background: '#1e293b', borderRadius: 12, overflow: 'hidden' }}>
        <h2 style={{ color: '#fff', fontSize: 18, padding: '20px 24px 0', marginBottom: 12 }}>RBAC Matrix</h2>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={thStyle}>Endpoint</th>
                {ROLES.map(r => (
                  <th key={r} style={{ ...thStyle, color: r === user?.role ? '#fbbf24' : '#94a3b8' }}>{r}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(RBAC_MATRIX).map(([endpoint, roles]) => (
                <tr key={endpoint} style={{ borderTop: '1px solid #334155' }}>
                  <td style={tdStyle}>
                    <code style={{ color: '#a5b4fc', fontSize: 12 }}>{endpoint}</code>
                  </td>
                  {ROLES.map(r => (
                    <td key={r} style={{
                      ...tdStyle, textAlign: 'center', fontSize: 16,
                      background: roles[r] === '✅' && r === user?.role ? '#1a3a3a' : 'transparent',
                    }}>
                      <span style={{
                        fontWeight: 700,
                        color: roles[r] === '✅'
                          ? (r === user?.role ? '#4ade80' : '#22c55e')
                          : '#ef4444',
                      }}>
                        {roles[r] === '✅' ? 'ALLOWED' : 'DENIED'}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const thStyle: React.CSSProperties = {
  textAlign: 'left', padding: '12px 16px', fontWeight: 600, fontSize: 12, textTransform: 'uppercase',
  letterSpacing: '0.05em', color: '#94a3b8', borderBottom: '2px solid #334155',
};

const tdStyle: React.CSSProperties = {
  padding: '12px 16px', color: '#cbd5e1',
};

const logoutBtnStyle: React.CSSProperties = {
  padding: '8px 20px', borderRadius: 6, border: '1px solid #475569', background: 'transparent',
  color: '#f87171', fontSize: 13, cursor: 'pointer',
};
