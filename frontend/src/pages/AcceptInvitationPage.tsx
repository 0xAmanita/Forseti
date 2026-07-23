import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../services/api';
import TOTPQRCode from '../components/TOTPQRCode';

type Step = 'invite' | 'mfa_setup' | 'mfa_verify';

export default function AcceptInvitationPage() {
  const { handleChallenge } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('invite');
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [session, setSession] = useState('');
  const [secretCode, setSecretCode] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleAccept = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await api.acceptInvitation(email, newPassword, confirmPassword);
      if (res.success) {
        navigate('/');
        return;
      }
      if (res.challengeName === 'MFA_SETUP' && res.session) {
        setSession(res.session);
        setSecretCode(res.secretCode || '');
        setStep('mfa_setup');
      } else if (res.challengeName === 'SOFTWARE_TOKEN_MFA' && res.session) {
        setSession(res.session);
        setStep('mfa_verify');
      } else {
        setError(res.error || 'Failed to accept invitation');
      }
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaSetupVerify = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await handleChallenge('MFA_SETUP', { email, session, code: mfaCode });
      if (res.success) navigate('/');
      else setError(res.error || 'Invalid MFA code');
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerify = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await handleChallenge('SOFTWARE_TOKEN_MFA', { email, session, code: mfaCode });
      if (res.success) navigate('/');
      else setError(res.error || 'Invalid MFA code');
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a' }}>
      <div style={{ width: 400, padding: 40, background: '#1e293b', borderRadius: 12, boxShadow: '0 4px 24px rgba(0,0,0,0.4)' }}>
        <h1 style={{ color: '#fff', fontSize: 24, marginBottom: 8 }}>Accept Invitation</h1>
        <p style={{ color: '#94a3b8', marginBottom: 24, fontSize: 14 }}>
          {step === 'invite' && 'Set your password to activate your account'}
          {step === 'mfa_setup' && 'Set up authenticator app'}
          {step === 'mfa_verify' && 'Enter authenticator code'}
        </p>

        {error && (
          <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '8px 12px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
            {error}
          </div>
        )}

        {step === 'invite' && (
          <form onSubmit={handleAccept}>
            <input type="email" placeholder="Email" value={email} required
              onChange={e => setEmail(e.target.value)} style={inputStyle} />
            <input type="password" placeholder="New password" value={newPassword} required
              onChange={e => setNewPassword(e.target.value)} style={inputStyle} />
            <input type="password" placeholder="Confirm password" value={confirmPassword} required
              onChange={e => setConfirmPassword(e.target.value)} style={inputStyle} />
            <button type="submit" disabled={loading} style={btnStyle}>
              {loading ? 'Activating...' : 'Activate Account'}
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
              <input type="text" placeholder="6-digit code" value={mfaCode} required maxLength={6}
                onChange={e => setMfaCode(e.target.value)} style={inputStyle} />
              <button type="submit" disabled={loading} style={btnStyle}>
                {loading ? 'Verifying...' : 'Verify & Sign In'}
              </button>
            </form>
          </div>
        )}

        {step === 'mfa_verify' && (
          <form onSubmit={handleMfaVerify}>
            <input type="text" placeholder="6-digit code" value={mfaCode} required maxLength={6}
              onChange={e => setMfaCode(e.target.value)} style={inputStyle} />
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
