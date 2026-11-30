'use client';

import type {
  AuthContextType,
  AuthState,
  LoginCredentials,
  LoginResult,
  User,
  UserRole,
} from '@/types/auth';
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { useTranslations } from '@/utils/translations';
import {
  loginRequest,
  logoutRequest,
  currentUserRequest,
} from '@/features/auth/api/auth-client';

const initialState: AuthState = {
  user: null,
  isAuthenticated: false,
  isLoading: true,
  error: null,
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslations();
  const queryClient = useContext(QueryClientContext);
  const [state, setState] = useState<AuthState>(initialState);
  const [authReady, setAuthReady] = useState(false);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const user = await currentUserRequest();

      setState({
        user,
        isAuthenticated: Boolean(user),
        isLoading: false,
        error: null,
      });

      return user;
    } catch {
      setState({
        user: null,
        isAuthenticated: false,
        isLoading: false,
        error: null,
      });

      return null;
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    currentUserRequest()
      .then((user) => {
        if (!isMounted) return;
        setState({
          user,
          isAuthenticated: Boolean(user),
          isLoading: false,
          error: null,
        });
      })
      .catch(() => {
        if (!isMounted) return;
        setState({
          user: null,
          isAuthenticated: false,
          isLoading: false,
          error: null,
        });
      })
      .finally(() => {
        if (isMounted) setAuthReady(true);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      queryClient?.clear();
      setState({
        user: null,
        isAuthenticated: false,
        isLoading: false,
        error: null,
      });
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
    };
  }, [queryClient]);

  const login = useCallback(
    async (credentials: LoginCredentials): Promise<LoginResult> => {
      queryClient?.clear();
      setState((previous) => ({
        ...previous,
        isLoading: true,
        error: null,
      }));

      try {
        const result = await loginRequest(credentials);

        setState({
          user: result.user,
          isAuthenticated: true,
          isLoading: false,
          error: null,
        });

        return {
          success: true,
          user: result.user,
        };
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : t('errors.loginFailed');

        setState({
          user: null,
          isAuthenticated: false,
          isLoading: false,
          error: message,
        });

        return {
          success: false,
          error: message,
        };
      }
    },
    [queryClient, t],
  );

  const logout = useCallback(async () => {
    setState((previous) => ({
      ...previous,
      isLoading: true,
      error: null,
    }));

    try {
      await logoutRequest();
    } finally {
      queryClient?.clear();
      setState({
        user: null,
        isAuthenticated: false,
        isLoading: false,
        error: null,
      });
    }
  }, [queryClient]);

  const hasRole = useCallback(
    (role: UserRole) => state.user?.role.trim().toLowerCase() === role.trim().toLowerCase(),
    [state.user?.role],
  );

  const handleRefreshUser = useCallback(async () => {
    await refreshUser();
  }, [refreshUser]);

  const value = useMemo<AuthContextType>(
    () => ({
      ...state,
      authReady,
      login,
      logout,
      refreshUser: handleRefreshUser,
      hasRole,
    }),
    [state, authReady, login, logout, handleRefreshUser, hasRole],
  );

  return createElement(AuthContext.Provider, { value }, children);
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
}
