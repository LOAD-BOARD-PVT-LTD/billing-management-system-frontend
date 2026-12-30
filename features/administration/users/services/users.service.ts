import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { fetchAllResourceRows } from '@/lib/api/stream-resource';
import {
  parseUser,
  parseUserList,
  parseUserPassword,
  toUserRequest,
  toUserUpdateRequest,
} from '../schemas/user.schema';
import type { UserFields, UserRecord, UserUpdateFields } from '../types/user.types';

export const DUPLICATE_USER_EMAIL_ERROR =
  'यो इमेल ठेगाना पहिले नै दर्ता भइसकेको छ। कृपया फरक इमेल राख्नुहोस्।';

function mapUserMutationError(error: unknown): Error {
  if (isApiError(error)) {
    const combined = `${error.code ?? ''} ${error.message}`.toLowerCase();
    if (error.status === 409 || /duplicate|already\s*exists|unique|conflict/iu.test(combined)) {
      return new Error(DUPLICATE_USER_EMAIL_ERROR);
    }
    return error;
  }
  if (error instanceof Error && /409|duplicate|already\s*exists|conflict/iu.test(error.message)) {
    return new Error(DUPLICATE_USER_EMAIL_ERROR);
  }
  return error instanceof Error ? error : new Error('प्रयोगकर्ता सुरक्षित गर्न सकिएन।');
}

export async function fetchUsers(): Promise<UserRecord[]> {
  const rows = await fetchAllResourceRows(endpoints.resources.user);
  return parseUserList(rows);
}

export async function fetchUser(id: string): Promise<UserRecord> {
  const normalizedId = id.trim();
  if (!normalizedId) throw new Error('A user ID is required.');
  return parseUser(await apiClient.get<unknown>(endpoints.resources.user.read(normalizedId)));
}

export async function createUser(fields: UserFields): Promise<UserRecord | null> {
  const payload = toUserRequest(fields);
  let response: unknown;
  try {
    response = await apiClient.post<unknown>(endpoints.resources.user.create(), payload);
  } catch (error) {
    throw mapUserMutationError(error);
  }
  try {
    return parseUser(response);
  } catch {
    if (response && typeof response === 'object' && !Array.isArray(response)) {
      const record = response as Record<string, unknown>;
      const nested = record.data && typeof record.data === 'object' && !Array.isArray(record.data)
        ? (record.data as Record<string, unknown>)
        : record;
      const rawId = nested.id ?? nested.userId ?? nested.user_id ?? record.id;
      if (typeof rawId === 'string' || typeof rawId === 'number') {
        const id = String(rawId).trim();
        if (id) {
          return {
            id,
            name: fields.name,
            email: fields.email,
            phone: fields.phone?.trim() || null,
            role: fields.role,
            status: fields.status,
            branchId: fields.branchId || null,
          };
        }
      }
    }
    try {
      const users = await fetchUsers();
      const targetEmail = fields.email.trim().toLowerCase();
      return users.find((candidate) => candidate.email.trim().toLowerCase() === targetEmail) ?? null;
    } catch {
      return null;
    }
  }
}

export async function updateUser(id: string, fields: UserUpdateFields): Promise<void> {
  const normalizedId = id.trim();
  if (!normalizedId) throw new Error('A user ID is required.');
  const password = fields.password || parseUserPassword(
    await apiClient.get<unknown>(endpoints.resources.user.read(normalizedId)),
  );
  try {
    await apiClient.put<void>(
      endpoints.resources.user.update(normalizedId),
      toUserUpdateRequest({ ...fields, password }, normalizedId),
    );
  } catch (error) {
    throw mapUserMutationError(error);
  }
}
