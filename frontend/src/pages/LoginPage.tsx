import { useState, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthHook';
import Button from '../components/Button';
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
    <div className="min-h-screen flex items-center justify-center bg-slate-950">
      <div className="w-[400px] p-10 bg-slate-900 rounded-xl shadow-[0_4px_24px_rgba(0,0,0,0.4)]">
        <h1 className="text-white text-2xl mb-2">PH Tax App</h1>
        <p className="text-slate-400 mb-6 text-sm">
          {step === 'login' && 'Sign in to continue'}
          {step === 'new_password' && 'Set a new password'}
          {step === 'mfa_setup' && 'Set up authenticator app'}
          {step === 'mfa_verify' && 'Enter authenticator code'}
        </p>

        {displayError && (
          <div className="bg-red-900 text-red-300 px-3 py-2 rounded-md mb-4 text-[13px]">
            {displayError}
          </div>
        )}

        {step === 'login' && (
          <form onSubmit={handleLogin}>
            <input
              type="email" placeholder="Email" value={email} required
              onChange={e => setEmail(e.target.value)}
              className={inputStyle}
            />
            <input
              type="password" placeholder="Password" value={password} required
              onChange={e => setPassword(e.target.value)}
              className={inputStyle}
            />
            <Button variant="primary" type="submit" disabled={loading} className="w-full mt-1">
              {loading ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
        )}

        {step === 'new_password' && (
          <form onSubmit={handleNewPassword}>
            <input
              type="password" placeholder="New password" value={newPassword} required
              onChange={e => setNewPassword(e.target.value)}
              className={inputStyle}
            />
            <input
              type="password" placeholder="Confirm password" value={confirmPassword} required
              onChange={e => setConfirmPassword(e.target.value)}
              className={inputStyle}
            />
            <Button variant="primary" type="submit" disabled={loading} className="w-full mt-1">
              {loading ? 'Setting password...' : 'Set Password'}
            </Button>
          </form>
        )}

        {step === 'mfa_setup' && (
          <div>
            <div className="bg-slate-900 p-4 rounded-md mb-4 text-center">
              <p className="text-slate-400 text-xs mb-3">Scan this QR code with your authenticator app:</p>
              <TOTPQRCode secret={secretCode} email={email} />
            </div>
            <form onSubmit={handleMfaSetupVerify}>
              <input
                type="text" placeholder="6-digit code" value={mfaCode} required maxLength={6}
                onChange={e => setMfaCode(e.target.value)}
                className={inputStyle}
              />
              <Button variant="primary" type="submit" disabled={loading} className="w-full mt-1">
                {loading ? 'Verifying...' : 'Verify & Sign In'}
              </Button>
            </form>
          </div>
        )}

        {step === 'mfa_verify' && (
          <form onSubmit={handleMfaVerify}>
            <input
              type="text" placeholder="6-digit code" value={mfaCode} required maxLength={6}
              onChange={e => setMfaCode(e.target.value)}
              className={inputStyle}
            />
            <Button variant="primary" type="submit" disabled={loading} className="w-full mt-1">
              {loading ? 'Verifying...' : 'Verify & Sign In'}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

const inputStyle = 'w-full px-3.5 py-2.5 mb-3 rounded-md border border-slate-600 bg-slate-950 text-white text-sm box-border outline-none';
