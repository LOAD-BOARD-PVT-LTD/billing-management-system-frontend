export enum Role {
  SuperAdmin = 'SuperAdmin',
  Admin = 'Admin',
  User = 'User',
  Operator = 'Operator',
  Cashier = 'Cashier',
}

export type UserRole = Role | (string & {});

export type User = {
  id: string;
  userId?: string;
  name?: string;
  email: string;
  role: UserRole;
  tenantId?: string;
  sanghBranch?: string;
  branchId?: string;
  branchIds?: string[];
  branchName?: string;
};

export type LoginCredentials = {
  email: string;
  password: string;
};

export type AuthState = {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
};

export type LoginResult =
  | { success: true; user: User }
  | { success: false; error: string };

export type AuthContextType = AuthState & {
  authReady: boolean;
  login: (credentials: LoginCredentials) => Promise<LoginResult>;
  logout: () => Promise<void> | void;
  refreshUser?: () => Promise<void>;
  hasRole: (role: UserRole) => boolean;
};
