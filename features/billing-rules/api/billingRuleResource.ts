import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { fetchAllResourceRows } from '@/lib/api/stream-resource';
import { EMPTY_BILLING_RULE_CONFIG } from '@/features/billing-rules/model/defaults';
import type { BillingRule, BillingRuleConfig, FeeHead, FiscalYear, Frequency, Period, Scope, Validity } from '@/features/billing-rules/model/types';
import { sortFeeHeadsByDisplayOrder } from '@/features/billing-rules/utils/fee-head-order';
import { getPeriodForFrequency, getValidityForFrequency } from '@/features/billing-rules/utils/rule-period-policy';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import { parseStoredFileReference, toStoredFileReference } from '@/shared/files';
import { formatNepaliFiscalYearLabel } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

export function canonicalizeFiscalYearLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace(/[०-९]/gu, (digit) => String('०१२३४५६७८९'.indexOf(digit)));
  const match = /^(\d{4})\s*[/\-]\s*(\d{2,4})$/u.exec(normalized);
  if (!match) return null;
  const startYear = Number.parseInt(match[1], 10);
  const trailingRaw = match[2];
  const expectedTwoDigit = (startYear + 1) % 100;
  if (trailingRaw.length === 2) {
    if (Number.parseInt(trailingRaw, 10) !== expectedTwoDigit) return null;
  } else if (trailingRaw.length === 4) {
    if (Number.parseInt(trailingRaw, 10) !== startYear + 1) return null;
  } else {
    return null;
  }
  return formatNepaliFiscalYearLabel(startYear);
}

export interface BillingRuleResourceDocument {
  resourceId: string | null;
  config: BillingRuleConfig;
}

type ResourceRecord = Record<string, unknown>;

function asRecord(value: unknown): ResourceRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as ResourceRecord
    : null;
}

function parseSerializedJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;

  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function idString(value: unknown): string | null {
  value = parseSerializedJson(value);
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  const record = asRecord(value);
  if (!record) return null;
  const id = Object.entries(record).find(([key]) =>
    ['id', '_id', 'resourceid', 'resource_id'].includes(key.toLowerCase()),
  )?.[1];
  return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
}

function resourceId(value: unknown): string | null {
  value = parseSerializedJson(value);
  if (Array.isArray(value)) return value[0] ? resourceId(value[0]) : null;
  const root = asRecord(value);
  if (!root) return null;
  const directId = idString(
    root.id
    ?? root.Id
    ?? root.ID
    ?? root.resource_id
    ?? root.ResourceId
    ?? root.ResourceID
    ?? root.resourceId,
  );
  if (directId) return directId;
  for (const key of ['data', 'Data', 'result', 'Result', 'resource', 'Resource', 'record', 'Record']) {
    if (root[key] !== undefined) {
      const nestedId = resourceId(root[key]);
      if (nestedId) return nestedId;
    }
  }
  return null;
}

function normalizeFeeHead(value: unknown, fallbackId?: unknown, fallbackFiscalYear?: unknown): FeeHead | null {
  const record = asRecord(parseSerializedJson(value));
  const id = idString(record?.id ?? fallbackId);
  if (!id) return null;
  const rawFiscalYear = idString(
    record?.fiscalYear
    ?? record?.fiscal_year
    ?? record?.['fiscalYearId']
    ?? record?.['fiscal_year_id']
    ?? fallbackFiscalYear,
  );
  const fiscalYear = rawFiscalYear
    ? canonicalizeFiscalYearLabel(rawFiscalYear) ?? rawFiscalYear
    : null;
  return {
    id,
    code: typeof record?.code === 'string' ? record.code : id,
    displayOrder: Number.isInteger(record?.displayOrder ?? record?.display_order)
      ? Number(record?.displayOrder ?? record?.display_order)
      : undefined,
    fiscalYear,
    name: typeof record?.name === 'string' ? record.name : id,
    status: record?.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  };
}

function normalizeFiscalYear(value: unknown, fallbackId?: unknown): FiscalYear | null {
  const parsedValue = parseSerializedJson(value);
  const record = asRecord(parsedValue);
  const rawId = idString(record?.id ?? (record ? undefined : parsedValue) ?? fallbackId);
  if (!rawId) return null;
  const canonicalLabel = canonicalizeFiscalYearLabel(
    typeof record?.code === 'string'
      ? record.code
      : typeof record?.name === 'string'
        ? record.name
        : (!record ? rawId : undefined),
  );
  return {
    id: !record && canonicalLabel ? canonicalLabel : rawId,
    code: typeof record?.code === 'string' ? record.code : (canonicalLabel ?? undefined),
    isDefault: record?.isDefault === true || record?.is_default === true,
    name: typeof record?.name === 'string' ? record.name : (canonicalLabel ?? rawId),
    startDate: typeof record?.startDate === 'string' ? record.startDate : '',
    endDate: typeof record?.endDate === 'string' ? record.endDate : '',
    status: record?.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  };
}

function normalizeScope(value: unknown): Scope | null {
  if (value === 'COMMON') return 'COMMON';
  if (value === 'VEHICLE_TYPE' || value === 'VEHICLE_CATEGORY') return 'VEHICLE_TYPE';
  return null;
}

function normalizePeriod(value: unknown, frequency: Frequency): Period | null | undefined {
  if (value === 'MONTH') return 'MONTH';
  if (value === 'FISCAL_YEAR' || value === 'YEAR') return 'FISCAL_YEAR';
  if ((value === null || value === undefined) && frequency === 'ONE_TIME') return null;
  return undefined;
}

function normalizeValidity(value: unknown): Validity | null {
  if (value === 'SAME_DAY') return 'SAME_DAY';
  if (value === 'END_OF_MONTH') return 'END_OF_MONTH';
  if (value === 'END_OF_FISCAL_YEAR' || value === 'FISCAL_YEAR') return 'END_OF_FISCAL_YEAR';
  return null;
}

function normalizeCategoryNameKey(value: string): string {
  return value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

function isValidBillingRuleDocument(document: BillingRuleResourceDocument): boolean {
  return (
    document.config.rules.length >= 1
    || (document.config.rules.length === 0 && document.config.feeHeads.length === 1 && document.config.fiscalYears.length === 0)
    || (document.config.rules.length === 0 && document.config.feeHeads.length === 0 && document.config.fiscalYears.length === 1)
  );
}

export function resolveBillingRuleVehicleCategories(
  config: BillingRuleConfig,
  vehicleCategories: readonly Pick<VehicleTypeRecord, 'id' | 'category'>[],
): BillingRuleConfig {
  if (vehicleCategories.length === 0 || config.rules.length === 0) {
    return config;
  }

  const validIds = new Set(vehicleCategories.map((category) => category.id));
  const idByNormalizedName = new Map<string, string>();
  for (const category of vehicleCategories) {
    const key = normalizeCategoryNameKey(category.category);
    if (key && !idByNormalizedName.has(key)) {
      idByNormalizedName.set(key, category.id);
    }
  }

  let changed = false;
  const resolvedRules = config.rules.map((rule) => {
    if (rule.scope !== 'VEHICLE_TYPE') return rule;
    if (rule.vehicleCategoryId && validIds.has(rule.vehicleCategoryId)) return rule;
    const lookupKey = normalizeCategoryNameKey(rule.vehicleCategoryName || rule.vehicleCategoryId || '');
    const matchedId = lookupKey ? idByNormalizedName.get(lookupKey) : undefined;
    if (!matchedId) return rule;
    changed = true;
    return {
      ...rule,
      vehicleCategoryId: matchedId,
    };
  });

  return changed ? { ...config, rules: resolvedRules } : config;
}

function normalizeRule(candidate: unknown, rootId?: unknown): BillingRule | null {
  const record = asRecord(candidate);
  if (!record) return null;

  const rawLegacyFiscalYear = record['fiscalYearId'] ?? record['fiscal_year_id'] ?? record.fiscal_year;
  const fiscalYear = normalizeFiscalYear(record.fiscalYear, rawLegacyFiscalYear);
  const feeHead = normalizeFeeHead(
    record.feeHead ?? record.fee_head,
    record.feeHeadId ?? record.fee_head_id,
    fiscalYear?.id,
  );
  const id = idString(rootId ?? record.id ?? record.resourceId);
  if (!id || !feeHead || !fiscalYear) return null;

  const scope = normalizeScope(record.scope);
  if (!scope) return null;
  if (record.frequency !== 'PERIODIC' && record.frequency !== 'ONE_TIME') return null;
  if (record.status !== 'ACTIVE' && record.status !== 'INACTIVE') return null;
  const periodValue = normalizePeriod(
    record.period ?? record.billingPeriodType ?? record.billing_period_type,
    record.frequency,
  );
  if (periodValue === undefined) return null;
  const normalizedValidity = normalizeValidity(record.validity ?? record.Validity ?? record.timing);
  if (!normalizedValidity) return null;
  const validity: Validity = getValidityForFrequency(record.frequency, normalizedValidity);
  const period = getPeriodForFrequency(record.frequency, validity);
  const amount = Number(record.amount);
  const rawCategoryNameCandidate = (
    record.vehicleCategory
    ?? record.vehicle_category
    ?? record.vehicleCategoryName
    ?? record.vehicle_category_name
  );
  const rawCategoryName = typeof rawCategoryNameCandidate === 'string' && rawCategoryNameCandidate.trim()
    ? rawCategoryNameCandidate.trim()
    : undefined;
  const rawCategoryId = idString(
    record.vehicleCategoryId
    ?? record.vehicle_category_id
    ?? record.vehicleTypeId
    ?? record.vehicle_type_id,
  );
  const vehicleCategoryId = scope === 'COMMON'
    ? null
    : (rawCategoryId ?? rawCategoryName ?? null);
  const billingEntityValue = parseSerializedJson(record.billingEntity ?? record.billing_entity);
  const entityId = idString(
    record.billingEntityId
    ?? record.billing_entity_id
    ?? billingEntityValue
    ?? record.entityId,
  );
  if (!Number.isFinite(amount) || (scope === 'VEHICLE_TYPE' && !vehicleCategoryId)) return null;

  const meetingDocument = parseStoredFileReference(
    parseSerializedJson(record.meetingDocument ?? record.meeting_document),
  ) ?? undefined;

  return {
    id,
    feeHeadId: feeHead.id,
    fiscalYear: fiscalYear.id,
    billingEntityId: entityId,
    scope,
    vehicleCategoryId,
    ...(scope === 'VEHICLE_TYPE' && rawCategoryName ? { vehicleCategoryName: rawCategoryName } : {}),
    frequency: record.frequency,
    period,
    validity,
    amount,
    status: record.status,
    effectiveDate: typeof record.effectiveDate === 'string' ? record.effectiveDate : undefined,
    meetingReference: typeof record.meetingReference === 'string' ? record.meetingReference : undefined,
    ...(meetingDocument ? { meetingDocument } : {}),
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : undefined,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : undefined,
  };
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const values = new Map<string, T>();
  for (const item of items) {
    if (!values.has(item.id)) values.set(item.id, item);
  }
  return Array.from(values.values());
}

function toConfig(value: unknown, rootId?: unknown): BillingRuleConfig {
  const root = asRecord(value);
  if (!root) return EMPTY_BILLING_RULE_CONFIG;
  const inner = asRecord(parseSerializedJson(root.inner_content ?? root.innerContent)) ?? root;

  if (inner.resourceType === 'FISCAL_YEAR') {
    const fiscalYear = normalizeFiscalYear(inner, rootId ?? root.id);
    return fiscalYear ? {
      version: 1,
      feeHeads: [],
      fiscalYears: [fiscalYear],
      rules: [],
    } : EMPTY_BILLING_RULE_CONFIG;
  }

  if (inner.resourceType === 'FEE_HEAD') {
    const feeHead = normalizeFeeHead(inner, rootId ?? root.id);
    return feeHead ? {
      version: 1,
      feeHeads: [feeHead],
      fiscalYears: [],
      rules: [],
    } : EMPTY_BILLING_RULE_CONFIG;
  }

  if (Array.isArray(inner.rules)) {
    const rules = inner.rules
      .map((rule) => normalizeRule(rule))
      .filter((rule): rule is BillingRule => rule !== null);
    const feeHeads = Array.isArray(inner.feeHeads) ? inner.feeHeads
      .map((item) => normalizeFeeHead(item))
      .filter((item): item is FeeHead => item !== null) : [];
    const fiscalYears = Array.isArray(inner.fiscalYears) ? inner.fiscalYears
      .map((item) => normalizeFiscalYear(item))
      .filter((item): item is FiscalYear => item !== null) : [];
    const ruleFeeHeads = rules
      .map((rule) => normalizeFeeHead(undefined, rule.feeHeadId, rule.fiscalYear))
      .filter((item): item is FeeHead => item !== null);
    const ruleFiscalYears = rules
      .map((rule) => normalizeFiscalYear(undefined, rule.fiscalYear))
      .filter((item): item is FiscalYear => item !== null);
    return {
      version: typeof inner.version === 'number' ? inner.version : 1,
      feeHeads: uniqueById([...feeHeads, ...ruleFeeHeads]),
      fiscalYears: uniqueById([...fiscalYears, ...ruleFiscalYears]),
      rules,
    };
  }

  const rule = normalizeRule(inner, rootId ?? root.id);
  if (!rule) return EMPTY_BILLING_RULE_CONFIG;
  const fiscalYear = normalizeFiscalYear(
    inner.fiscalYear,
    inner['fiscalYearId'] ?? inner['fiscal_year_id'] ?? inner.fiscal_year
  );
  const feeHead = normalizeFeeHead(
    inner.feeHead ?? inner.fee_head,
    inner.feeHeadId ?? inner.fee_head_id,
    fiscalYear?.id,
  );
  if (!feeHead || !fiscalYear) return EMPTY_BILLING_RULE_CONFIG;
  return {
    version: 1,
    feeHeads: [feeHead],
    fiscalYears: [fiscalYear],
    rules: [rule],
  };
}

function getResourceList(payload: unknown): unknown[] {
  payload = parseSerializedJson(payload);
  if (Array.isArray(payload)) return payload;
  const root = asRecord(payload);
  if (!root) return [];
  if (
    (root.resource_name === 'BillingRuleResource' || root.resourceName === 'BillingRuleResource')
    && (root.inner_content !== undefined || root.innerContent !== undefined)
  ) {
    return [payload];
  }

  for (const key of ['data', 'Data', 'item', 'Item', 'items', 'Items', 'result', 'Result', 'results', 'Results', 'resource', 'Resource', 'resources', 'Resources', 'record', 'Record', 'records', 'Records']) {
    const value = root[key];
    if (Array.isArray(value)) return value;
    if (typeof value === 'string' || asRecord(value)) return getResourceList(value);
  }
  const values = Object.values(root);
  if (values.length > 0 && values.every((value) => {
    const record = asRecord(value);
    return (record?.resource_name === 'BillingRuleResource' || record?.resourceName === 'BillingRuleResource')
      && (record.inner_content !== undefined || record.innerContent !== undefined);
  })) {
    return values;
  }
  return [payload];
}

export function mapBillingRuleResource(value: unknown): BillingRuleResourceDocument {
  let parsedValue = parseSerializedJson(value);
  let root = asRecord(parsedValue);
  while (root) {
    const nested = root.data ?? root.Data ?? root.result ?? root.Result ?? root.resource ?? root.Resource ?? root.record ?? root.Record;
    if (nested === undefined) break;
    parsedValue = parseSerializedJson(nested);
    root = asRecord(parsedValue);
  }
  const id = resourceId(parsedValue) ?? resourceId(value);
  const config = toConfig(root ?? value, root?.id);
  if (!id) {
    const fields = root ? Object.keys(root).slice(0, 12).join(', ') : 'non-object response';
    throw new Error(`The BillingRuleResource response is missing its ID (resource fields: ${fields}).`);
  }
  return {
    resourceId: id,
    config,
  };
}

export function unwrapBillingRuleResource(value: unknown): BillingRuleConfig {
  if (Array.isArray(value)) {
    const configs = value.map(unwrapBillingRuleResource);
    return {
      version: 1,
      feeHeads: sortFeeHeadsByDisplayOrder(uniqueById(configs.flatMap((config) => config.feeHeads))),
      fiscalYears: uniqueById(configs.flatMap((config) => config.fiscalYears)),
      rules: configs.flatMap((config) => config.rules),
    };
  }

  const root = asRecord(value);
  if (root?.data) return unwrapBillingRuleResource(root.data);
  return toConfig(value, root?.id);
}

function parseBillingRuleDocumentsList(rows: unknown[]): BillingRuleResourceDocument[] {
  return rows.flatMap((row) => {
    try {
      const document = mapBillingRuleResource(row);
      return isValidBillingRuleDocument(document) ? [document] : [];
    } catch {
      return [];
    }
  });
}

export async function listBillingRuleResources(): Promise<BillingRuleResourceDocument[]> {
  const payload = await fetchAllResourceRows(endpoints.resources.billingRule, {
    isEmptyError: (error) => (
      error instanceof Error
      && /^Request failed \(404\):\s*No resources found for resource name\s*:?\s*BillingRuleResource\b/iu.test(error.message)
    ),
  });
  return parseBillingRuleDocumentsList(getResourceList(payload));
}

function extractActiveBillingRuleItems(payload: unknown): unknown[] {
  const parsed = parseSerializedJson(payload);
  if (Array.isArray(parsed)) return parsed;
  const root = asRecord(parsed);
  if (!root) return [];
  const data = asRecord(parseSerializedJson(root.data ?? root.Data));
  const candidates = [
    root.items,
    root.Items,
    root.results,
    root.Results,
    data?.items,
    data?.Items,
    data?.results,
    data?.Results,
    root.data,
    root.Data,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return getResourceList(parsed);
}

export async function listActiveBillingRuleResources(
  params?: { fiscalYear?: string; resourceType?: string; includeInactive?: boolean },
  signal?: AbortSignal,
): Promise<BillingRuleResourceDocument[] | null> {
  try {
    const payload = await apiClient.get<unknown>(endpoints.billingRules.active(params), { signal });
    return extractActiveBillingRuleItems(payload).flatMap((item) => {
      try {
        const doc = mapBillingRuleResource(item);
        return isValidBillingRuleDocument(doc) ? [doc] : [];
      } catch {
        return [];
      }
    });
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

function resourceIdValue(value: string): string | number {
  return /^\d+$/u.test(value) ? Number(value) : value;
}

function toResourceContent(config: BillingRuleConfig, rule: BillingRule): ResourceRecord {
  const feeHead = config.feeHeads.find((item) => item.id === rule.feeHeadId);
  const fiscalYear = canonicalizeFiscalYearLabel(rule.fiscalYear) ?? rule.fiscalYear;
  const validity = getValidityForFrequency(rule.frequency, rule.validity);
  const period = getPeriodForFrequency(rule.frequency, validity);
  return {
    resourceType: 'BILLING_RULE',
    feeHead: { id: resourceIdValue(rule.feeHeadId), name: feeHead?.name ?? rule.feeHeadId },
    fiscalYear: resourceIdValue(fiscalYear),
    billingEntityId: rule.billingEntityId === null ? null : resourceIdValue(rule.billingEntityId),
    scope: rule.scope,
    vehicleCategoryId: rule.vehicleCategoryId === null ? null : resourceIdValue(rule.vehicleCategoryId),
    frequency: rule.frequency,
    period,
    validity,
    amount: rule.amount,
    status: rule.status,
    ...(rule.effectiveDate ? { effectiveDate: rule.effectiveDate } : {}),
    ...(rule.meetingReference ? { meetingReference: rule.meetingReference } : {}),
    ...(rule.meetingDocument ? { meetingDocument: toStoredFileReference(rule.meetingDocument) } : {}),
  };
}

function toFeeHeadResourceContent(feeHead: FeeHead): ResourceRecord {
  const fiscalYear = feeHead.fiscalYear
    ? (canonicalizeFiscalYearLabel(feeHead.fiscalYear) ?? feeHead.fiscalYear)
    : null;
  return {
    resourceType: 'FEE_HEAD',
    name: feeHead.name,
    code: feeHead.code ?? '',
    ...(feeHead.displayOrder !== undefined ? { displayOrder: feeHead.displayOrder } : {}),
    fiscalYear: fiscalYear ? resourceIdValue(fiscalYear) : null,
    status: feeHead.status,
  };
}

function fallbackFeeHeadDocument(feeHead: FeeHead, id: string): BillingRuleResourceDocument {
  return {
    resourceId: id,
    config: {
      version: 1,
      feeHeads: [{ ...feeHead, id }],
      fiscalYears: [],
      rules: [],
    },
  };
}

export async function createBillingRuleFeeHead(feeHead: FeeHead): Promise<BillingRuleResourceDocument> {
  const payload = await apiClient.post<unknown>(endpoints.resources.billingRule.create(), {
    resource_name: 'BillingRuleResource',
    inner_content: toFeeHeadResourceContent(feeHead),
    external_content: null,
  });
  const document = mapBillingRuleResource(payload);
  if (!document.resourceId) throw new Error('The created Fee Head did not return a resource ID.');
  return document.config.feeHeads.length ? document : fallbackFeeHeadDocument(feeHead, document.resourceId);
}

export async function updateBillingRuleFeeHead(id: string, feeHead: FeeHead): Promise<BillingRuleResourceDocument> {
  const payload = await apiClient.put<unknown>(endpoints.resources.billingRule.update(id), {
    id: resourceIdValue(id),
    resource_name: 'BillingRuleResource',
    inner_content: toFeeHeadResourceContent(feeHead),
    external_content: null,
  });
  const returnedId = resourceId(payload);
  if (!returnedId) return fallbackFeeHeadDocument(feeHead, id);
  const document = mapBillingRuleResource(payload);
  return document.config.feeHeads.length
    ? document
    : fallbackFeeHeadDocument(feeHead, returnedId);
}

function fallbackDocument(config: BillingRuleConfig, rule: BillingRule, id: string | null): BillingRuleResourceDocument {
  const savedRule = { ...rule, id: id ?? rule.id };
  return {
    resourceId: id,
    config: {
      version: config.version,
      feeHeads: config.feeHeads.filter((item) => item.id === rule.feeHeadId),
      fiscalYears: config.fiscalYears.filter((item) => item.id === rule.fiscalYear),
      rules: [savedRule],
    },
  };
}

export async function createBillingRuleResource(config: BillingRuleConfig, rule: BillingRule): Promise<BillingRuleResourceDocument> {
  const payload = await apiClient.post<unknown>(endpoints.resources.billingRule.create(), {
    resource_name: 'BillingRuleResource',
    inner_content: toResourceContent(config, rule),
    external_content: null,
  });
  const document = mapBillingRuleResource(payload);
  const id = document.resourceId ?? document.config.rules[0]?.id ?? null;
  if (!id) throw new Error('The created BillingRuleResource did not return a resource ID.');
  return document.config.rules.length ? document : fallbackDocument(config, rule, id);
}

export async function updateBillingRuleResource(
  id: string,
  config: BillingRuleConfig,
  rule: BillingRule,
): Promise<BillingRuleResourceDocument> {
  const payload = await apiClient.put<unknown>(endpoints.resources.billingRule.update(id), {
    id: resourceIdValue(id),
    resource_name: 'BillingRuleResource',
    inner_content: toResourceContent(config, rule),
    external_content: null,
  });
  const returnedId = resourceId(payload);
  if (!returnedId) return fallbackDocument(config, rule, id);
  const document = mapBillingRuleResource(payload);
  return document.config.rules.length ? document : fallbackDocument(config, rule, id);
}

export async function deleteBillingRuleResource(id: string): Promise<void> {
  await apiClient.delete<void>(endpoints.resources.billingRule.delete(id));
}
