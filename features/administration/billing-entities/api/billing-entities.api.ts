import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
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

export async function createBillingEntity(
  fields: BillingEntityFields,
  existingEntities?: BillingEntityRecord[],
): Promise<BillingEntityRecord> {
  const existing = existingEntities ?? (await fetchExistingBillingEntitiesForCheck());
  if (findDuplicateBillingEntityByName(fields.entity, existing)) {
    throw new Error(DUPLICATE_BILLING_ENTITY_NAME_ERROR);
  }

  const payload = await apiClient.post<unknown>(
    endpoints.resources.billingEntity.create(),
    toBillingEntityRequest(fields),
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

  await apiClient.put<void>(
    endpoints.resources.billingEntity.update(id),
    toBillingEntityRequest(fields, id),
  );
}
