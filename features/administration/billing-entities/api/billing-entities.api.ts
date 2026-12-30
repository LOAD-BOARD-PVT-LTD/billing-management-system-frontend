import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { resolveTenantHeaderValue } from '@/lib/api/request-context';
import { fetchAllResourceRows } from '@/lib/api/stream-resource';
import {
  DUPLICATE_BILLING_ENTITY_NAME_ERROR,
  findDuplicateBillingEntityByName,
  normalizeBillingEntityName,
  parseBillingEntity,
  parseBillingEntityList,
  toBillingEntityRequest,
} from '../schemas/billing-entity.schema';
import type { BillingEntityFields, BillingEntityRecord } from '../types/billing-entity.types';

function isMissingBillingEntitiesError(error: unknown): boolean {
  return error instanceof Error
    && /Request failed \(404\).*No resources found/iu.test(error.message);
}

async function fetchExistingBillingEntitiesForCheck(): Promise<BillingEntityRecord[]> {
  try {
    return await fetchBillingEntities();
  } catch (error) {
    if (isMissingBillingEntitiesError(error)) {
      return [];
    }
    throw error;
  }
}

export async function fetchBillingEntities(): Promise<BillingEntityRecord[]> {
  const rows = await fetchAllResourceRows(endpoints.resources.billingEntity);
  return parseBillingEntityList(rows);
}

function buildSanghHeaders(sanghBranch?: string): { headers: Record<string, string> } | undefined {
  const trimmed = sanghBranch?.trim() ?? '';
  if (!trimmed || trimmed.toLowerCase() === 'all') {
    return undefined;
  }
  const tenantHeader = resolveTenantHeaderValue({ sanghBranch: trimmed });
  return {
    headers: {
      'X-Sangh-Branch': trimmed,
      ...(tenantHeader ? { 'X-Tenant-Id': tenantHeader } : {}),
    },
  };
}

export async function createBillingEntity(
  fields: BillingEntityFields,
  existingEntities?: BillingEntityRecord[],
): Promise<BillingEntityRecord> {
  const existing = existingEntities ?? (await fetchExistingBillingEntitiesForCheck());
  if (findDuplicateBillingEntityByName(fields.entity, existing)) {
    throw new Error(DUPLICATE_BILLING_ENTITY_NAME_ERROR);
  }

  const sanghBranch = fields.sanghBranch?.trim();
  const payload = await apiClient.post<unknown>(
    endpoints.resources.billingEntity.create(),
    toBillingEntityRequest({
      ...fields,
      ...(sanghBranch && sanghBranch.toLowerCase() !== 'all' ? { sanghBranch } : {}),
    }),
    buildSanghHeaders(sanghBranch),
  );
  return parseBillingEntity(payload);
}

export async function updateBillingEntity(
  id: string,
  fields: BillingEntityFields,
  existingEntities?: BillingEntityRecord[],
): Promise<void> {
  const existing = existingEntities ?? (await fetchExistingBillingEntitiesForCheck());
  const current = existing.find((item) => item.id === id);
  const isNameChanging = !current
    || normalizeBillingEntityName(current.entity) !== normalizeBillingEntityName(fields.entity);

  if (isNameChanging && findDuplicateBillingEntityByName(fields.entity, existing, id)) {
    throw new Error(DUPLICATE_BILLING_ENTITY_NAME_ERROR);
  }

  const effectiveSanghBranch = (
    fields.sanghBranch?.trim()
    || current?.sanghBranch?.trim()
    || ''
  );
  const nextFields: BillingEntityFields = {
    ...fields,
    ...(effectiveSanghBranch && effectiveSanghBranch.toLowerCase() !== 'all'
      ? { sanghBranch: effectiveSanghBranch }
      : {}),
  };

  await apiClient.put<void>(
    endpoints.resources.billingEntity.update(id),
    toBillingEntityRequest(nextFields, id),
    buildSanghHeaders(effectiveSanghBranch),
  );
}
