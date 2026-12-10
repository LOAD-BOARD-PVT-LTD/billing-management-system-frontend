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
import { normalizeSthaniyaBranchesPayload } from '@/features/permissions/api/access-branches.api';
import { fetchMyPermissions } from '@/features/permissions/api/permission-resource.api';
import { normalizePermissionsResponse } from '@/features/permissions/utils/normalize-permissions';
import {
  clearApiRequestContext,
  resolveTenantHeaderValue,
  setApiRequestContext,
} from '@/lib/api/request-context';
import { clearStoredTenantSelections } from '@/lib/tenant/tenant-storage';
import { accessKeys, permissionsKeys } from '@/lib/query/query-keys';

const initialState: AuthState = {
  user: null,
  isAuthenticated: false,
  isLoading: true,
  error: null,
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function syncAuthRequestContext(user: User | null): void {
  if (!user) {
    clearApiRequestContext();
    return;
  }
  setApiRequestContext({
    tenantId: resolveTenantHeaderValue({
      sanghBranch: user.sanghBranch,
      tenantId: user.tenantId,
    }),
    branchId: user.branchId ?? null,
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslations();
  const queryClient = useContext(QueryClientContext);
  const [state, setState] = useState<AuthState>(initialState);
  const [authReady, setAuthReady] = useState(false);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const user = await currentUserRequest();
      syncAuthRequestContext(user);

      setState({
        user,
        isAuthenticated: Boolean(user),
        isLoading: false,
        error: null,
      });

      return user;
    } catch {
      clearApiRequestContext();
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
        syncAuthRequestContext(user);
        setState({
          user,
          isAuthenticated: Boolean(user),
          isLoading: false,
          error: null,
        });
      })
      .catch(() => {
        if (!isMounted) return;
        clearApiRequestContext();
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
      clearApiRequestContext();
      clearStoredTenantSelections();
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
      clearApiRequestContext();
      clearStoredTenantSelections();
      queryClient?.clear();
      setState((previous) => ({
        ...previous,
        isLoading: true,
        error: null,
      }));

      try {
        const result = await loginRequest(credentials);
        syncAuthRequestContext(result.user);

        setState({
          user: result.user,
          isAuthenticated: true,
          isLoading: false,
          error: null,
        });

        if (result.embeddedAccess) {
          queryClient?.setQueryData(
            accessKeys.selectableBranches(),
            normalizeSthaniyaBranchesPayload(result.embeddedAccess),
          );
        }

        // Hydrate permissions directly from login response when available, otherwise prefetch silently.
        if (result.embeddedPermissions) {
          const normalized = normalizePermissionsResponse(result.embeddedPermissions, result.user);
          if (normalized.loaded) {
            queryClient?.setQueryData(
              permissionsKeys.me(result.user.id, result.user.tenantId, result.user.role),
              normalized,
            );
          } else {
            void queryClient?.prefetchQuery({
              queryKey: permissionsKeys.me(result.user.id, result.user.tenantId, result.user.role),
              queryFn: () => fetchMyPermissions(result.user),
            });
          }
        } else {
          void queryClient?.prefetchQuery({
            queryKey: permissionsKeys.me(result.user.id, result.user.tenantId, result.user.role),
            queryFn: () => fetchMyPermissions(result.user),
          });
        }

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
      clearApiRequestContext();
      clearStoredTenantSelections();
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
