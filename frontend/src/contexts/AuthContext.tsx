import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import type { User, LoginResponse, ChallengeResponse } from '../types';
import { api } from '../services/api';

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
}

interface AuthContextType extends AuthState {
  login: (email: string, password: string) => Promise<LoginResponse>;
  handleChallenge: (type: string, data: Record<string, string>) => Promise<ChallengeResponse>;
  refreshToken: () => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    isAuthenticated: false,
    isLoading: true,
    error: null,
  });

  useEffect(() => {
    const token = localStorage.getItem('authToken');
    const userData = localStorage.getItem('user');
    if (token && userData) {
      try {
        setState({
          user: JSON.parse(userData),
          isAuthenticated: true,
          isLoading: false,
          error: null,
        });
      } catch {
        setState(s => ({ ...s, isLoading: false }));
      }
    } else {
      setState(s => ({ ...s, isLoading: false }));
    }
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<LoginResponse> => {
    setState(s => ({ ...s, error: null }));
    const res = await api.login(email, password);
    if (res.success && res.data) {
      localStorage.setItem('authToken', res.data.idToken);
      localStorage.setItem('refreshToken', res.data.refreshToken);
      localStorage.setItem('user', JSON.stringify(res.data.user));
      setState({ user: res.data.user, isAuthenticated: true, isLoading: false, error: null });
    }
    return res;
  }, []);

  const handleChallenge = useCallback(async (type: string, data: Record<string, string>): Promise<ChallengeResponse> => {
    let res: any;
    switch (type) {
      case 'NEW_PASSWORD_REQUIRED':
        res = await api.newPassword(data.email!, data.session!, data.newPassword!, data.confirmPassword!);
        break;
      case 'MFA_SETUP':
        res = await api.mfaSetupVerify(data.email!, data.session!, data.code!);
        break;
      case 'SOFTWARE_TOKEN_MFA':
        res = await api.mfaVerify(data.email!, data.session!, data.code!);
        break;
      default:
        return { success: false, error: `Unknown challenge: ${type}` };
    }
    if (res.success && res.data) {
      localStorage.setItem('authToken', res.data.idToken);
      localStorage.setItem('refreshToken', res.data.refreshToken);
      localStorage.setItem('user', JSON.stringify(res.data.user));
      setState({ user: res.data.user, isAuthenticated: true, isLoading: false, error: null });
    }
    return res;
  }, []);

  const refreshToken = useCallback(async () => {
    const rt = localStorage.getItem('refreshToken');
    if (!rt) throw new Error('No refresh token');
    const res = await api.refresh(rt);
    if (res.success && res.data) {
      localStorage.setItem('authToken', res.data.idToken);
    } else {
      throw new Error('Refresh failed');
    }
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    localStorage.removeItem('authToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('user');
    setState({ user: null, isAuthenticated: false, isLoading: false, error: null });
  }, []);

  const clearError = useCallback(() => {
    setState(s => ({ ...s, error: null }));
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, login, handleChallenge, refreshToken, logout, clearError }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
