import { z } from 'zod';

import { toEnglishDigits } from '@/utils/numbers';
import {
  INVALID_HOTLINE_NUMBER_ERROR_EN,
  INVALID_PHONE_NUMBER_ERROR_EN,
  isValidPhoneNumber,
  normalizePhoneInput,
} from '@/lib/validation/phone';
import type { BillingEntityFields, BillingEntityRecord } from '../types/billing-entity.types';

export const INVALID_BILLING_ENTITY_EMAIL_ERROR = 'Enter a valid email address and domain (e.g. name@gmail.com).';
export const INVALID_BILLING_ENTITY_LOGO_URL_ERROR = 'Enter a valid logo URL starting with / or https:// (or http://).';

const SAFE_LOGO_URL_PATTERN = /^(?:\/(?!\/)|https?:\/\/)/iu;

export function isValidBillingEntityLogoUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/[\u0000-\u001f"'<>]/u.test(trimmed)) return false;
  return SAFE_LOGO_URL_PATTERN.test(trimmed);
}

const TYPO_EMAIL_DOMAINS = new Set([
  'gmaill.com',
  'gmial.com',
  'gmal.com',
  'gamil.com',
  'gnail.com',
  'gmail.con',
  'gmail.co',
  'gmaul.com',
  'yaho.com',
  'yahooo.com',
  'yahho.com',
  'yhaoo.com',
  'hotmial.com',
  'hotmal.com',
  'hotmai.com',
  'outlok.com',
  'outllok.com',
]);

const EMAIL_BASIC_SCHEMA = z.string().trim().email();

export function isValidBillingEntityEmail(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || !EMAIL_BASIC_SCHEMA.safeParse(trimmed).success) {
    return false;
  }
  const atIndex = trimmed.lastIndexOf('@');
  if (atIndex <= 0) return false;
  const domain = trimmed.slice(atIndex + 1).toLowerCase();
  if (!domain || domain.includes('..') || TYPO_EMAIL_DOMAINS.has(domain)) {
    return false;
  }
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  const tld = labels[labels.length - 1] ?? '';
  if (!/^[a-z]{2,}$/u.test(tld)) return false;
  return labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label));
}

const billingEntityFieldsSchema = z.object({
  Entity: z.string().trim().min(1, 'Entity name is required.'),
  'Registration Number': z.string().trim().min(1, 'Registration number is required.'),
  'PAN number': z.string().trim().min(1, 'PAN number is required.'),
  'Contact Person': z.string().trim().min(1, 'Contact person is required.'),
  Email: z
    .string()
    .trim()
    .refine((value) => isValidBillingEntityEmail(value), INVALID_BILLING_ENTITY_EMAIL_ERROR),
  'Phone Number': z
    .string()
    .trim()
    .min(1, 'Phone number is required.')
    .refine((value) => isValidPhoneNumber(value), INVALID_PHONE_NUMBER_ERROR_EN),
  'Hotline Number': z
    .string()
    .trim()
    .refine((value) => !value || isValidPhoneNumber(value, { allowHotline: true }), INVALID_HOTLINE_NUMBER_ERROR_EN),
  Website: z.string().trim(),
  logoUrl: z
    .string()
    .trim()
    .optional()
    .default('')
    .refine((value) => isValidBillingEntityLogoUrl(value), INVALID_BILLING_ENTITY_LOGO_URL_ERROR),
  sanghBranch: z.string().trim().optional(),
  Address: z.string().trim().min(1, 'Address is required.'),
  Status: z.enum(['ACTIVE', 'INACTIVE']),
  Default: z.preprocess((value) => {
    if (value === true || value === 1 || value === 'true') return true;
    if (value === false || value === 0 || value === 'false') return false;
    return false;
  }, z.boolean()).default(false),
  isDefault: z.preprocess((value) => value === true || value === 1 || value === 'true', z.boolean()).optional(),
  is_default: z.preprocess((value) => value === true || value === 1 || value === 'true', z.boolean()).optional(),
  default: z.preprocess((value) => value === true || value === 1 || value === 'true', z.boolean()).optional(),
});

function parseSerializedJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;

  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function readOptionalString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function readBooleanFlag(value: unknown): boolean {
  return value === true || value === 1 || value === 'true';
}

function normalizeBillingEntityReadContent(raw: unknown): unknown {
  const parsed = parseSerializedJson(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed;
  const record = parsed as Record<string, unknown>;
  const entityName = readOptionalString(
    record.Entity ?? record.entity ?? record.name ?? record.organizationName,
  );
  const statusRaw = readOptionalString(record.Status ?? record.status).toUpperCase();
  const isDefault = readBooleanFlag(record.Default)
    || readBooleanFlag(record.isDefault)
    || readBooleanFlag(record.is_default)
    || readBooleanFlag(record.default);

  return {
    Entity: entityName,
    'Registration Number': readOptionalString(record['Registration Number'] ?? record.registrationNumber ?? record.registration_number),
    'PAN number': readOptionalString(record['PAN number'] ?? record.panNumber ?? record.pan_number),
    'Contact Person': readOptionalString(record['Contact Person'] ?? record.contactPerson ?? record.contact_person),
    Email: readOptionalString(record.Email ?? record.email),
    'Phone Number': readOptionalString(record['Phone Number'] ?? record.phoneNumber ?? record.phone_number ?? record.phone),
    'Hotline Number': readOptionalString(record['Hotline Number'] ?? record.hotlineNumber ?? record.hotline_number),
    Website: readOptionalString(record.Website ?? record.website),
    logoUrl: readOptionalString(record.logoUrl ?? record.logo_url ?? record.LogoUrl ?? record.logo),
    sanghBranch: readOptionalString(record.sanghBranch ?? record.SanghBranch ?? record.sangh_branch),
    Address: readOptionalString(record.Address ?? record.address),
    Status: statusRaw === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    Default: isDefault,
    isDefault,
    is_default: isDefault,
    default: isDefault,
  };
}

const billingEntityReadFieldsSchema = z.object({
  Entity: z.string().trim().min(1, 'Entity name is required.'),
  'Registration Number': z.string().trim(),
  'PAN number': z.string().trim(),
  'Contact Person': z.string().trim(),
  Email: z.string().trim(),
  'Phone Number': z.string().trim(),
  'Hotline Number': z.string().trim(),
  Website: z.string().trim(),
  logoUrl: z.string().trim().optional().default(''),
  sanghBranch: z.string().trim().optional(),
  Address: z.string().trim(),
  Status: z.enum(['ACTIVE', 'INACTIVE']),
  Default: z.boolean().default(false),
  isDefault: z.boolean().optional(),
  is_default: z.boolean().optional(),
  default: z.boolean().optional(),
});

const billingEntityResourceSchema = z.object({
  id: z.union([z.number(), z.string().trim().min(1)]),
  resource_name: z.literal('BillingEntityResource').optional(),
  sanghBranch: z.string().trim().optional(),
  SanghBranch: z.string().trim().optional(),
  inner_content: z.preprocess(normalizeBillingEntityReadContent, billingEntityReadFieldsSchema),
  external_content: z.unknown().nullable().optional(),
});

export const billingEntityFormSchema = billingEntityFieldsSchema;

export function toBillingEntityRequest(fields: BillingEntityFields, id?: string) {
  const sanghBranch = fields.sanghBranch?.trim();
  const parsed = billingEntityFormSchema.parse({
    Entity: fields.entity,
    'Registration Number': fields.registrationNumber,
    'PAN number': fields.panNumber,
    'Contact Person': fields.contactPerson,
    Email: fields.email,
    'Phone Number': normalizePhoneInput(fields.phoneNumber),
    'Hotline Number': normalizePhoneInput(fields.hotlineNumber),
    Website: fields.website,
    logoUrl: (fields.logoUrl ?? '').trim(),
    ...(sanghBranch ? { sanghBranch } : {}),
    Address: fields.address,
    Status: fields.status,
    Default: fields.isDefault,
  });

  const request = {
    resource_name: 'BillingEntityResource' as const,
    inner_content: parsed,
    external_content: null,
  };

  if (id === undefined) return request;

  const normalizedId = /^\d+$/u.test(id) ? Number(id) : id;
  return {
    id: normalizedId,
    ...request,
  };
}

export function parseBillingEntity(value: unknown): BillingEntityRecord {
  const result = billingEntityResourceSchema.safeParse(parseSerializedJson(value));
  if (!result.success) {
    const issue = result.error.issues[0];
    const details = issue
      ? `${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`
      : 'Invalid response format';
    throw new Error(`Could not read billing entity: ${details}`);
  }

  const { inner_content: content } = result.data;
  const sanghBranch = (
    content.sanghBranch?.trim()
    || result.data.sanghBranch?.trim()
    || result.data.SanghBranch?.trim()
    || ''
  );
  return {
    id: String(result.data.id),
    entity: content.Entity,
    registrationNumber: content['Registration Number'],
    panNumber: content['PAN number'],
    contactPerson: content['Contact Person'],
    email: content.Email,
    phoneNumber: content['Phone Number'],
    hotlineNumber: content['Hotline Number'],
    website: content.Website,
    ...(content.logoUrl && isValidBillingEntityLogoUrl(content.logoUrl) ? { logoUrl: content.logoUrl } : {}),
    ...(sanghBranch ? { sanghBranch } : {}),
    address: content.Address,
    status: content.Status,
    isDefault: content.Default || content.isDefault === true || content.is_default === true || content.default === true,
  };
}

function getResourceList(value: unknown): unknown[] {
  const parsedValue = parseSerializedJson(value);
  if (parsedValue !== value) return getResourceList(parsedValue);
  value = parsedValue;

  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') {
    throw new Error('Could not read billing entities: expected a list response.');
  }

  const record = value as Record<string, unknown>;
  if (record.resource_name === 'BillingEntityResource' && 'inner_content' in record) {
    return [record];
  }

  for (const key of ['data', 'items', 'results']) {
    const nested = record[key];
    if (Array.isArray(nested)) return nested;
    if (typeof nested === 'string' || (nested && typeof nested === 'object')) return getResourceList(nested);
  }

  throw new Error('Could not read billing entities: expected a list response.');
}

export function parseBillingEntityList(value: unknown): BillingEntityRecord[] {
  const parsedList: BillingEntityRecord[] = [];
  for (const row of getResourceList(value)) {
    try {
      parsedList.push(parseBillingEntity(row));
    } catch {
      // Skip corrupt/empty rows so valid billing entities render cleanly.
    }
  }
  return parsedList;
}

export const DUPLICATE_BILLING_ENTITY_NAME_ERROR =
  'An entity with this name already exists. Please use a different entity name.';

export function normalizeBillingEntityName(name: string): string {
  return toEnglishDigits(name).trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

export function findDuplicateBillingEntityByName(
  entityName: string,
  existingEntities: readonly Pick<BillingEntityRecord, 'id' | 'entity'>[],
  excludeId?: string,
): Pick<BillingEntityRecord, 'id' | 'entity'> | null {
  const normalizedTarget = normalizeBillingEntityName(entityName);
  if (!normalizedTarget) return null;

  return (
    existingEntities.find(
      (record) =>
        (!excludeId || record.id !== excludeId)
        && normalizeBillingEntityName(record.entity) === normalizedTarget,
    ) ?? null
  );
}

export function validateBillingEntity(
  fields: BillingEntityFields,
  options?: {
    existingEntities?: readonly Pick<BillingEntityRecord, 'id' | 'entity'>[];
    excludeId?: string;
  },
): string | null {
  const result = billingEntityFormSchema.safeParse({
    Entity: fields.entity,
    'Registration Number': fields.registrationNumber,
    'PAN number': fields.panNumber,
    'Contact Person': fields.contactPerson,
    Email: fields.email,
    'Phone Number': normalizePhoneInput(fields.phoneNumber),
    'Hotline Number': normalizePhoneInput(fields.hotlineNumber),
    Website: fields.website,
    logoUrl: (fields.logoUrl ?? '').trim(),
    Address: fields.address,
    Status: fields.status,
    Default: fields.isDefault,
  });

  if (!result.success) {
    return result.error.issues[0]?.message ?? 'Check the billing entity details.';
  }

  if (options?.existingEntities && findDuplicateBillingEntityByName(fields.entity, options.existingEntities, options.excludeId)) {
    return DUPLICATE_BILLING_ENTITY_NAME_ERROR;
  }

  return null;
}
