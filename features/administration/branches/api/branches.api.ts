import { apiClient } from '@/lib/api/client';
import { ApiError, isNotFoundError } from '@/lib/api/errors';
import { endpoints } from '@/lib/api/endpoints';
import { fetchAllResourceRows } from '@/lib/api/stream-resource';
import { validatePhoneNumber } from '@/lib/validation/phone';
import {
  DUPLICATE_BRANCH_CODE_ERROR,
  DUPLICATE_BRANCH_NAME_ERROR,
  findDuplicateBranchByCode,
  findDuplicateBranchByName,
  normalizeBranchCode,
  normalizeBranchName,
  parseBranch,
  parseBranchList,
  toBranchRequest,
} from '../schemas/branch.schema';
import type { BranchFields, BranchRecord } from '../types/branch.types';

async function fetchExistingBranchesForCheck(): Promise<BranchRecord[]> {
  try {
    return await fetchBranches();
  } catch (error) {
    if (isNotFoundError(error)) {
      return [];
    }
    throw error;
  }
}

export async function fetchBranches(): Promise<BranchRecord[]> {
  const rows = await fetchAllResourceRows(endpoints.resources.branch);
  return parseBranchList(rows);
}

export async function createBranch(
  fields: BranchFields,
  existingBranches?: BranchRecord[],
): Promise<BranchRecord> {
  const phoneError = validatePhoneNumber(fields.phone, { required: false });
  if (phoneError) {
    throw new ApiError(phoneError, 400, phoneError, 'INVALID_PHONE');
  }

  const existing = existingBranches ?? (await fetchExistingBranchesForCheck());
  if (findDuplicateBranchByCode(fields.code, existing)) {
    throw new ApiError(DUPLICATE_BRANCH_CODE_ERROR, 409, DUPLICATE_BRANCH_CODE_ERROR, 'DUPLICATE_BRANCH_CODE');
  }
  if (findDuplicateBranchByName(fields.name, existing)) {
    throw new ApiError(DUPLICATE_BRANCH_NAME_ERROR, 409, DUPLICATE_BRANCH_NAME_ERROR, 'DUPLICATE_BRANCH_NAME');
  }

  const result = await apiClient.post<unknown>(endpoints.resources.branch.create(), toBranchRequest(fields));
  return parseBranch(result);
}

export async function updateBranch(
  id: string,
  fields: BranchFields,
  existingBranches?: BranchRecord[],
): Promise<void> {
  const phoneError = validatePhoneNumber(fields.phone, { required: false });
  if (phoneError) {
    throw new ApiError(phoneError, 400, phoneError, 'INVALID_PHONE');
  }

  const existing = existingBranches ?? (await fetchExistingBranchesForCheck());
  const current = existing.find((item) => item.id === id);
  const isCodeChanging = !current
    || normalizeBranchCode(current.code) !== normalizeBranchCode(fields.code);
  const isNameChanging = !current
    || normalizeBranchName(current.name) !== normalizeBranchName(fields.name);

  if (isCodeChanging && findDuplicateBranchByCode(fields.code, existing, id)) {
    throw new ApiError(DUPLICATE_BRANCH_CODE_ERROR, 409, DUPLICATE_BRANCH_CODE_ERROR, 'DUPLICATE_BRANCH_CODE');
  }
  if (isNameChanging && findDuplicateBranchByName(fields.name, existing, id)) {
    throw new ApiError(DUPLICATE_BRANCH_NAME_ERROR, 409, DUPLICATE_BRANCH_NAME_ERROR, 'DUPLICATE_BRANCH_NAME');
  }

  await apiClient.put<void>(
    endpoints.resources.branch.update(id),
    toBranchRequest(fields, id),
  );
}
