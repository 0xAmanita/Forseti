import { useState, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthContext';
import TOTPQRCode from '../components/TOTPQRCode';

type Step = 'login' | 'new_password' | 'mfa_setup' | 'mfa_verify';

export default function LoginPage() {
  const { login, handleChallenge, isAuthenticated, error } = useAuth();
  const [step, setStep] = useState<Step>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [session, setSession] = useState('');
  const [secretCode, setSecretCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState('');

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLocalError('');
    try {
      const res = await login(email, password);
      if (res.success) return;
      if (res.challengeName === 'NEW_PASSWORD_REQUIRED' && res.session) {
        setSession(res.session);
        setStep('new_password');
      } else if (res.challengeName === 'SOFTWARE_TOKEN_MFA' && res.session) {
        setSession(res.session);
        setStep('mfa_verify');
      } else if (res.challengeName === 'MFA_SETUP' && res.session) {
        setSession(res.session);
        setSecretCode(res.secretCode || '');
        setStep('mfa_setup');
      } else {
        setLocalError(res.error || 'Login failed');
      }
    } catch {
      setLocalError('Network error');
    } finally {
      setLoading(false);
    }
  };

  const handleNewPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setLocalError('Passwords do not match');
      return;
    }
    setLoading(true);
    setLocalError('');
    try {
      const res = await handleChallenge('NEW_PASSWORD_REQUIRED', {
        email,
        session,
        newPassword,
        confirmPassword,
      });
      if (res.success) return;
      if (res.challengeName === 'MFA_SETUP' && res.session) {
        setSession(res.session);
        setSecretCode(res.secretCode || '');
        setStep('mfa_setup');
      } else if (res.challengeName === 'SOFTWARE_TOKEN_MFA' && res.session) {
        setSession(res.session);
        setStep('mfa_verify');
      } else {
        setLocalError(res.error || 'Failed to set password');
      }
    } catch {
      setLocalError('Network error');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaSetupVerify = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLocalError('');
    try {
      const res = await handleChallenge('MFA_SETUP', { email, session, code: mfaCode });
      if (!res.success) setLocalError(res.error || 'Invalid MFA code');
    } catch {
      setLocalError('Network error');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerify = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLocalError('');
    try {
      const res = await handleChallenge('SOFTWARE_TOKEN_MFA', { email, session, code: mfaCode });
      if (!res.success) setLocalError(res.error || 'Invalid MFA code');
    } catch {
      setLocalError('Network error');
    } finally {
      setLoading(false);
    }
  };

  if (isAuthenticated) return null;

  const displayError = localError || error;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a' }}>
      <div style={{ width: 400, padding: 40, background: '#1e293b', borderRadius: 12, boxShadow: '0 4px 24px rgba(0,0,0,0.4)' }}>
        <h1 style={{ color: '#fff', fontSize: 24, marginBottom: 8 }}>PH Tax App</h1>
        <p style={{ color: '#94a3b8', marginBottom: 24, fontSize: 14 }}>
          {step === 'login' && 'Sign in to continue'}
          {step === 'new_password' && 'Set a new password'}
          {step === 'mfa_setup' && 'Set up authenticator app'}
          {step === 'mfa_verify' && 'Enter authenticator code'}
        </p>

        {displayError && (
          <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '8px 12px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
            {displayError}
          </div>
        )}

        {step === 'login' && (
          <form onSubmit={handleLogin}>
            <input
              type="email" placeholder="Email" value={email} required
              onChange={e => setEmail(e.target.value)}
              style={inputStyle}
            />
            <input
              type="password" placeholder="Password" value={password} required
              onChange={e => setPassword(e.target.value)}
              style={inputStyle}
            />
            <button type="submit" disabled={loading} style={btnStyle}>
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        )}

        {step === 'new_password' && (
          <form onSubmit={handleNewPassword}>
            <input
              type="password" placeholder="New password" value={newPassword} required
              onChange={e => setNewPassword(e.target.value)}
              style={inputStyle}
            />
            <input
              type="password" placeholder="Confirm password" value={confirmPassword} required
              onChange={e => setConfirmPassword(e.target.value)}
              style={inputStyle}
            />
            <button type="submit" disabled={loading} style={btnStyle}>
              {loading ? 'Setting password...' : 'Set Password'}
            </button>
          </form>
        )}

        {step === 'mfa_setup' && (
          <div>
            <div style={{ background: '#1e293b', padding: 16, borderRadius: 6, marginBottom: 16, textAlign: 'center' }}>
              <p style={{ color: '#94a3b8', fontSize: 12, marginBottom: 12 }}>Scan this QR code with your authenticator app:</p>
              <TOTPQRCode secret={secretCode} email={email} />
            </div>
            <form onSubmit={handleMfaSetupVerify}>
              <input
                type="text" placeholder="6-digit code" value={mfaCode} required maxLength={6}
                onChange={e => setMfaCode(e.target.value)}
                style={inputStyle}
              />
              <button type="submit" disabled={loading} style={btnStyle}>
                {loading ? 'Verifying...' : 'Verify & Sign In'}
              </button>
            </form>
          </div>
        )}

        {step === 'mfa_verify' && (
          <form onSubmit={handleMfaVerify}>
            <input
              type="text" placeholder="6-digit code" value={mfaCode} required maxLength={6}
              onChange={e => setMfaCode(e.target.value)}
              style={inputStyle}
            />
            <button type="submit" disabled={loading} style={btnStyle}>
              {loading ? 'Verifying...' : 'Verify & Sign In'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 14px', marginBottom: 12, borderRadius: 6, border: '1px solid #475569',
  background: '#0f172a', color: '#fff', fontSize: 14, boxSizing: 'border-box', outline: 'none',
};

const btnStyle: React.CSSProperties = {
  width: '100%', padding: '10px 14px', borderRadius: 6, border: 'none', background: '#3b82f6',
  color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', marginTop: 4,
};
