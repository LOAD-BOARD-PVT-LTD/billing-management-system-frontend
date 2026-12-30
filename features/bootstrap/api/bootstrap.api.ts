import { isValidBillingEntityLogoUrl } from '@/features/administration/billing-entities/schemas/billing-entity.schema';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import {
  normalizeSthaniyaBranchesPayload,
  type SelectableSthaniyaBranches,
} from '@/features/permissions/api/access-branches.api';
import type { NormalizedPermissions } from '@/features/permissions/types/permission.types';
import { normalizePermissionsResponse } from '@/features/permissions/utils/normalize-permissions';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';
import { resolvePublicFileUrl } from '@/shared/files';
import type { User } from '@/types/auth';

export interface BootstrapFiscalYears {
  currentFiscalYear: string;
  selectableYears: string[];
  archivedYears: string[];
}

export interface BootstrapCapabilities {
  vehicleReconciliationV2: boolean;
}

export interface BootstrapPayload {
  user: JsonRecord | null;
  permissions: NormalizedPermissions | null;
  access: SelectableSthaniyaBranches | null;
  branches: BranchRecord[];
  hasCompleteBranchDetails: boolean;
  billingEntities: BillingEntityRecord[];
  hasBillingEntities: boolean;
  fiscalYears: BootstrapFiscalYears | null;
  settingsResolved: JsonRecord | null;
  capabilities?: BootstrapCapabilities;
}

function readText(record: JsonRecord | null, keys: readonly string[]): string {
  if (!record) return '';
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function readBooleanFlag(record: JsonRecord | null, keys: readonly string[]): boolean {
  if (!record) return false;
  for (const key of keys) {
    const value = record[key];
    if (value === true || value === 1 || value === 'true') return true;
  }
  return false;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(
    value
      .map((entry) => (typeof entry === 'string' || typeof entry === 'number' ? String(entry).trim() : ''))
      .filter(Boolean),
  ));
}

function parseBootstrapBranch(raw: unknown): BranchRecord | null {
  const outer = asRecord(parseJsonIfString(raw));
  if (!outer) return null;
  const inner = asRecord(parseJsonIfString(outer.inner_content ?? outer.innerContent)) ?? outer;
  const id = readText(outer, ['id', 'ID', 'resource_id']) || readText(inner, ['id', 'ID']);
  const code = readText(inner, ['code', 'BranchCode', 'branchCode', 'branch_code']);
  const name = readText(inner, ['name', 'branchName', 'BranchName', 'branch_name', 'title', 'label']) || code;
  if (!id || !name) return null;
  const statusRaw = readText(inner, ['status']).toUpperCase();
  const isInactive =
    statusRaw === 'INACTIVE'
    || statusRaw === 'DISABLED'
    || inner.isActive === false
    || inner.is_active === false;
  const rawBillingEntityIds = inner.billingEntityIds ?? inner.billing_entity_ids;
  return {
    id,
    name,
    code: code || name,
    address: readText(inner, ['address']),
    phone: readText(inner, ['phone']),
    contactPerson: readText(inner, ['contactPerson', 'contact_person']),
    billingEntityIds: Array.isArray(rawBillingEntityIds)
      ? rawBillingEntityIds
          .map((entry) => {
            if (typeof entry === 'number' && Number.isFinite(entry)) return String(entry);
            if (typeof entry === 'string') return entry.trim();
            return '';
          })
          .filter(Boolean)
      : [],
    allowManualReceiptAmountOverride: Boolean(
      inner.allowManualReceiptAmountOverride ?? inner.allow_manual_receipt_amount_override,
    ),
    status: isInactive ? 'INACTIVE' : 'ACTIVE',
  };
}

function parseBootstrapBillingEntity(raw: unknown): BillingEntityRecord | null {
  const outer = asRecord(parseJsonIfString(raw));
  if (!outer) return null;
  const inner = asRecord(parseJsonIfString(outer.inner_content ?? outer.innerContent)) ?? outer;
  const id = readText(outer, ['id', 'ID']) || readText(inner, ['id']);
  const entity = readText(inner, ['Entity', 'entity', 'name', 'organizationName']);
  if (!id || !entity) return null;
  const statusRaw = readText(inner, ['Status', 'status']).toUpperCase();
  const logoUrl = readText(inner, ['logoUrl', 'logo_url', 'LogoUrl', 'logo']);
  const sanghBranch = (
    readText(inner, ['sanghBranch', 'SanghBranch', 'sangh_branch'])
    || readText(outer, ['sanghBranch', 'SanghBranch', 'sangh_branch'])
  );
  return {
    id,
    entity,
    registrationNumber: readText(inner, ['Registration Number', 'registrationNumber', 'registration_number']),
    panNumber: readText(inner, ['PAN number', 'panNumber', 'pan_number']),
    contactPerson: readText(inner, ['Contact Person', 'contactPerson', 'contact_person']),
    email: readText(inner, ['Email', 'email']),
    phoneNumber: readText(inner, ['Phone Number', 'phoneNumber', 'phone_number', 'phone']),
    hotlineNumber: readText(inner, ['Hotline Number', 'hotlineNumber', 'hotline_number']),
    website: readText(inner, ['Website', 'website']),
    ...(logoUrl && isValidBillingEntityLogoUrl(logoUrl) ? { logoUrl } : {}),
    ...(sanghBranch ? { sanghBranch } : {}),
    address: readText(inner, ['Address', 'address']),
    status: statusRaw === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    isDefault: readBooleanFlag(inner, ['Default', 'isDefault', 'is_default', 'default']),
  };
}

function normalizeBootstrapFiscalYears(raw: unknown): BootstrapFiscalYears | null {
  const record = asRecord(parseJsonIfString(raw));
  if (!record) return null;
  const currentFiscalYear = readText(record, ['current', 'currentFiscalYear', 'current_fiscal_year']);
  const selectableYears = readStringArray(record.selectable ?? record.selectableYears ?? record.selectable_years);
  const archivedYears = readStringArray(record.archived ?? record.archivedYears ?? record.archived_years);
  if (!currentFiscalYear && selectableYears.length === 0) return null;
  return {
    currentFiscalYear,
    selectableYears,
    archivedYears,
  };
}

export function normalizeBootstrapPayload(
  payload: unknown,
  user?: Pick<User, 'tenantId' | 'role' | 'branchId' | 'branchIds'> | null,
): BootstrapPayload | null {
  const parsed = asRecord(parseJsonIfString(payload));
  if (!parsed) return null;
  const data = asRecord(parseJsonIfString(parsed.data ?? parsed.Data)) ?? parsed;

  const hasKnownBootstrapSection = (
    'permissions' in data
    || 'effectivePermissions' in data
    || 'permissionPolicy' in data
    || 'access' in data
    || 'branches' in data
    || 'billingEntities' in data
    || 'billing_entities' in data
    || 'fiscalYears' in data
    || 'fiscal_years' in data
    || 'settingsResolved' in data
    || 'settings_resolved' in data
  );
  if (!hasKnownBootstrapSection) {
    return null;
  }

  const bootstrapUser = asRecord(parseJsonIfString(data.user));
  const bootstrapBranchId = readText(bootstrapUser, ['branchId', 'branch_id']) || user?.branchId;
  const bootstrapTenantId = readText(bootstrapUser, ['tenantId', 'tenant_id']) || user?.tenantId;
  const bootstrapRole = readText(bootstrapUser, ['role']) || user?.role;
  const normalizedUserContext = (user || bootstrapUser)
    ? {
        tenantId: bootstrapTenantId,
        role: bootstrapRole ?? 'User',
        ...(bootstrapBranchId ? { branchId: bootstrapBranchId } : {}),
        ...(user?.branchIds ? { branchIds: user.branchIds } : {}),
      }
    : null;

  const permissionCandidates = [
    data.effectivePermissions,
    data.permissionPolicy,
    data.permissions,
    data.permissionResource,
  ];
  let permissions: NormalizedPermissions | null = null;
  for (const candidate of permissionCandidates) {
    if (!candidate) continue;
    const normalized = normalizePermissionsResponse(candidate, normalizedUserContext);
    if (normalized.loaded) {
      permissions = normalized;
      break;
    }
  }

  const rawAccess = data.access;
  const access = rawAccess && typeof rawAccess === 'object'
    ? normalizeSthaniyaBranchesPayload(rawAccess)
    : ('sthaniyaBranches' in data || 'allBranches' in data)
      ? normalizeSthaniyaBranchesPayload(data)
      : null;

  const rawBranches = Array.isArray(data.branches) ? data.branches : [];
  const hasCompleteBranchDetails = rawBranches.some((entry) => {
    const outer = asRecord(parseJsonIfString(entry));
    const inner = asRecord(parseJsonIfString(outer?.inner_content ?? outer?.innerContent)) ?? outer;
    if (!inner) return false;
    return (
      'allowManualReceiptAmountOverride' in inner
      || 'allow_manual_receipt_amount_override' in inner
      || 'billingEntityIds' in inner
      || 'address' in inner
      || 'phone' in inner
      || 'contactPerson' in inner
      || 'contact_person' in inner
    );
  });
  const branches = rawBranches
    .map(parseBootstrapBranch)
    .filter((branch): branch is BranchRecord => branch !== null);

  const rawBillingEntities = data.billingEntities ?? data.billing_entities;
  const hasBillingEntities = Array.isArray(rawBillingEntities);
  const billingEntities = hasBillingEntities
    ? rawBillingEntities
        .map(parseBootstrapBillingEntity)
        .filter((entity): entity is BillingEntityRecord => entity !== null)
    : [];

  const fiscalYears = normalizeBootstrapFiscalYears(data.fiscalYears ?? data.fiscal_years);
  const settingsResolved = asRecord(parseJsonIfString(data.settingsResolved ?? data.settings_resolved));
  const rawCapabilities = asRecord(parseJsonIfString(data.capabilities));
  const capabilities: BootstrapCapabilities = {
    vehicleReconciliationV2: readBooleanFlag(rawCapabilities, ['vehicleReconciliationV2', 'vehicle_reconciliation_v2']),
  };

  return {
    user: bootstrapUser,
    permissions,
    access,
    branches,
    hasCompleteBranchDetails,
    billingEntities,
    hasBillingEntities,
    fiscalYears,
    settingsResolved,
    capabilities,
  };
}

export function extractResolvedLogoUrl(
  settingsResolved: JsonRecord | null | undefined,
): string | undefined {
  const root = asRecord(parseJsonIfString(settingsResolved));
  if (!root) return undefined;
  const branding = asRecord(parseJsonIfString(root.branding));
  const candidate = (
    readText(root, ['logoUrl', 'logo_url', 'LogoUrl'])
    || readText(branding, ['logoUrl', 'logo_url', 'LogoUrl'])
  );
  if (!candidate || !isValidBillingEntityLogoUrl(candidate)) {
    return undefined;
  }
  const resolved = resolvePublicFileUrl(candidate);
  return resolved || undefined;
}

export async function fetchSessionBootstrap(
  signal?: AbortSignal,
  user?: Pick<User, 'tenantId' | 'role' | 'branchId' | 'branchIds'> | null,
): Promise<BootstrapPayload | null> {
  try {
    const payload = await apiClient.get<unknown>(endpoints.bootstrap, { signal });
    return normalizeBootstrapPayload(payload, user);
  } catch (error) {
    if (isApiError(error) && (error.status === 404 || error.status === 405 || error.status === 501)) {
      return null;
    }
    if (error instanceof Error && /Request failed \((?:404|405|501)\)/iu.test(error.message)) {
      return null;
    }
    throw error;
  }
}
