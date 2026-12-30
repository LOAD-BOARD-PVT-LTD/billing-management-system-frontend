import { asRecord, parseJsonIfString } from '@/lib/api/resource-utils';
import {
  legacyAccessResponseSchema,
  rolePermissionPolicySchema,
} from '@/features/permissions/schemas/permission.schema';
import type {
  BranchAccessScope,
  NormalizedPermissions,
  PermissionCatalog,
  PermissionCatalogResource,
  PermissionMap,
  PermissionStatus,
  RolePermissionPolicy,
  UserPermissionOverride,
  UserPermissionResolution,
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

export function isStandardUserRole(role: string | null | undefined): boolean {
  return typeof role === 'string' && role.trim().toLocaleLowerCase() === 'user';
}

export function isAdminOrSuperAdminRole(role: string | null | undefined): boolean {
  if (typeof role !== 'string') return false;
  if (isSuperAdminRole(role)) return true;
  return role.trim().toLocaleLowerCase() === 'admin';
}

export const DEFAULT_USER_ALLOW: PermissionMap = Object.freeze({
  BillResource: ['CREATE', 'READ', 'PRINT', 'REPRINT'],
  MemberResource: ['READ'],
  VehicleResource: ['READ'],
  ReportResource: ['READ', 'EXPORT'],
});

function mergeAllowWithDefaultUser(allow: PermissionMap): PermissionMap {
  const merged: PermissionMap = { ...allow };
  for (const [resource, defaultActions] of Object.entries(DEFAULT_USER_ALLOW)) {
    const existing = merged[resource] ?? [];
    merged[resource] = Array.from(new Set([...existing, ...defaultActions]));
  }
  return merged;
}

type PermissionUserContext = Pick<User, 'tenantId' | 'role' | 'branchId' | 'branchIds'>;

function resolveAssignedBranchId(
  policyBranchId: string | null | undefined,
  user?: PermissionUserContext | null,
): string | null {
  const fromPolicy = typeof policyBranchId === 'string' ? policyBranchId.trim() : '';
  if (fromPolicy) return fromPolicy;
  const fromUser = user?.branchId !== undefined && user?.branchId !== null ? String(user.branchId).trim() : '';
  return fromUser || null;
}

function resolveNormalizedBranchScope(params: {
  explicitScope?: BranchAccessScope;
  rawBranchIds: readonly string[];
  assignedBranchId: string | null;
  role: string | null;
}): { branchScope: BranchAccessScope; branchIds: string[] } {
  const { explicitScope, rawBranchIds, assignedBranchId, role } = params;
  const normalizedIds = rawBranchIds.filter(Boolean);

  if (explicitScope === 'ALL_BRANCHES' || normalizedIds.includes('*')) {
    return {
      branchScope: 'ALL_BRANCHES',
      branchIds: normalizedIds.length > 0 ? [...normalizedIds] : ['*'],
    };
  }

  if (explicitScope === 'SPECIFIC_BRANCHES') {
    return {
      branchScope: 'SPECIFIC_BRANCHES',
      branchIds: normalizedIds.length > 0
        ? [...normalizedIds]
        : (assignedBranchId ? [assignedBranchId] : []),
    };
  }

  if (explicitScope === 'OWN_BRANCH') {
    return {
      branchScope: 'OWN_BRANCH',
      branchIds: normalizedIds.length > 0
        ? [...normalizedIds]
        : (assignedBranchId ? [assignedBranchId] : []),
    };
  }

  if (normalizedIds.length > 0) {
    const isOwnOnly = normalizedIds.length === 1 && assignedBranchId !== null && normalizedIds[0] === assignedBranchId;
    return {
      branchScope: isOwnOnly ? 'OWN_BRANCH' : 'SPECIFIC_BRANCHES',
      branchIds: [...normalizedIds],
    };
  }

  if (isAdminOrSuperAdminRole(role)) {
    return {
      branchScope: 'ALL_BRANCHES',
      branchIds: [],
    };
  }

  return {
    branchScope: 'OWN_BRANCH',
    branchIds: assignedBranchId ? [assignedBranchId] : [],
  };
}

export function createDefaultUserPermissions(
  user?: PermissionUserContext | null,
): NormalizedPermissions {
  const assignedBranchId = resolveAssignedBranchId(null, user);
  const rawBranchIds = Array.isArray(user?.branchIds) ? user.branchIds.map(String) : [];
  const { branchScope, branchIds } = resolveNormalizedBranchScope({
    rawBranchIds,
    assignedBranchId,
    role: user?.role ?? 'User',
  });
  return {
    loaded: true,
    source: 'none',
    schemaVersion: '1.0',
    tenantId: user?.tenantId ?? null,
    assignedBranchId,
    branchScope,
    hasUserOverride: false,
    role: user?.role ?? 'User',
    status: 'ACTIVE',
    branchIds,
    allow: mergeAllowWithDefaultUser({}),
    deny: {},
    requireAudit: [],
  };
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

  const userId = parsed.data.userId !== undefined && parsed.data.userId !== null
    ? String(parsed.data.userId).trim() || null
    : undefined;
  const assignedBranchId = parsed.data.assignedBranchId !== undefined && parsed.data.assignedBranchId !== null
    ? String(parsed.data.assignedBranchId).trim() || null
    : undefined;

  return {
    ...(parsed.data.id !== undefined ? { id: String(parsed.data.id) } : {}),
    schemaVersion: parsed.data.schemaVersion,
    tenantId: parsed.data.tenantId,
    role: parsed.data.role,
    ...(userId !== undefined ? { userId } : {}),
    ...(parsed.data.scopeType !== undefined ? { scopeType: parsed.data.scopeType } : {}),
    ...(assignedBranchId !== undefined ? { assignedBranchId } : {}),
    ...(parsed.data.branchScope !== undefined ? { branchScope: parsed.data.branchScope } : {}),
    ...(parsed.data.hasUserOverride !== undefined ? { hasUserOverride: parsed.data.hasUserOverride } : {}),
    status: parsed.data.status,
    branchIds: normalizeBranchIdList(parsed.data.branchIds),
    allow: normalizePermissionMap(parsed.data.allow),
    deny: normalizePermissionMap(parsed.data.deny),
    requireAudit: Array.from(new Set(parsed.data.requireAudit.map((entry) => entry.trim()).filter(Boolean))),
    updatedAt: parsed.data.updatedAt,
  };
}

function normalizeUserOverrideRecord(
  raw: unknown,
  fallbackContext: { tenantId: string; userId: string; role: string },
): UserPermissionOverride | null {
  const unwrapped = unwrapPermissionEnvelope(raw);
  const record = asRecord(unwrapped);
  if (!record) return null;
  const role = typeof record.role === 'string' && record.role.trim()
    ? record.role.trim()
    : fallbackContext.role;
  const parsed = rolePermissionPolicySchema.safeParse({
    ...record,
    tenantId: typeof record.tenantId === 'string' && record.tenantId.trim()
      ? record.tenantId.trim()
      : fallbackContext.tenantId,
    userId: record.userId ?? fallbackContext.userId,
    role,
  });
  if (!parsed.success) return null;
  const rawUpdatedBy = record.updatedBy ?? record.updated_by;
  return {
    ...(parsed.data.id !== undefined ? { id: String(parsed.data.id) } : {}),
    schemaVersion: parsed.data.schemaVersion,
    tenantId: parsed.data.tenantId,
    userId: String(parsed.data.userId ?? fallbackContext.userId),
    role,
    status: parsed.data.status,
    branchScope: parsed.data.branchScope ?? 'OWN_BRANCH',
    branchIds: normalizeBranchIdList(parsed.data.branchIds),
    allow: normalizePermissionMap(parsed.data.allow),
    deny: normalizePermissionMap(parsed.data.deny),
    requireAudit: Array.from(new Set(parsed.data.requireAudit.map((entry) => entry.trim()).filter(Boolean))),
    updatedAt: parsed.data.updatedAt,
    ...(typeof rawUpdatedBy === 'string' || typeof rawUpdatedBy === 'number'
      ? { updatedBy: rawUpdatedBy }
      : {}),
  };
}

export function normalizeUserPermissionResolution(raw: unknown): UserPermissionResolution | null {
  const parsed = parseJsonIfString(raw);
  const root = asRecord(parsed);
  if (!root) return null;
  const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;

  const userIdRaw = data.userId ?? data.user_id;
  if (userIdRaw === undefined || userIdRaw === null || String(userIdRaw).trim() === '') {
    return null;
  }
  const userId = String(userIdRaw).trim();
  const tenantId = typeof data.tenantId === 'string' && data.tenantId.trim()
    ? data.tenantId.trim()
    : (typeof data.tenant_id === 'string' && data.tenant_id.trim() ? data.tenant_id.trim() : 'default');
  const role = typeof data.role === 'string' && data.role.trim() ? data.role.trim() : 'User';
  const rawAssignedBranch = data.assignedBranchId ?? data.assigned_branch_id;
  const assignedBranchId = rawAssignedBranch !== undefined && rawAssignedBranch !== null && String(rawAssignedBranch).trim()
    ? String(rawAssignedBranch).trim()
    : null;

  const rolePolicy = data.rolePolicy ? normalizeRolePolicy(data.rolePolicy) : null;
  const userOverride = data.userOverride
    ? normalizeUserOverrideRecord(data.userOverride, { tenantId, userId, role })
    : null;
  const effectivePolicy = data.effectivePolicy ? normalizeRolePolicy(data.effectivePolicy) : null;

  return {
    tenantId,
    userId,
    role,
    assignedBranchId,
    hasUserOverride: Boolean(data.hasUserOverride ?? userOverride),
    rolePolicy,
    userOverride,
    effectivePolicy,
  };
}

export function normalizePermissionsResponse(
  raw: unknown,
  user?: PermissionUserContext | null,
): NormalizedPermissions {
  if (user && isSuperAdminRole(user.role)) {
    return createSuperAdminPermissions(user);
  }

  const candidate = unwrapPermissionEnvelope(raw);
  const record = asRecord(candidate);
  if (!record) {
    if (user && isStandardUserRole(user.role)) {
      return createDefaultUserPermissions(user);
    }
    return createDenyAllPermissions('MISSING', user);
  }

  if ('allow' in record || 'deny' in record || 'schemaVersion' in record) {
    const policy = normalizeRolePolicy(record);
    if (!policy) {
      if (user && isStandardUserRole(user.role)) {
        return createDefaultUserPermissions(user);
      }
      return createDenyAllPermissions('ERROR', user);
    }
    const status = policy.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE';
    const resolvedRole = policy.role || user?.role || null;
    const assignedBranchId = resolveAssignedBranchId(policy.assignedBranchId, user);
    const { branchScope, branchIds } = resolveNormalizedBranchScope({
      explicitScope: policy.branchScope,
      rawBranchIds: policy.branchIds,
      assignedBranchId,
      role: resolvedRole,
    });
    const isEffectiveServerPolicy = policy.scopeType === 'EFFECTIVE';
    const allow = !isEffectiveServerPolicy && status === 'ACTIVE' && isStandardUserRole(resolvedRole)
      ? mergeAllowWithDefaultUser(policy.allow)
      : policy.allow;
    return {
      loaded: true,
      source: 'v1',
      schemaVersion: policy.schemaVersion,
      tenantId: policy.tenantId || user?.tenantId || null,
      ...(policy.userId !== undefined ? { userId: policy.userId } : {}),
      ...(policy.scopeType !== undefined ? { scopeType: policy.scopeType } : {}),
      assignedBranchId,
      branchScope,
      ...(policy.hasUserOverride !== undefined ? { hasUserOverride: policy.hasUserOverride } : {}),
      role: resolvedRole,
      status,
      branchIds,
      allow,
      deny: policy.deny,
      requireAudit: policy.requireAudit,
    };
  }

  if ('allowed' in record) {
    const legacy = legacyAccessResponseSchema.safeParse(record);
    if (!legacy.success) {
      if (user && isStandardUserRole(user.role)) {
        return createDefaultUserPermissions(user);
      }
      return createDenyAllPermissions('ERROR', user);
    }
    const status = legacy.data.status?.toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const resolvedRole = legacy.data.role ?? user?.role ?? null;
    const assignedBranchId = resolveAssignedBranchId(null, user);
    const { branchScope, branchIds } = resolveNormalizedBranchScope({
      rawBranchIds: normalizeBranchIdList(legacy.data.branchIds),
      assignedBranchId,
      role: resolvedRole,
    });
    const parsedAllow = parseLegacyAllowedEntries(legacy.data.allowed);
    const allow = status === 'ACTIVE' && isStandardUserRole(resolvedRole)
      ? mergeAllowWithDefaultUser(parsedAllow)
      : parsedAllow;
    return {
      loaded: true,
      source: 'legacy',
      schemaVersion: '1.0',
      tenantId: user?.tenantId ?? null,
      assignedBranchId,
      branchScope,
      role: resolvedRole,
      status,
      branchIds,
      allow,
      deny: {},
      requireAudit: [],
    };
  }

  if (user && isStandardUserRole(user.role)) {
    return createDefaultUserPermissions(user);
  }
  return createDenyAllPermissions('MISSING', user);
}

const DEFAULT_CATALOG_ACTIONS = ['CREATE', 'READ', 'UPDATE', 'DELETE'];

const VALID_BRANCH_SCOPES = new Set<BranchAccessScope>([
  'INHERIT',
  'OWN_BRANCH',
  'SPECIFIC_BRANCHES',
  'ALL_BRANCHES',
]);

export function normalizePermissionCatalog(raw: unknown): PermissionCatalog {
  const parsed = parseJsonIfString(raw);
  const rootRecord = asRecord(parsed);
  const unwrappedRoot = asRecord(rootRecord?.data) ?? rootRecord;
  const payload = unwrappedRoot?.catalog ?? unwrappedRoot?.resources ?? parsed;
  const rawBranchScopes = Array.isArray(unwrappedRoot?.branchScopes)
    ? unwrappedRoot.branchScopes.filter((entry): entry is BranchAccessScope => (
      typeof entry === 'string' && VALID_BRANCH_SCOPES.has(entry as BranchAccessScope)
    ))
    : undefined;

  if (Array.isArray(payload)) {
    const resources: PermissionCatalogResource[] = [];
    for (const item of payload) {
      const entry = asRecord(item);
      if (!entry) continue;
      const resource = String(entry.resource ?? entry.name ?? '').trim();
      if (!resource) continue;
      const explicitActions = Array.isArray(entry.actions)
        ? entry.actions.filter((action): action is string => typeof action === 'string')
        : [];
      const basicActions = Array.isArray(entry.basicActions)
        ? entry.basicActions.filter((action): action is string => typeof action === 'string')
        : [];
      const domainActions = Array.isArray(entry.domainActions)
        ? entry.domainActions.filter((action): action is string => typeof action === 'string')
        : [];
      const combined = [...explicitActions, ...basicActions, ...domainActions];
      const actions = normalizeActionList(combined);
      resources.push({
        resource,
        label: typeof entry.label === 'string' ? entry.label.trim() : undefined,
        description: typeof entry.description === 'string' ? entry.description.trim() : undefined,
        actions: actions.length > 0 ? actions : DEFAULT_CATALOG_ACTIONS,
        ...(basicActions.length > 0 ? { basicActions: normalizeActionList(basicActions) } : {}),
        ...(domainActions.length > 0 ? { domainActions: normalizeActionList(domainActions) } : {}),
        ...(typeof entry.internalOnly === 'boolean' ? { internalOnly: entry.internalOnly } : {}),
        ...(typeof entry.immutableWriteBlocked === 'boolean' ? { immutableWriteBlocked: entry.immutableWriteBlocked } : {}),
      });
    }
    return { resources, ...(rawBranchScopes?.length ? { branchScopes: rawBranchScopes } : {}) };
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
    return { resources, ...(rawBranchScopes?.length ? { branchScopes: rawBranchScopes } : {}) };
  }

  return { resources: [] };
}
