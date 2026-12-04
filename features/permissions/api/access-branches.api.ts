import { apiClient } from '@/lib/api/client';
import { endpoints, type ResourceId } from '@/lib/api/endpoints';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';

export interface SelectableSthaniyaBranches {
  sthaniyaBranches: string[];
  allBranches: boolean;
  canSelectAllBranches: boolean;
}

export interface UserSthaniyaBranchesUpdate {
  sthaniyaBranches: string[];
  allBranches?: boolean;
}

function readBranchList(record: JsonRecord | null): string[] {
  if (!record) return [];
  const raw = record.sthaniyaBranches
    ?? record.sthaniya_branches
    ?? record.branches
    ?? record.allowedBranches;
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(
    raw
      .map((entry) => {
        if (typeof entry === 'string' || typeof entry === 'number') {
          return String(entry).trim();
        }
        const nested = asRecord(entry);
        const label = nested?.name ?? nested?.branchName ?? nested?.code ?? nested?.id;
        return typeof label === 'string' || typeof label === 'number' ? String(label).trim() : '';
      })
      .filter(Boolean),
  ));
}

export function normalizeSthaniyaBranchesPayload(payload: unknown): SelectableSthaniyaBranches {
  const parsed = asRecord(parseJsonIfString(payload)) ?? {};
  const data = asRecord(parseJsonIfString(parsed.data ?? parsed.Data)) ?? parsed;

  return {
    sthaniyaBranches: readBranchList(data),
    allBranches: Boolean(data.allBranches ?? data.all_branches),
    canSelectAllBranches: Boolean(
      data.canSelectAllBranches
      ?? data.can_select_all_branches
      ?? data.allBranches
      ?? data.all_branches,
    ),
  };
}

export async function fetchSelectableSthaniyaBranches(
  signal?: AbortSignal,
): Promise<SelectableSthaniyaBranches> {
  const payload = await apiClient.get<unknown>(endpoints.access.branches, { signal });
  return normalizeSthaniyaBranchesPayload(payload);
}

export async function fetchUserSthaniyaBranches(
  userId: ResourceId,
  signal?: AbortSignal,
): Promise<SelectableSthaniyaBranches> {
  const payload = await apiClient.get<unknown>(endpoints.access.userBranches(userId), { signal });
  return normalizeSthaniyaBranchesPayload(payload);
}

export async function assignUserSthaniyaBranches(
  userId: ResourceId,
  update: UserSthaniyaBranchesUpdate,
): Promise<SelectableSthaniyaBranches> {
  const payload = await apiClient.post<unknown>(endpoints.access.userBranches(userId), {
    mode: 'add',
    sthaniyaBranches: update.sthaniyaBranches,
    allBranches: Boolean(update.allBranches),
  });
  return normalizeSthaniyaBranchesPayload(payload);
}

export async function replaceUserSthaniyaBranches(
  userId: ResourceId,
  update: UserSthaniyaBranchesUpdate,
): Promise<SelectableSthaniyaBranches> {
  const payload = await apiClient.put<unknown>(endpoints.access.userBranches(userId), {
    mode: 'replace',
    sthaniyaBranches: update.sthaniyaBranches,
    allBranches: Boolean(update.allBranches),
  });
  return normalizeSthaniyaBranchesPayload(payload);
}
