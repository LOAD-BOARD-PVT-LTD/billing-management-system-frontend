import type {
  RolePermissionPolicyInput,
  UserPermissionOverrideInput,
} from '@/features/permissions/schemas/permission.schema';
import type { UserRole } from '@/types/auth';
import type { UserLoginLogEntry } from '../api/user-login-logs.api';

export type UserRecord = {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  status: string | null;
  branchId: string | null;
  branchName?: string | null;
  lastLoginAt?: string | null;
  loginHistory?: UserLoginLogEntry[];
};

export type UserFields = {
  name: string;
  email: string;
  phone?: string;
  password: string;
  role: UserRole;
  branchId: string;
  status: 'Active' | 'Inactive';
};

export type UserUpdateFields = Omit<UserFields, 'password'> & {
  password?: string;
};

export type UserPermissionPolicyUpdate = {
  policyId?: string;
  input: RolePermissionPolicyInput;
  userOverrideInput?: UserPermissionOverrideInput;
};

export type { UserRole };