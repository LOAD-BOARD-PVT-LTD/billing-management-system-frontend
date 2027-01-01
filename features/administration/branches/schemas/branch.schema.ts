import { z } from 'zod';
import { isApiError } from '@/lib/api/errors';
import { normalizePhoneInput, validatePhoneNumber } from '@/lib/validation/phone';
import { toEnglishDigits } from '@/utils/numbers';
import type { BranchFields, BranchRecord } from '../types/branch.types';

const branchContentSchema = z.object({
  name: z.string().trim().min(1),
  code: z.string().trim().min(1),
  address: z.string().trim(),
  phone: z.string().trim(),
  contactPerson: z.string().trim(),
  billingEntityIds: z.array(z.union([z.number(), z.string()])).default([]),
  allowManualReceiptAmountOverride: z.boolean().default(false),
  receiptStartNumber: z.number().int().min(1).default(1),
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

export function parseReceiptStartNumberInput(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 1 ? raw : undefined;
  }
  if (typeof raw === 'string') {
    const normalized = toEnglishDigits(raw).trim();
    if (!normalized || !/^\d+$/u.test(normalized)) return undefined;
    const parsed = Number.parseInt(normalized, 10);
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : undefined;
  }
  return undefined;
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function readOptionalText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function normalizeBillingEntityIds(raw: unknown): Array<number | string> {
  if (!Array.isArray(raw)) return [];
  const ids: Array<number | string> = [];
  for (const item of raw) {
    if (typeof item === 'number' && Number.isFinite(item)) {
      ids.push(item);
      continue;
    }
    if (typeof item === 'string' && item.trim()) {
      ids.push(item.trim());
      continue;
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const nestedId = (item as Record<string, unknown>).id;
      if (typeof nestedId === 'number' && Number.isFinite(nestedId)) {
        ids.push(nestedId);
      } else if (typeof nestedId === 'string' && nestedId.trim()) {
        ids.push(nestedId.trim());
      }
    }
  }
  return ids;
}

function normalizeBranchReadContent(raw: unknown): unknown {
  const parsed = parseJson(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed;
  const record = parsed as Record<string, unknown>;
  const rawCode = readOptionalText(
    record.code ?? record.BranchCode ?? record.branchCode ?? record.branch_code,
  );
  const rawName = readOptionalText(
    record.name
    ?? record.branchName
    ?? record.BranchName
    ?? record.branch_name
    ?? record.title
    ?? record.label,
  );
  const name = rawName || rawCode;
  const code = rawCode || rawName;
  const statusRaw = readOptionalText(record.status).toUpperCase();
  const isInactive =
    statusRaw === 'INACTIVE'
    || statusRaw === 'DISABLED'
    || record.isActive === false
    || record.is_active === false;
  return {
    name,
    code,
    address: readOptionalText(record.address),
    phone: readOptionalText(record.phone),
    contactPerson: readOptionalText(record.contactPerson ?? record.contact_person),
    billingEntityIds: normalizeBillingEntityIds(
      record.billingEntityIds ?? record.billing_entity_ids,
    ),
    allowManualReceiptAmountOverride: Boolean(
      record.allowManualReceiptAmountOverride ?? record.allow_manual_receipt_amount_override,
    ),
    receiptStartNumber: parseReceiptStartNumberInput(
      record.receiptStartNumber
      ?? record.receipt_start_number
      ?? record.startingReceiptNumber
      ?? record.starting_receipt_number
      ?? record.startReceiptNumber,
    ) ?? 1,
    status: isInactive ? 'INACTIVE' : 'ACTIVE',
  };
}

function normalizeBranchResource(raw: unknown): unknown {
  const parsed = parseJson(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed;
  const outer = parsed as Record<string, unknown>;
  const hasInner = 'inner_content' in outer || 'innerContent' in outer;
  const innerRaw = hasInner ? parseJson(outer.inner_content ?? outer.innerContent) : outer;
  const innerObj = innerRaw && typeof innerRaw === 'object' && !Array.isArray(innerRaw)
    ? (innerRaw as Record<string, unknown>)
    : null;
  const id = outer.id ?? outer.ID ?? outer.resource_id ?? innerObj?.id ?? innerObj?.ID;
  return {
    id,
    resource_name: outer.resource_name === 'BranchResource' ? 'BranchResource' : undefined,
    inner_content: innerRaw,
    external_content: outer.external_content ?? null,
  };
}

const branchResourceSchema = z.object({
  id: z.union([z.number(), z.string().trim().min(1)]),
  resource_name: z.literal('BranchResource').optional(),
  inner_content: z.preprocess(normalizeBranchReadContent, branchContentSchema),
  external_content: z.unknown().nullable().optional(),
});

export function toBranchRequest(fields: BranchFields, id?: string) {
  const request = {
    resource_name: 'BranchResource' as const,
    inner_content: {
      name: fields.name.trim(),
      code: fields.code.trim(),
      address: fields.address.trim(),
      phone: normalizePhoneInput(fields.phone),
      contactPerson: fields.contactPerson.trim(),
      billingEntityIds: fields.billingEntityIds.map((id) => /^\d+$/u.test(id) ? Number(id) : id),
      allowManualReceiptAmountOverride: fields.allowManualReceiptAmountOverride,
      receiptStartNumber: fields.receiptStartNumber !== undefined ? fields.receiptStartNumber : 1,
      status: fields.status,
    },
    external_content: null,
  };

  if (id === undefined) return request;

  return {
    id: /^\d+$/u.test(id) ? Number(id) : id,
    ...request,
  };
}

export function parseBranch(value: unknown): BranchRecord {
  const result = branchResourceSchema.safeParse(normalizeBranchResource(value));
  if (!result.success) {
    const issue = result.error.issues[0];
    const details = issue
      ? `${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`
      : 'Invalid response format';
    throw new Error(`Could not read branch: ${details}`);
  }

  const { inner_content: content } = result.data;
  return {
    id: String(result.data.id),
    name: content.name,
    code: content.code,
    address: content.address,
    phone: content.phone,
    contactPerson: content.contactPerson,
    billingEntityIds: content.billingEntityIds.map(String),
    allowManualReceiptAmountOverride: content.allowManualReceiptAmountOverride,
    receiptStartNumber: content.receiptStartNumber,
    status: content.status,
  };
}

function resourceList(value: unknown): unknown[] {
  const parsed = parseJson(value);
  if (parsed !== value) return resourceList(parsed);
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Could not read branches: expected a list response.');
  }
  const record = parsed as Record<string, unknown>;
  if (record.resource_name === 'BranchResource' && ('inner_content' in record || 'innerContent' in record)) {
    return [record];
  }
  if ('id' in record && ('name' in record || 'code' in record)) {
    return [record];
  }

  for (const key of ['data', 'items', 'results', 'branches', 'rows', 'resources']) {
    const nested = record[key];
    if (Array.isArray(nested) || (nested && typeof nested === 'object') || typeof nested === 'string') {
      return resourceList(nested);
    }
  }
  throw new Error('Could not read branches: expected a list response.');
}

function compareBranchIds(leftId: string, rightId: string): number {
  const leftNumeric = /^\d+$/u.test(leftId);
  const rightNumeric = /^\d+$/u.test(rightId);
  if (leftNumeric && rightNumeric) {
    return Number(leftId) - Number(rightId);
  }
  return leftId.localeCompare(rightId, undefined, { numeric: true });
}

export function parseBranchList(value: unknown): BranchRecord[] {
  const parsedById = new Map<string, BranchRecord>();
  for (const row of resourceList(value)) {
    try {
      const branch = parseBranch(row);
      if (!parsedById.has(branch.id)) {
        parsedById.set(branch.id, branch);
      }
    } catch {
      // Skip malformed/empty historical rows so valid branches still load cleanly.
    }
  }
  return Array.from(parsedById.values()).sort((left, right) => compareBranchIds(left.id, right.id));
}

export const DUPLICATE_BRANCH_CODE_ERROR =
  'यो शाखा कोड पहिले नै प्रयोग भइसकेको छ। कृपया फरक शाखा कोड राख्नुहोस्।';

export const DUPLICATE_BRANCH_NAME_ERROR =
  'यो शाखाको नाम पहिले नै दर्ता भइसकेको छ। कृपया फरक शाखाको नाम राख्नुहोस्।';

export const DUPLICATE_BRANCH_ERROR =
  'यो शाखाको नाम वा कोड पहिले नै दर्ता भइसकेको छ। कृपया फरक विवरण राख्नुहोस्।';

export function normalizeBranchCode(code: string): string {
  return toEnglishDigits(code).trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

export function normalizeBranchName(name: string): string {
  return toEnglishDigits(name).trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

export function findDuplicateBranchByCode<T extends Pick<BranchRecord, 'id' | 'code'>>(
  code: string,
  existingBranches: readonly T[],
  excludeId?: string,
): T | null {
  const normalizedTarget = normalizeBranchCode(code);
  if (!normalizedTarget) return null;

  return (
    existingBranches.find(
      (record) =>
        (!excludeId || record.id !== excludeId)
        && normalizeBranchCode(record.code) === normalizedTarget,
    ) ?? null
  );
}

export function findDuplicateBranchByName<T extends Pick<BranchRecord, 'id' | 'name'>>(
  name: string,
  existingBranches: readonly T[],
  excludeId?: string,
): T | null {
  const normalizedTarget = normalizeBranchName(name);
  if (!normalizedTarget) return null;

  return (
    existingBranches.find(
      (record) =>
        (!excludeId || record.id !== excludeId)
        && normalizeBranchName(record.name) === normalizedTarget,
    ) ?? null
  );
}

export type BranchValidationIssue = {
  field?: 'name' | 'code' | 'phone' | 'billingEntityIds' | 'receiptStartNumber';
  code?: string;
  message: string;
};

export function validateBranch(
  fields: BranchFields,
  options?: {
    existingBranches?: readonly Pick<BranchRecord, 'id' | 'name' | 'code'>[];
    excludeId?: string;
    requireBillingEntity?: boolean;
  },
): BranchValidationIssue | null {
  if (!fields.name.trim() || !fields.code.trim()) {
    return { message: 'शाखाको नाम र कोड आवश्यक छ।' };
  }

  const phoneError = validatePhoneNumber(fields.phone, { required: false });
  if (phoneError) {
    return {
      field: 'phone',
      code: 'INVALID_PHONE',
      message: phoneError,
    };
  }

  if (
    fields.receiptStartNumber !== undefined
    && (!Number.isInteger(fields.receiptStartNumber) || fields.receiptStartNumber < 1)
  ) {
    return {
      field: 'receiptStartNumber',
      code: 'INVALID_RECEIPT_START_NUMBER',
      message: 'सुरु रसिद नम्बर १ वा सोभन्दा बढी पूर्ण संख्या हुनुपर्छ।',
    };
  }

  if (options?.requireBillingEntity && fields.billingEntityIds.length === 0) {
    return {
      field: 'billingEntityIds',
      code: 'BILLING_ENTITY_REQUIRED',
      message: 'कम्तीमा एउटा सक्रिय बिलिङ इकाइ छान्नुहोस्।',
    };
  }

  if (options?.existingBranches) {
    if (findDuplicateBranchByCode(fields.code, options.existingBranches, options.excludeId)) {
      return {
        field: 'code',
        code: 'DUPLICATE_BRANCH_CODE',
        message: DUPLICATE_BRANCH_CODE_ERROR,
      };
    }

    if (findDuplicateBranchByName(fields.name, options.existingBranches, options.excludeId)) {
      return {
        field: 'name',
        code: 'DUPLICATE_BRANCH_NAME',
        message: DUPLICATE_BRANCH_NAME_ERROR,
      };
    }
  }

  return null;
}

export type ParsedBranchMutationError = {
  field?: 'name' | 'code' | 'phone' | 'receiptStartNumber';
  code?: string;
  status?: number;
  message: string;
};

function asObjectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readStringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function extractNestedErrorCode(payload: unknown): string | undefined {
  const root = asObjectRecord(payload);
  if (!root) return undefined;

  const detailObj = asObjectRecord(root.detail);
  const errorObj = asObjectRecord(root.error);

  return (
    readStringValue(root.code)
    ?? readStringValue(root.error_code)
    ?? readStringValue(root.errorCode)
    ?? readStringValue(detailObj?.code)
    ?? readStringValue(detailObj?.error_code)
    ?? readStringValue(detailObj?.errorCode)
    ?? readStringValue(errorObj?.code)
    ?? readStringValue(errorObj?.error_code)
    ?? readStringValue(errorObj?.errorCode)
  );
}

function extractNestedErrorMessage(payload: unknown): string | undefined {
  const root = asObjectRecord(payload);
  if (!root) return undefined;

  const detailObj = asObjectRecord(root.detail);
  const errorObj = asObjectRecord(root.error);

  return (
    readStringValue(errorObj?.message)
    ?? readStringValue(errorObj?.detail)
    ?? readStringValue(detailObj?.message)
    ?? readStringValue(detailObj?.detail)
    ?? readStringValue(root.detail)
    ?? readStringValue(root.message)
    ?? readStringValue(root.error)
  );
}

function stripRequestPrefix(message: string): string {
  return message.replace(/^Request failed \(\d+\):\s*/iu, '').trim();
}

export function parseBranchMutationError(error: unknown): ParsedBranchMutationError {
  const status = isApiError(error) ? error.status : undefined;
  const payload = isApiError(error) ? error.payload : undefined;
  const code = (isApiError(error) ? readStringValue(error.code) : undefined) ?? extractNestedErrorCode(payload);
  const rawFromError = isApiError(error)
    ? (extractNestedErrorMessage(payload) ?? readStringValue(error.detail) ?? error.message)
    : error instanceof Error
      ? error.message
      : '';
  const rawMessage = stripRequestPrefix(rawFromError);
  const combined = `${code ?? ''} ${rawMessage}`.toLowerCase();

  const suffix = code
    ? ` (${code})`
    : status
      ? ` (HTTP ${status})`
      : '';

  const appendSuffix = (base: string) => (
    suffix && !base.includes(code ?? `HTTP ${status}`) ? `${base}${suffix}` : base
  );

  const isDuplicateSignal =
    status === 409
    || /duplicate|already\s*exists|unique|conflict|exists|पहिले नै/iu.test(combined);

  const mentionsCode =
    /duplicate_branch_code|branch_code_exists|inner_content\.code|branch[_\s-]?code|\bcode\b/iu.test(combined);
  const mentionsName =
    /duplicate_branch_name|branch_name_exists|inner_content\.name|branch[_\s-]?name|\bname\b/iu.test(combined);

  if (
    /duplicate_branch_code|branch_code_exists/iu.test(combined)
    || (isDuplicateSignal && mentionsCode && !mentionsName)
  ) {
    return {
      field: 'code',
      code,
      status,
      message: appendSuffix(DUPLICATE_BRANCH_CODE_ERROR),
    };
  }

  if (
    /duplicate_branch_name|branch_name_exists/iu.test(combined)
    || (isDuplicateSignal && mentionsName && !mentionsCode)
  ) {
    return {
      field: 'name',
      code,
      status,
      message: appendSuffix(DUPLICATE_BRANCH_NAME_ERROR),
    };
  }

  if (isDuplicateSignal) {
    return {
      code,
      status,
      message: appendSuffix(DUPLICATE_BRANCH_ERROR),
    };
  }

  const baseMessage = rawMessage || 'शाखा सुरक्षित गर्न सकिएन।';
  return {
    code,
    status,
    message: appendSuffix(baseMessage),
  };
}
