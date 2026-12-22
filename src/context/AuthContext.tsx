import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { User, UserRole, OnboardingData } from '../types/auth';
import {
  apiFetch,
  getStoredToken,
  isValidTokenFormat,
  resetUnauthorizedGuard,
  TOKEN_STORAGE_KEY,
} from '../services/api';

const USER_STORAGE_KEY = 'padhai_auth_user';

/** User object returned by the API, normalised for the UI (name never empty). */
function normalizeUser(raw: any): User {
  const email = String(raw?.email ?? '').trim();
  const emailPrefix = email.includes('@') ? email.split('@')[0] : email;
  return {
    ...raw,
    name: String(raw?.name ?? '').trim() || emailPrefix,
    language: raw?.language === 'hi' ? 'hi' : 'en',
    onboarding_completed: Boolean(raw?.onboarding_completed),
  } as User;
}

function readCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.id && parsed.email ? normalizeUser(parsed) : null;
  } catch {
    return null;
  }
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  sessionExpired: boolean;
  showOnboarding: boolean;
  /** Resolves to null on success, or an error code for the sign-in form. */
  login: (email: string, password: string) => Promise<string | null>;
  register: (name: string, email: string, password: string, role: UserRole) => Promise<string | null>;
  logout: (reason?: 'manual' | 'expired') => void;
  clearSessionExpired: () => void;
  completeOnboarding: (data: OnboardingData) => Promise<void>;
  hasRole: (roles: UserRole[]) => boolean;
  setShowOnboarding: (show: boolean) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);

  const clearSession = useCallback(() => {
    setUser(null);
    setToken(null);
    try {
      localStorage.removeItem(USER_STORAGE_KEY);
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const applySession = useCallback((nextToken: string, rawUser: unknown) => {
    if (!isValidTokenFormat(nextToken)) {
      clearSession();
      return;
    }
    const cleanToken = nextToken.trim();
    const nextUser = normalizeUser(rawUser);
    try {
      localStorage.setItem(TOKEN_STORAGE_KEY, cleanToken);
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(nextUser));
    } catch {
      // ignore storage errors
    }
    resetUnauthorizedGuard();
    setSessionExpired(false);
    setToken(cleanToken);
    setUser(nextUser);
  }, [clearSession]);

  // Verify stored token on startup BEFORE protected views send requests.
  useEffect(() => {
    const storedToken = getStoredToken();
    if (!storedToken) {
      clearSession();
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/api/auth/me', {}, { skipAuthError: true });
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          if (!cancelled) {
            clearSession();
            setSessionExpired(true);
          }
          return;
        }
        if (!res.ok) {
          // Transient server error: keep cached user if available instead of wiping session
          const cached = readCachedUser();
          if (!cancelled) {
            if (cached) {
              setToken(storedToken);
              setUser(cached);
            } else {
              clearSession();
            }
          }
          return;
        }
        const data = await res.json();
        if (!cancelled && data?.user) {
          applySession(storedToken, data.user);
        } else if (!cancelled) {
          clearSession();
        }
      } catch {
        // Network offline: preserve cached session cleanly until connectivity returns
        const cached = readCachedUser();
        if (!cancelled) {
          if (cached) {
            setToken(storedToken);
            setUser(cached);
          } else {
            clearSession();
          }
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applySession, clearSession]);

  useEffect(() => {
    if (user && !user.onboarding_completed && user.role === 'student') {
      setShowOnboarding(true);
    }
  }, [user]);

  const login = async (email: string, password: string): Promise<string | null> => {
    setIsLoading(true);
    try {
      const res = await apiFetch(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email: email.trim(), password }),
        },
        { skipAuthError: true, isPublic: true }
      );

      if (res.ok) {
        const data = await res.json();
        if (!isValidTokenFormat(data?.token) || !data?.user) {
          return 'server';
        }
        applySession(data.token, data.user);
        return null;
      }
      if (res.status >= 500) return 'server';
      return 'invalid_credentials';
    } catch {
      return 'network';
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (
    name: string,
    email: string,
    password: string,
    role: UserRole
  ): Promise<string | null> => {
    setIsLoading(true);
    try {
      const res = await apiFetch(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            email: email.trim(),
            password,
            role,
          }),
        },
        { skipAuthError: true, isPublic: true }
      );

      if (res.ok) {
        const data = await res.json();
        if (!isValidTokenFormat(data?.token) || !data?.user) {
          return 'server';
        }
        applySession(data.token, data.user);
        return null;
      }
      if (res.status === 409) return 'email_taken';
      if (res.status === 422) return 'weak_password';
      if (res.status >= 500) return 'server';
      return 'register_failed';
    } catch {
      return 'network';
    } finally {
      setIsLoading(false);
    }
  };

  const completeOnboarding = async (data: OnboardingData): Promise<void> => {
    if (!user) return;
    const currentToken = getStoredToken() || token;
    if (!currentToken) return;

    const payload = {
      language: data.language,
      exam: data.exam,
      subjects: data.subjects.join(', '),
      level: data.level,
    };

    try {
      const res = await apiFetch('/api/auth/onboarding', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const body = await res.json();
        applySession(currentToken, body.user);
        setShowOnboarding(false);
        return;
      }
    } catch {
      // Offline: keep the desk usable; the next /api/auth/me refresh reconciles it.
    }

    setUser((prev) =>
      prev ? normalizeUser({ ...prev, ...payload, onboarding_completed: true }) : prev
    );
    setShowOnboarding(false);
  };

  const logout = useCallback(
    (reason: 'manual' | 'expired' = 'manual') => {
      clearSession();
      setShowOnboarding(false);
      setSessionExpired(reason === 'expired');
    },
    [clearSession]
  );

  const clearSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const hasRole = (roles: UserRole[]): boolean => {
    if (!user) return false;
    return roles.includes(user.role);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: Boolean(user && token),
        isLoading,
        sessionExpired,
        showOnboarding,
        login,
        register,
        logout,
        clearSessionExpired,
        completeOnboarding,
        hasRole,
        setShowOnboarding,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
