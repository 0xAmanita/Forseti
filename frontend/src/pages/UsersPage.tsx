import { useState, useEffect, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../services/api';
import type { User, UserRole } from '../types';

export default function UsersPage() {
  const { user } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ email: '', firstName: '', lastName: '', role: 'Encoder' as UserRole, department: '' });

  const loadUsers = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.listUsers();
      if (res.success) {
        setUsers(res.data.users || []);
      } else {
        setError(res.error || 'Failed to load users');
      }
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadUsers(); }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.createUser(form);
      if (res.success) {
        setShowCreate(false);
        setForm({ email: '', firstName: '', lastName: '', role: 'Encoder', department: '' });
        loadUsers();
      } else {
        setError(res.error || 'Failed to create user');
      }
    } catch {
      setError('Network error');
    }
  };

  const handleDeactivate = async (userId: string) => {
    if (!confirm('Deactivate this user?')) return;
    try {
      await api.deactivateUser(userId);
      loadUsers();
    } catch {
      setError('Failed to deactivate');
    }
  };

  const handleReactivate = async (userId: string) => {
    try {
      await api.reactivateUser(userId);
      loadUsers();
    } catch {
      setError('Failed to reactivate');
    }
  };

  const handleResetPassword = async (userId: string) => {
    if (!confirm('Reset password for this user?')) return;
    try {
      await api.resetPassword(userId);
      alert('Password reset. User will receive instructions via email.');
    } catch {
      setError('Failed to reset password');
    }
  };

  if (user?.role !== 'Admin') {
    return (
      <div style={{ textAlign: 'center', padding: 60, color: '#94a3b8' }}>
        <h2 style={{ color: '#fff', marginBottom: 8 }}>Access Denied</h2>
        <p>Only Admin users can manage users.</p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: '#fff' }}>User Management</h1>
        <button onClick={() => setShowCreate(!showCreate)} style={primaryBtnStyle}>
          {showCreate ? 'Cancel' : '+ Create User'}
        </button>
      </div>

      {error && (
        <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '8px 12px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
          {error}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} style={{ background: '#1e293b', padding: 24, borderRadius: 12, marginBottom: 24 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
            <input placeholder="Email" value={form.email} required
              onChange={e => setForm(f => ({ ...f, email: e.target.value }))} style={inputStyle} />
            <select value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value as UserRole }))} style={inputStyle}>
              <option value="Encoder">Encoder</option>
              <option value="Accountant">Accountant</option>
              <option value="Admin">Admin</option>
              <option value="ReadOnly">ReadOnly</option>
            </select>
            <input placeholder="First name" value={form.firstName} required
              onChange={e => setForm(f => ({ ...f, firstName: e.target.value }))} style={inputStyle} />
            <input placeholder="Last name" value={form.lastName} required
              onChange={e => setForm(f => ({ ...f, lastName: e.target.value }))} style={inputStyle} />
            <input placeholder="Department (optional)" value={form.department}
              onChange={e => setForm(f => ({ ...f, department: e.target.value }))} style={inputStyle} />
          </div>
          <button type="submit" style={primaryBtnStyle}>Create User</button>
        </form>
      )}

      {loading ? (
        <p style={{ color: '#94a3b8' }}>Loading users...</p>
      ) : (
        <div style={{ background: '#1e293b', borderRadius: 12, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                {['Name', 'Email', 'Role', 'Status', 'MFA', 'Actions'].map(h => (
                  <th key={h} style={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.userId} style={{ borderTop: '1px solid #334155' }}>
                  <td style={tdStyle}>{u.firstName} {u.lastName}</td>
                  <td style={tdStyle}>{u.email}</td>
                  <td style={tdStyle}>
                    <span style={{
                      background: u.role === 'Admin' ? '#3b0764' : u.role === 'Accountant' ? '#1c1917' : '#1e3a5f',
                      color: u.role === 'Admin' ? '#d8b4fe' : u.role === 'Accountant' ? '#fdba74' : '#93c5fd',
                      padding: '2px 10px', borderRadius: 12, fontSize: 11,
                    }}>
                      {u.role}
                    </span>
                  </td>
                  <td style={tdStyle}>
                    <span style={{ color: u.status === 'CONFIRMED' ? '#4ade80' : '#f87171' }}>
                      {u.status}
                    </span>
                  </td>
                  <td style={tdStyle}>{u.mfaEnabled ? '✅' : '❌'}</td>
                  <td style={tdStyle}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {u.status === 'CONFIRMED' ? (
                        <button onClick={() => handleDeactivate(u.userId)} style={smallDangerBtn}>Deactivate</button>
                      ) : (
                        <button onClick={() => handleReactivate(u.userId)} style={smallSuccessBtn}>Reactivate</button>
                      )}
                      <button onClick={() => handleResetPassword(u.userId)} style={smallNeutralBtn}>Reset PW</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}


    </div>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '10px 14px', borderRadius: 6, border: '1px solid #475569', background: '#0f172a',
  color: '#fff', fontSize: 13, boxSizing: 'border-box', outline: 'none', width: '100%',
};

const thStyle: React.CSSProperties = {
  textAlign: 'left', padding: '12px 16px', fontWeight: 600, fontSize: 11, textTransform: 'uppercase',
  letterSpacing: '0.05em', color: '#94a3b8', borderBottom: '2px solid #334155',
};

const tdStyle: React.CSSProperties = {
  padding: '12px 16px', color: '#cbd5e1',
};

const primaryBtnStyle: React.CSSProperties = {
  padding: '8px 20px', borderRadius: 6, border: 'none', background: '#3b82f6',
  color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer',
};

const smallDangerBtn: React.CSSProperties = {
  padding: '4px 12px', borderRadius: 4, border: 'none', background: '#dc2626', color: '#fff', fontSize: 11, cursor: 'pointer',
};

const smallSuccessBtn: React.CSSProperties = {
  padding: '4px 12px', borderRadius: 4, border: 'none', background: '#16a34a', color: '#fff', fontSize: 11, cursor: 'pointer',
};

const smallNeutralBtn: React.CSSProperties = {
  padding: '4px 12px', borderRadius: 4, border: '1px solid #475569', background: 'transparent', color: '#94a3b8', fontSize: 11, cursor: 'pointer',
};


