import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthHook';
import { api } from '../services/api';
import Button from '../components/Button';
import TOTPQRCode from '../components/TOTPQRCode';
import PasswordInput from '../components/PasswordInput';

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
    <div className="min-h-screen flex items-center justify-center bg-slate-950">
      <div className="w-[400px] p-10 bg-slate-900 rounded-xl shadow-[0_4px_24px_rgba(0,0,0,0.4)]">
        <h1 className="text-white text-2xl mb-2">Accept Invitation</h1>
        <p className="text-slate-400 mb-6 text-sm">
          {step === 'invite' && 'Set your password to activate your account'}
          {step === 'mfa_setup' && 'Set up authenticator app'}
          {step === 'mfa_verify' && 'Enter authenticator code'}
        </p>

        {error && (
          <div className="bg-red-900 text-red-300 px-3 py-2 rounded-md mb-4 text-[13px]">
            {error}
          </div>
        )}

        {step === 'invite' && (
          <form onSubmit={handleAccept}>
            <input type="email" placeholder="Email" value={email} required
              onChange={e => setEmail(e.target.value)} className={inputStyle} />
            <PasswordInput placeholder="New password" value={newPassword} required
              onChange={setNewPassword} autoComplete="new-password" />
            <PasswordInput placeholder="Confirm password" value={confirmPassword} required
              onChange={setConfirmPassword} autoComplete="new-password" />
            <Button variant="primary" type="submit" disabled={loading} className="w-full mt-1">
              {loading ? 'Activating...' : 'Activate Account'}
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
              <input type="text" placeholder="6-digit code" value={mfaCode} required maxLength={6}
                onChange={e => setMfaCode(e.target.value)} className={inputStyle} />
              <Button variant="primary" type="submit" disabled={loading} className="w-full mt-1">
                {loading ? 'Verifying...' : 'Verify & Sign In'}
              </Button>
            </form>
          </div>
        )}

        {step === 'mfa_verify' && (
          <form onSubmit={handleMfaVerify}>
            <input type="text" placeholder="6-digit code" value={mfaCode} required maxLength={6}
              onChange={e => setMfaCode(e.target.value)} className={inputStyle} />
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
