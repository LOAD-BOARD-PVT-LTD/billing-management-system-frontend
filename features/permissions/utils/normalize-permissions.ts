import { asRecord, parseJsonIfString } from '@/lib/api/resource-utils';
import {
  legacyAccessResponseSchema,
  rolePermissionPolicySchema,
} from '@/features/permissions/schemas/permission.schema';
import type {
  NormalizedPermissions,
  PermissionCatalog,
  PermissionCatalogResource,
  PermissionMap,
  PermissionStatus,
  RolePermissionPolicy,
} from '@/features/permissions/types/permission.types';
import type { User } from '@/types/auth';

export const EMPTY_DENY_ALL_PERMISSIONS: NormalizedPermissions = Object.freeze({
  loaded: false,
  source: 'none',
  schemaVersion: '1.0',
  tenantId: null,
  role: null,
  status: 'MISSING',
  branchIds: [],
  allow: {},
  deny: {},
  requireAudit: [],
});

export function isSuperAdminRole(role: string | null | undefined): boolean {
  return typeof role === 'string'
    && role.trim().toLocaleLowerCase().replace(/[\s_-]+/gu, '') === 'superadmin';
}

export function createSuperAdminPermissions(
  user: Pick<User, 'tenantId' | 'role'>,
): NormalizedPermissions {
  return {
    loaded: true,
    source: 'none',
    schemaVersion: '1.0',
    tenantId: user.tenantId ?? null,
    role: user.role,
    status: 'ACTIVE',
    branchIds: ['*'],
    allow: { '*': ['*'] },
    deny: {},
    requireAudit: [],
  };
}

export function createDenyAllPermissions(
  status: PermissionStatus = 'MISSING',
  user?: Pick<User, 'tenantId' | 'role'> | null,
): NormalizedPermissions {
  return {
    loaded: status !== 'MISSING' && status !== 'ERROR',
    source: 'none',
    schemaVersion: '1.0',
    tenantId: user?.tenantId ?? null,
    role: user?.role ?? null,
    status,
    branchIds: [],
    allow: {},
    deny: {},
    requireAudit: [],
  };
}

function normalizeBranchIdList(raw: ReadonlyArray<string | number> | undefined): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(
    raw
      .map((item) => String(item).trim())
      .filter(Boolean),
  ));
}

function normalizeActionList(actions: ReadonlyArray<string>): string[] {
  return Array.from(new Set(
    actions
      .map((action) => action.trim().toUpperCase())
      .filter(Boolean),
  ));
}

export function normalizePermissionMap(raw: Record<string, string[]> | undefined): PermissionMap {
  if (!raw || typeof raw !== 'object') return {};
  const result: PermissionMap = {};
  for (const [resource, actions] of Object.entries(raw)) {
    const key = resource.trim();
    if (!key || !Array.isArray(actions)) continue;
    const normalizedActions = normalizeActionList(actions.filter((item): item is string => typeof item === 'string'));
    if (normalizedActions.length > 0) {
      result[key] = normalizedActions;
    }
  }
  return result;
}

function unwrapPermissionEnvelope(raw: unknown): unknown {
  const parsed = parseJsonIfString(raw);
  const record = asRecord(parsed);
  if (!record) return parsed;

  if ('inner_content' in record || 'innerContent' in record) {
    const inner = parseJsonIfString(record.inner_content ?? record.innerContent);
    const innerRecord = asRecord(inner);
    if (innerRecord) {
      return {
        ...innerRecord,
        ...(record.id !== undefined ? { id: record.id } : {}),
      };
    }
  }

  if (record.permission && typeof record.permission === 'object') {
    return unwrapPermissionEnvelope(record.permission);
  }
  if (record.policy && typeof record.policy === 'object') {
    return unwrapPermissionEnvelope(record.policy);
  }
  if (record.data && typeof record.data === 'object' && !Array.isArray(record.data)) {
    const dataRecord = asRecord(record.data);
    if (dataRecord && ('allow' in dataRecord || 'allowed' in dataRecord || 'role' in dataRecord)) {
      return unwrapPermissionEnvelope(dataRecord);
    }
  }
  return record;
}

function parseLegacyAllowedEntries(entries: ReadonlyArray<unknown>): PermissionMap {
  const map: PermissionMap = {};
  const addAction = (resource: string, action: string) => {
    const resKey = resource.trim();
    const actKey = action.trim().toUpperCase();
    if (!resKey || !actKey) return;
    map[resKey] = Array.from(new Set([...(map[resKey] ?? []), actKey]));
  };

  for (const entry of entries) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      if (trimmed === '*') {
        addAction('*', '*');
        continue;
      }
      const parts = trimmed.split(/[:.]/u).map((part) => part.trim()).filter(Boolean);
      if (parts.length === 2) {
        const [first, second] = parts;
        if (first.endsWith('Resource') || first === '*') {
          addAction(first, second);
        } else {
          addAction(second, first);
        }
      }
      continue;
    }

    const record = asRecord(entry);
    if (!record || typeof record.resource !== 'string') continue;
    if (typeof record.action === 'string') {
      addAction(record.resource, record.action);
    }
    if (Array.isArray(record.actions)) {
      for (const action of record.actions) {
        if (typeof action === 'string') addAction(record.resource, action);
      }
    }
  }

  return map;
}

export function normalizeRolePolicy(raw: unknown): RolePermissionPolicy | null {
  const candidate = unwrapPermissionEnvelope(raw);
  const parsed = rolePermissionPolicySchema.safeParse(candidate);
  if (!parsed.success) return null;

  return {
    ...(parsed.data.id !== undefined ? { id: String(parsed.data.id) } : {}),
    schemaVersion: parsed.data.schemaVersion,
    tenantId: parsed.data.tenantId,
    role: parsed.data.role,
    status: parsed.data.status,
    branchIds: normalizeBranchIdList(parsed.data.branchIds),
    allow: normalizePermissionMap(parsed.data.allow),
    deny: normalizePermissionMap(parsed.data.deny),
    requireAudit: Array.from(new Set(parsed.data.requireAudit.map((entry) => entry.trim()).filter(Boolean))),
    updatedAt: parsed.data.updatedAt,
  };
}

export function normalizePermissionsResponse(
  raw: unknown,
  user?: Pick<User, 'tenantId' | 'role' | 'branchIds'> | null,
): NormalizedPermissions {
  if (user && isSuperAdminRole(user.role)) {
    return createSuperAdminPermissions(user);
  }

  const candidate = unwrapPermissionEnvelope(raw);
  const record = asRecord(candidate);
  if (!record) {
    return createDenyAllPermissions('MISSING', user);
  }

  if ('allow' in record || 'deny' in record || 'schemaVersion' in record) {
    const policy = normalizeRolePolicy(record);
    if (!policy) {
      return createDenyAllPermissions('ERROR', user);
    }
    return {
      loaded: true,
      source: 'v1',
      schemaVersion: policy.schemaVersion,
      tenantId: policy.tenantId || user?.tenantId || null,
      role: policy.role || user?.role || null,
      status: policy.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
      branchIds: policy.branchIds,
      allow: policy.allow,
      deny: policy.deny,
      requireAudit: policy.requireAudit,
    };
  }

  if ('allowed' in record) {
    const legacy = legacyAccessResponseSchema.safeParse(record);
    if (!legacy.success) {
      return createDenyAllPermissions('ERROR', user);
    }
    const status = legacy.data.status?.toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    return {
      loaded: true,
      source: 'legacy',
      schemaVersion: '1.0',
      tenantId: user?.tenantId ?? null,
      role: legacy.data.role ?? user?.role ?? null,
      status,
      branchIds: normalizeBranchIdList(legacy.data.branchIds),
      allow: parseLegacyAllowedEntries(legacy.data.allowed),
      deny: {},
      requireAudit: [],
    };
  }

  return createDenyAllPermissions('MISSING', user);
}

const DEFAULT_CATALOG_ACTIONS = ['CREATE', 'READ', 'UPDATE', 'DELETE'];

export function normalizePermissionCatalog(raw: unknown): PermissionCatalog {
  const parsed = parseJsonIfString(raw);
  const rootRecord = asRecord(parsed);
  const payload = rootRecord?.data ?? rootRecord?.catalog ?? rootRecord?.resources ?? parsed;

  if (Array.isArray(payload)) {
    const resources: PermissionCatalogResource[] = [];
    for (const item of payload) {
      const entry = asRecord(item);
      if (!entry) continue;
      const resource = String(entry.resource ?? entry.name ?? '').trim();
      if (!resource) continue;
      const rawActions = Array.isArray(entry.actions) ? entry.actions : DEFAULT_CATALOG_ACTIONS;
      const actions = normalizeActionList(rawActions.filter((action): action is string => typeof action === 'string'));
      resources.push({
        resource,
        label: typeof entry.label === 'string' ? entry.label.trim() : undefined,
        description: typeof entry.description === 'string' ? entry.description.trim() : undefined,
        actions: actions.length > 0 ? actions : DEFAULT_CATALOG_ACTIONS,
      });
    }
    return { resources };
  }

  const mapRecord = asRecord(payload);
  if (mapRecord) {
    const resources: PermissionCatalogResource[] = [];
    for (const [resource, value] of Object.entries(mapRecord)) {
      const key = resource.trim();
      if (!key) continue;
      if (Array.isArray(value)) {
        const actions = normalizeActionList(value.filter((item): item is string => typeof item === 'string'));
        resources.push({ resource: key, actions: actions.length > 0 ? actions : DEFAULT_CATALOG_ACTIONS });
        continue;
      }
      const valueRecord = asRecord(value);
      if (valueRecord && Array.isArray(valueRecord.actions)) {
        const actions = normalizeActionList(valueRecord.actions.filter((item): item is string => typeof item === 'string'));
        resources.push({
          resource: key,
          label: typeof valueRecord.label === 'string' ? valueRecord.label.trim() : undefined,
          description: typeof valueRecord.description === 'string' ? valueRecord.description.trim() : undefined,
          actions: actions.length > 0 ? actions : DEFAULT_CATALOG_ACTIONS,
        });
      }
    }
    return { resources };
  }

  return { resources: [] };
}
