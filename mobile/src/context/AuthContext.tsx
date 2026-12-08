import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { authService } from '../services/authService';
import { setUnauthorizedListener } from '../services/api';
import { UserProfile } from '../types';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
  updateUser: (next: UserProfile) => void;
  refreshProfile: () => Promise<UserProfile | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    const bootstrap = async () => {
      try {
        const restored = await authService.restoreSession();
        if (mounted && restored) {
          setUser(restored);
          // Silently refresh profile so photo & bio stay up to date
          authService
            .fetchProfile()
            .then((fresh) => {
              if (mounted && fresh) {
                setUser(fresh);
              }
            })
            .catch(() => {
              // Keep cached session if offline
            });
        }
      } catch (e) {
        console.error('Failed to restore session:', e);
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    bootstrap();

    setUnauthorizedListener(() => {
      setUser(null);
    });

    return () => {
      mounted = false;
      setUnauthorizedListener(null);
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const profile = await authService.login(email, password);
    setUser(profile);
    return profile;
  }, []);

  const logout = useCallback(async () => {
    await authService.logout();
    setUser(null);
  }, []);

  const updateUser = useCallback((next: UserProfile) => {
    setUser(next);
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const fresh = await authService.fetchProfile();
      setUser(fresh);
      return fresh;
    } catch {
      return null;
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, logout, updateUser, refreshProfile }),
    [user, loading, login, logout, updateUser, refreshProfile]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
