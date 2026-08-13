import { useState, useEffect, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthHook';
import { api } from '../services/api';
import Button from '../components/Button';
import ConfirmDialog from '../components/ConfirmDialog';
import type { User, UserRole } from '../types';

export default function UsersPage() {
  const { user } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ email: '', firstName: '', lastName: '', role: 'Encoder' as UserRole, department: '' });
  const [pendingDeactivate, setPendingDeactivate] = useState<string | null>(null);
  const [pendingReset, setPendingReset] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [busyAction, setBusyAction] = useState(false);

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

  const handleDeactivate = (userId: string) => {
    setPendingDeactivate(userId);
  };

  const confirmDeactivate = async () => {
    if (!pendingDeactivate) return;
    setBusyAction(true);
    try {
      await api.deactivateUser(pendingDeactivate);
      setPendingDeactivate(null);
      loadUsers();
    } catch {
      setError('Failed to deactivate');
    } finally {
      setBusyAction(false);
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

  const handleResetPassword = (userId: string) => {
    setPendingReset(userId);
  };

  const confirmResetPassword = async () => {
    if (!pendingReset) return;
    setBusyAction(true);
    try {
      await api.resetPassword(pendingReset);
      setPendingReset(null);
      setNotice('Password reset. User will receive instructions via email.');
    } catch {
      setError('Failed to reset password');
    } finally {
      setBusyAction(false);
    }
  };

  if (user?.role !== 'Admin') {
    return (
      <div className="text-center p-[60px] text-slate-400">
        <h2 className="text-white mb-2">Access Denied</h2>
        <p>Only Admin users can manage users.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-white">User Management</h1>
        <Button variant="primary" onClick={() => setShowCreate(!showCreate)}>
          {showCreate ? 'Cancel' : '+ Create User'}
        </Button>
      </div>

      {error && (
        <div className="bg-red-900 text-red-300 px-3 py-2 rounded-md mb-4 text-[13px]">
          {error}
        </div>
      )}

      {notice && (
        <div className="bg-green-900 text-green-300 px-3 py-2 rounded-md mb-4 text-[13px]">
          {notice}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-slate-900 p-6 rounded-xl mb-6">
          <div className="grid grid-cols-2 gap-3 mb-3">
            <input placeholder="Email" value={form.email} required
              onChange={e => setForm(f => ({ ...f, email: e.target.value }))} className={inputStyle} />
            <select value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value as UserRole }))} className={inputStyle}>
              <option value="Encoder">Encoder</option>
              <option value="Accountant">Accountant</option>
              <option value="Admin">Admin</option>
              <option value="ReadOnly">ReadOnly</option>
            </select>
            <input placeholder="First name" value={form.firstName} required
              onChange={e => setForm(f => ({ ...f, firstName: e.target.value }))} className={inputStyle} />
            <input placeholder="Last name" value={form.lastName} required
              onChange={e => setForm(f => ({ ...f, lastName: e.target.value }))} className={inputStyle} />
            <input placeholder="Department (optional)" value={form.department}
              onChange={e => setForm(f => ({ ...f, department: e.target.value }))} className={inputStyle} />
          </div>
          <Button variant="primary" type="submit">Create User</Button>
        </form>
      )}

      {loading ? (
        <p className="text-slate-400">Loading users...</p>
      ) : (
        <div className="bg-slate-900 rounded-xl overflow-hidden">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>
                {['Name', 'Email', 'Role', 'Status', 'MFA', 'Actions'].map(h => (
                  <th key={h} className={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.userId} className="border-t border-slate-700">
                  <td className={tdStyle}>{u.firstName} {u.lastName}</td>
                  <td className={tdStyle}>{u.email}</td>
                  <td className={tdStyle}>
                    <span className={`px-2.5 py-0.5 rounded-xl text-[11px] ${u.role === 'Admin' ? 'bg-purple-950 text-purple-300' : u.role === 'Accountant' ? 'bg-stone-900 text-orange-300' : 'bg-sky-950 text-blue-300'}`}>
                      {u.role}
                    </span>
                  </td>
                  <td className={tdStyle}>
                    <span className={u.status === 'CONFIRMED' ? 'text-green-400' : 'text-red-400'}>
                      {u.status}
                    </span>
                  </td>
                  <td className={tdStyle}>{u.mfaEnabled ? '✅' : '❌'}</td>
                  <td className={tdStyle}>
                    <div className="flex gap-1.5">
                      {u.status === 'CONFIRMED' ? (
                        <Button variant="danger" size="sm" onClick={() => handleDeactivate(u.userId)}>Deactivate</Button>
                      ) : (
                        <Button variant="success" size="sm" onClick={() => handleReactivate(u.userId)}>Reactivate</Button>
                      )}
                      <Button variant="subtle" size="sm" onClick={() => handleResetPassword(u.userId)}>Reset PW</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}


      {pendingDeactivate && (
        <ConfirmDialog
          open
          title="Deactivate User"
          message="Deactivate this user?"
          confirmLabel="Deactivate"
          danger
          busy={busyAction}
          onConfirm={confirmDeactivate}
          onClose={() => !busyAction && setPendingDeactivate(null)}
        />
      )}

      {pendingReset && (
        <ConfirmDialog
          open
          title="Reset Password"
          message="Reset password for this user?"
          confirmLabel="Reset Password"
          busy={busyAction}
          onConfirm={confirmResetPassword}
          onClose={() => !busyAction && setPendingReset(null)}
        />
      )}
    </div>
  );
}

const inputStyle = 'px-3.5 py-2.5 rounded-md border border-slate-600 bg-slate-950 text-white text-[13px] box-border outline-none w-full';

const thStyle = 'text-left px-4 py-3 font-semibold text-[11px] uppercase tracking-wider text-slate-400 border-b-2 border-slate-700';

const tdStyle = 'px-4 py-3 text-slate-300';


