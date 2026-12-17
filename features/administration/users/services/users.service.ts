import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { fetchAllResourceRows } from '@/lib/api/stream-resource';
import {
  parseUser,
  parseUserList,
  parseUserPassword,
  toUserRequest,
  toUserUpdateRequest,
} from '../schemas/user.schema';
import type { UserFields, UserRecord, UserUpdateFields } from '../types/user.types';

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
  const response = await apiClient.post<unknown>(endpoints.resources.user.create(), payload);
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
  await apiClient.put<void>(
    endpoints.resources.user.update(normalizedId),
    toUserUpdateRequest({ ...fields, password }, normalizedId),
  );
}
