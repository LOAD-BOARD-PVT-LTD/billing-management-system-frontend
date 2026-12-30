import { isValidBillingEntityLogoUrl } from '@/features/administration/billing-entities/schemas/billing-entity.schema';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';

export interface LodbodSanghBranch {
  sanghBranch: string;
  sanghCode: string;
  organizationName: string;
  logoUrl: string;
  activeRuleCount: number | null;
  status: string;
  hasLogo: boolean;
  raw: JsonRecord;
}

function readString(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

function readNumber(record: JsonRecord | null, keys: readonly string[]): number | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) return Math.trunc(parsed);
    }
  }
  return null;
}

function extractBranchesArray(payload: unknown): unknown[] {
  const parsed = parseJsonIfString(payload);
  if (Array.isArray(parsed)) return parsed;
  const root = asRecord(parsed);
  if (!root) return [];
  const data = asRecord(parseJsonIfString(root.data ?? root.Data));
  const candidates = [
    root.sanghBranches,
    root.sangh_branches,
    root.branches,
    root.items,
    root.results,
    data?.sanghBranches,
    data?.sangh_branches,
    data?.branches,
    data?.items,
    data?.results,
    root.data,
    root.Data,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

export function normalizeLodbodSanghBranch(input: unknown): LodbodSanghBranch | null {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return null;
    return {
      sanghBranch: trimmed,
      sanghCode: '',
      organizationName: trimmed,
      logoUrl: '',
      activeRuleCount: null,
      status: 'ACTIVE',
      hasLogo: false,
      raw: { sanghBranch: trimmed },
    };
  }

  const record = asRecord(parseJsonIfString(input));
  if (!record) return null;
  const inner = asRecord(parseJsonIfString(record.inner_content ?? record.innerContent));
  const source = inner ?? record;

  const sanghBranch = (
    readString(source, ['sanghBranch', 'SanghBranch', 'sangh_branch', 'branchName', 'branch_name', 'tenantName', 'tenant_name', 'name'])
    || readString(record, ['sanghBranch', 'SanghBranch', 'sangh_branch', 'branchName', 'branch_name', 'tenantName', 'tenant_name', 'name'])
  );
  if (!sanghBranch) return null;

  const sanghCode = (
    readString(source, ['sanghCode', 'sangh_code', 'code'])
    || readString(record, ['sanghCode', 'sangh_code', 'code'])
  );
  const organizationName = (
    readString(source, ['organizationName', 'organization_name', 'displayName', 'display_name', 'entity', 'Entity'])
    || readString(record, ['organizationName', 'organization_name', 'displayName', 'display_name', 'entity', 'Entity'])
    || sanghBranch
  );

  const candidateLogoUrl = (
    readString(source, ['logoUrl', 'logo_url', 'LogoUrl', 'settingLogoUrl', 'entityLogoUrl'])
    || readString(record, ['logoUrl', 'logo_url', 'LogoUrl', 'settingLogoUrl', 'entityLogoUrl'])
  );
  const logoUrl = candidateLogoUrl && isValidBillingEntityLogoUrl(candidateLogoUrl)
    ? candidateLogoUrl
    : '';

  const activeRuleCount = (
    readNumber(source, ['activeRuleCount', 'active_rule_count', 'ruleCount', 'rule_count', 'billingRuleCount', 'billing_rule_count'])
    ?? readNumber(record, ['activeRuleCount', 'active_rule_count', 'ruleCount', 'rule_count', 'billingRuleCount', 'billing_rule_count'])
  );

  const rawStatus = (
    readString(source, ['status', 'Status'])
    || readString(record, ['status', 'Status'])
  ).toUpperCase();
  const status = rawStatus || (activeRuleCount === 0 ? 'INACTIVE' : 'ACTIVE');

  return {
    sanghBranch,
    sanghCode,
    organizationName,
    logoUrl,
    activeRuleCount,
    status,
    hasLogo: Boolean(logoUrl),
    raw: record,
  };
}

export function normalizeLodbodSanghBranchesResponse(payload: unknown): LodbodSanghBranch[] {
  const rows = extractBranchesArray(payload);
  const deduped = new Map<string, LodbodSanghBranch>();
  for (const row of rows) {
    const normalized = normalizeLodbodSanghBranch(row);
    if (!normalized) continue;
    const key = normalized.sanghBranch.toLowerCase();
    if (!deduped.has(key)) {
      deduped.set(key, normalized);
    }
  }
  return Array.from(deduped.values());
}

export async function fetchLodbodSanghBranches(signal?: AbortSignal): Promise<LodbodSanghBranch[]> {
  const payload = await apiClient.get<unknown>(endpoints.lodbod.sanghBranches, { signal });
  return normalizeLodbodSanghBranchesResponse(payload);
}
