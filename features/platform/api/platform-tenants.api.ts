import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { asRecord, parseJsonIfString } from '@/lib/api/resource-utils';
import { slugifyTenantId } from '@/features/platform/utils/platform-access';

export interface OnboardSanghTenantInput {
  sanghBranch: string;
  organizationName: string;
  registrationNumber?: string;
  panNumber?: string;
  contactPerson?: string;
  email?: string;
  phoneNumber?: string;
  hotlineNumber?: string;
  website?: string;
  address?: string;
  initialBranchName: string;
  initialBranchCode?: string;
  seedDefaultPolicies?: boolean;
  adminName?: string;
  adminEmail?: string;
  adminPassword?: string;
}

export interface OnboardSanghTenantStep {
  key: 'billing-entity' | 'branch' | 'rbac-seed' | 'admin-user' | 'branch-access';
  label: string;
  ok: boolean;
  detail?: string;
}

export interface OnboardSanghTenantResult {
  sanghBranch: string;
  tenantSlug: string;
  entityId: number | string | null;
  branchId: number | string | null;
  adminUserId: number | string | null;
  steps: OnboardSanghTenantStep[];
}

export interface TqmsSyncResult {
  message: string;
  raw: Record<string, unknown>;
}

function toNumericOrStringId(raw: unknown): number | string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    return /^\d+$/u.test(trimmed) ? Number(trimmed) : trimmed;
  }
  return null;
}

function extractCreatedResourceId(payload: unknown): number | string | null {
  if (typeof payload === 'string') {
    const textMatch = payload.match(/id\s*[:=]\s*(\d+)/iu);
    if (textMatch?.[1]) {
      return Number(textMatch[1]);
    }
  }
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return null;
  const nested = asRecord(parseJsonIfString(root.data ?? root.Data ?? root.result ?? root.resource));
  for (const source of [root, nested]) {
    if (!source) continue;
    for (const key of ['id', 'Id', 'ID', 'resourceId', 'resource_id']) {
      const candidate = toNumericOrStringId(source[key]);
      if (candidate !== null) return candidate;
    }
  }
  return null;
}

function toHeaderSafeTenantId(sanghBranch: string): string {
  const trimmed = sanghBranch.trim();
  return /^[\x00-\xff]+$/u.test(trimmed) ? trimmed : slugifyTenantId(trimmed);
}

export async function onboardSanghTenant(
  input: OnboardSanghTenantInput,
): Promise<OnboardSanghTenantResult> {
  const sanghBranch = input.sanghBranch.trim();
  const organizationName = input.organizationName.trim() || sanghBranch;
  if (!sanghBranch) {
    throw new Error('Sangh branch / tenant identifier is required.');
  }

  const tenantHeaders = { 'X-Tenant-Id': toHeaderSafeTenantId(sanghBranch) };
  const tenantSlug = slugifyTenantId(sanghBranch);
  const steps: OnboardSanghTenantStep[] = [];

  const entityPayload = await apiClient.post<unknown>(
    endpoints.resources.billingEntity.create(),
    {
      resource_name: 'BillingEntityResource',
      sanghBranch,
      inner_content: {
        entity: organizationName,
        registrationNumber: input.registrationNumber?.trim() ?? '',
        panNumber: input.panNumber?.trim() ?? '',
        contactPerson: input.contactPerson?.trim() ?? '',
        email: input.email?.trim() ?? '',
        phoneNumber: input.phoneNumber?.trim() ?? '',
        hotlineNumber: input.hotlineNumber?.trim() ?? '',
        website: input.website?.trim() ?? '',
        address: input.address?.trim() ?? '',
        status: 'ACTIVE',
        isDefault: true,
        sanghBranch,
      },
      external_content: null,
    },
    { headers: tenantHeaders },
  );
  const entityId = extractCreatedResourceId(entityPayload);
  steps.push({
    key: 'billing-entity',
    label: 'BillingEntityResource registered',
    ok: true,
    detail: entityId !== null ? `ID: ${entityId}` : organizationName,
  });

  let branchId: number | string | null = null;
  const branchName = input.initialBranchName.trim() || 'Main Branch';
  try {
    const branchPayload = await apiClient.post<unknown>(
      endpoints.resources.branch.create(),
      {
        resource_name: 'BranchResource',
        sanghBranch,
        inner_content: {
          code: input.initialBranchCode?.trim() || '1',
          name: branchName,
          phone: input.phoneNumber?.trim() ?? '',
          status: 'ACTIVE',
          address: input.address?.trim() ?? '',
          sanghBranch,
          contactPerson: input.contactPerson?.trim() ?? '',
          billingEntityIds: entityId !== null ? [entityId] : [],
          allowManualReceiptAmountOverride: false,
        },
        external_content: null,
      },
      { headers: tenantHeaders },
    );
    branchId = extractCreatedResourceId(branchPayload);
    steps.push({
      key: 'branch',
      label: 'Initial BranchResource created',
      ok: true,
      detail: branchId !== null ? `${branchName} (ID: ${branchId})` : branchName,
    });
  } catch (error) {
    steps.push({
      key: 'branch',
      label: 'Initial BranchResource skipped/warning',
      ok: false,
      detail: error instanceof Error ? error.message : 'Unable to create initial branch.',
    });
  }

  if (input.seedDefaultPolicies !== false) {
    try {
      await apiClient.post<unknown>(
        endpoints.permissions.seedDefaults,
        {
          tenantId: tenantSlug,
          cashierBranchIds: typeof branchId === 'number' ? [branchId] : [],
        },
        { headers: tenantHeaders },
      );
      steps.push({
        key: 'rbac-seed',
        label: 'Default RBAC policies seeded',
        ok: true,
        detail: `tenantId: ${tenantSlug}`,
      });
    } catch (error) {
      steps.push({
        key: 'rbac-seed',
        label: 'Default RBAC policy seed warning',
        ok: false,
        detail: error instanceof Error ? error.message : 'Could not seed default policies.',
      });
    }
  }

  let adminUserId: number | string | null = null;
  const adminEmail = input.adminEmail?.trim() ?? '';
  const adminPassword = input.adminPassword?.trim() ?? '';
  if (adminEmail && adminPassword) {
    const adminName = input.adminName?.trim() || input.contactPerson?.trim() || `${organizationName} Admin`;
    try {
      const userPayload = await apiClient.post<unknown>(
        endpoints.resources.user.create(),
        {
          resource_name: 'UserResource',
          sanghBranch,
          inner_content: {
            name: adminName,
            email: adminEmail,
            password: adminPassword,
            role: 'Admin',
            status: 'Active',
            branchId: typeof branchId === 'number' ? branchId : 1,
            sanghBranch,
          },
          external_content: null,
        },
        { headers: tenantHeaders },
      );
      adminUserId = extractCreatedResourceId(userPayload);
      steps.push({
        key: 'admin-user',
        label: 'Tenant Admin account created',
        ok: true,
        detail: adminUserId !== null ? `${adminEmail} (ID: ${adminUserId})` : adminEmail,
      });

      if (adminUserId !== null) {
        try {
          await apiClient.post<unknown>(
            endpoints.access.userBranches(adminUserId),
            {
              mode: 'add',
              sthaniyaBranches: [sanghBranch],
              allBranches: false,
            },
            { headers: tenantHeaders },
          );
          steps.push({
            key: 'branch-access',
            label: 'Sthaniya branch access assigned',
            ok: true,
            detail: sanghBranch,
          });
        } catch (error) {
          steps.push({
            key: 'branch-access',
            label: 'Branch access assignment warning',
            ok: false,
            detail: error instanceof Error ? error.message : 'Could not bind sthaniyaBranches.',
          });
        }
      }
    } catch (error) {
      steps.push({
        key: 'admin-user',
        label: 'Tenant Admin creation warning',
        ok: false,
        detail: error instanceof Error ? error.message : 'Could not create admin user.',
      });
    }
  }

  return {
    sanghBranch,
    tenantSlug,
    entityId,
    branchId,
    adminUserId,
    steps,
  };
}

export async function triggerTqmsVehicleSync(): Promise<TqmsSyncResult> {
  const payload = await apiClient.get<unknown>(endpoints.tqms.syncVehicleTypes);
  const record = asRecord(parseJsonIfString(payload)) ?? {};
  const data = asRecord(parseJsonIfString(record.data ?? record.Data)) ?? record;
  const candidate = data.message ?? record.message ?? data.status ?? 'TQMS vehicle sync finished.';
  const message = typeof candidate === 'string' && candidate.trim()
    ? candidate.trim()
    : 'TQMS vehicle sync finished.';
  return { message, raw: record };
}
