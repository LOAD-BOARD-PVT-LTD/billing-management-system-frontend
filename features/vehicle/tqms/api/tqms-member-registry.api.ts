import { apiClient } from '@/lib/api/client';
import { endpoints, type QueryParamsRecord } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { fetchRawVehicleResources } from '@/features/vehicle/api/vehicle-resource-stream.api';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import type { TqmsRegistryVehicle } from '@/features/vehicle/tqms/model/tqms-member-registry';

type JsonRecord = Record<string, unknown>;

export interface ProjectedTqmsMemberRegistryParams extends QueryParamsRecord {
  page?: number;
  pageSize?: number;
  branch?: string;
  search?: string;
  status?: string;
  membership?: 'all' | 'members' | 'non_members';
}

export interface ProjectedTqmsMemberRegistryPage {
  rows: TqmsRegistryVehicle[];
  total: number;
  page: number;
  pageSize: number;
}

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function text(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  return '';
}

function getVehicles(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload.flatMap(getVehicles);
  const record = asRecord(payload);
  if (!record) return [];

  if (record.resource_name === 'VehicleResource' && asRecord(record.inner_content)) return [record];
  if (asRecord(record.inner_content) && ('VehicleId' in (record.inner_content as JsonRecord) || 'VehicleNumber' in (record.inner_content as JsonRecord))) return [record];

  for (const key of ['data', 'Data', 'results', 'Results', 'items', 'Items', 'records', 'Records', 'resources', 'Resources', 'vehicles', 'Vehicles']) {
    const nested = record[key];
    if (Array.isArray(nested)) return getVehicles(nested);
    if (asRecord(nested)) {
      const vehicles = getVehicles(nested);
      if (vehicles.length) return vehicles;
    }
  }
  return [];
}

const parsedRegistryBaseCache = new WeakMap<object, { vehicle: TqmsRegistryVehicle; branches: string } | null>();

function readStringTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((tag) => (typeof tag === 'string' ? tag.trim() : '')).filter(Boolean))];
}

function normalizeVehicleBase(value: unknown): { vehicle: TqmsRegistryVehicle; branches: string } | null {
  if (typeof value === 'object' && value !== null && parsedRegistryBaseCache.has(value)) {
    return parsedRegistryBaseCache.get(value) ?? null;
  }

  const resource = asRecord(value);
  const content = asRecord(resource?.inner_content) ?? resource;
  if (!content) {
    if (typeof value === 'object' && value !== null) parsedRegistryBaseCache.set(value, null);
    return null;
  }

  const vehicleNumber = text(content.VehicleNumber ?? content.vehicleNumber);
  const vehicleId = text(content.VehicleId ?? content.vehicleId ?? resource?.id ?? resource?.ID);
  if (!vehicleNumber && !vehicleId) {
    if (typeof value === 'object' && value !== null) parsedRegistryBaseCache.set(value, null);
    return null;
  }

  const owners = Array.isArray(content.Owners) ? content.Owners.map(asRecord).filter((owner): owner is JsonRecord => owner !== null) : [];
  const vehicleOwner = owners.length > 1 ? owners[1] : owners[0];
  const operator = owners.length > 1 ? owners[0] : null;
  const registration = asRecord(content.Registration);
  const metadata = asRecord(content.metadata);
  const opMetadata = asRecord(content.operationalMetadata ?? content.operational_metadata);
  const citizenship = content.citizenshipNumber ?? content.citizenship_number ?? vehicleOwner?.CitizenshipNumber;
  const branchNames = Array.from(new Set(
    owners
      .map((owner) => text(owner.SanghBranch))
      .filter(Boolean),
  ));
  const branches = branchNames.join(', ');
  const tags = readStringTags(content.currentTags ?? content.current_tags ?? metadata?.tags ?? content.tags);
  const lowerTags = new Set(tags.map((tag) => tag.toLowerCase()));
  const rawStatus = text(registration?.Status ?? content.Status ?? content.status);
  const statusUpper = rawStatus.toUpperCase();
  const isBlacklisted = (
    content.isBlacklisted === true
    || content.is_blacklisted === true
    || metadata?.isBlacklisted === true
    || opMetadata?.isBlacklisted === true
    || statusUpper === 'BLACKLISTED'
    || lowerTags.has('blacklisted')
  );
  const isDisplaced = (
    content.isDisplaced === true
    || content.is_displaced === true
    || metadata?.isDisplaced === true
    || opMetadata?.isDisplaced === true
    || statusUpper === 'DISPLACED'
    || lowerTags.has('displaced')
  );
  const blacklistedReason = text(
    content.blacklistedReason ?? content.blacklisted_reason ?? opMetadata?.blacklistedReason ?? metadata?.blacklistedReason,
  ) || null;
  const displacedReason = text(
    content.displacedReason ?? content.displaced_reason ?? opMetadata?.displacedReason ?? metadata?.displacedReason,
  ) || null;
  const ownerName = text(vehicleOwner?.Name ?? content.ownerName) || '—';
  const paperOwnerName = text(content.paperOwnerName ?? content.paper_owner_name ?? vehicleOwner?.Name) || null;
  const memberNumber = text(content.memberNumber ?? content.member_number);

      const rawVehicleType = content.VehicleType ?? content.vehicleType;
      const vehicleTypeRecord = asRecord(rawVehicleType);
      const vehicleTypeLabel = text(vehicleTypeRecord?.Name ?? vehicleTypeRecord?.name ?? rawVehicleType) || '—';

      const entry = {
        branches,
        vehicle: {
          id: text(resource?.id ?? resource?.ID ?? vehicleId ?? vehicleNumber),
          vehicleId,
          ...(memberNumber ? { memberNumber } : {}),
          vehicleNumber: vehicleNumber || '—',
          normalizedVehicleNumber: text(content.NormalizedVehicleNumber),
          vehicleType: vehicleTypeLabel,
      vehicleOwnerName: ownerName,
      operatorName: operator ? text(operator.Name) || null : text(content.operatorName ?? content.sanchalakName) || null,
      ...(paperOwnerName ? { paperOwnerName } : {}),
      phone: text(vehicleOwner?.Phone ?? content.phone),
      branch: branches,
      status: rawStatus || '—',
      address: text(vehicleOwner?.Address ?? content.address),
      citizenshipNumber: typeof citizenship === 'string' || typeof citizenship === 'number' ? String(citizenship).trim() : '',
      isDummyPhoneUsed: vehicleOwner?.IsDummyPhoneUsed === true || content.isDummyPhoneUsed === true,
      isBlacklisted,
      isDisplaced,
      ...(blacklistedReason ? { blacklistedReason } : {}),
      ...(displacedReason ? { displacedReason } : {}),
      tags,
    },
  };
  if (typeof value === 'object' && value !== null) {
    parsedRegistryBaseCache.set(value, entry);
  }
  return entry;
}

function normalizeVehicle(value: unknown, branchName: string): TqmsRegistryVehicle | null {
  const base = normalizeVehicleBase(value);
  if (!base) return null;
  const selectedBranch = branchName.trim();
  if (selectedBranch && matchesTqmsSanghBranch(base.branches, selectedBranch)) {
    return {
      ...base.vehicle,
      branch: selectedBranch,
    };
  }
  return base.vehicle;
}

const PLACEHOLDER_OWNER_NAMES = new Set([
  '',
  '—',
  '-',
  'other',
  'others',
  'non-registered',
  'non registered',
  'unregistered',
  'unknown',
  'n/a',
  'na',
  'none',
  'अन्य',
  'गैर दर्ता',
  'दर्ता नभएको',
]);

const OTHERS_BRANCH_NAMES = new Set([
  'other',
  'others',
  'अन्य',
]);

export function isPlaceholderOwnerName(ownerName: string | null | undefined): boolean {
  const normalized = (ownerName ?? '').trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
  return PLACEHOLDER_OWNER_NAMES.has(normalized);
}

export function isOthersBranch(branch: string | null | undefined): boolean {
  const raw = (branch ?? '').trim();
  if (!raw) return false;
  const tokens = raw
    .split(/[,/;]+|\s+and\s+/iu)
    .map((entry) => entry.trim().replace(/\s+/gu, ' ').toLocaleLowerCase())
    .filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => OTHERS_BRANCH_NAMES.has(token));
}

export function isEligibleTqmsRegistryVehicle(
  vehicle: Pick<TqmsRegistryVehicle, 'vehicleOwnerName' | 'branch' | 'status'>,
  options: { requireActiveStatus?: boolean } = {},
): boolean {
  if (isPlaceholderOwnerName(vehicle.vehicleOwnerName)) return false;
  if (isOthersBranch(vehicle.branch)) return false;
  if (options.requireActiveStatus !== false) {
    return vehicle.status.trim().toUpperCase() === 'ACTIVE';
  }
  return true;
}

export function parseTqmsMemberRegistry(payload: unknown, branchName = ''): TqmsRegistryVehicle[] {
  const rows = getVehicles(payload);
  return rows
    .map((row) => normalizeVehicle(row, branchName))
    .filter((vehicle): vehicle is TqmsRegistryVehicle => vehicle !== null);
}

export function normalizeProjectedTqmsMemberRegistryPayload(
  payload: unknown,
  params?: ProjectedTqmsMemberRegistryParams,
): ProjectedTqmsMemberRegistryPage | null {
  if (Array.isArray(payload)) {
    const mapped = parseTqmsMemberRegistry(payload, params?.branch ?? '');
    return {
      rows: mapped,
      total: mapped.length,
      page: params?.page ?? 1,
      pageSize: params?.pageSize ?? 25,
    };
  }
  const root = asRecord(payload);
  if (!root) return null;
  const data = asRecord(root.data ?? root.Data) ?? root;
  const rawRows = data.rows
    ?? data.items
    ?? data.records
    ?? data.vehicles
    ?? root.rows
    ?? root.items
    ?? (Array.isArray(root.data) ? root.data : undefined);
  if (!Array.isArray(rawRows)) return null;
  const rawTotal = data.total ?? data.totalCount ?? data.count ?? root.total;
  const parsedTotal = typeof rawTotal === 'number' && Number.isFinite(rawTotal)
    ? rawTotal
    : typeof rawTotal === 'string' && rawTotal.trim() && Number.isFinite(Number(rawTotal.trim()))
      ? Number(rawTotal.trim())
      : rawRows.length;

  const rows: TqmsRegistryVehicle[] = rawRows
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => entry !== null)
    .map((row) => {
      const metadata = asRecord(row.metadata);
      const opMetadata = asRecord(row.operationalMetadata ?? row.operational_metadata);
      const tags = readStringTags(row.currentTags ?? row.current_tags ?? row.tags ?? metadata?.tags);
      const lowerTags = new Set(tags.map((tag) => tag.toLowerCase()));
      const rawStatus = text(row.status);
      const statusUpper = rawStatus.toUpperCase();
      const isBlacklisted = (
        row.isBlacklisted === true
        || row.is_blacklisted === true
        || metadata?.isBlacklisted === true
        || opMetadata?.isBlacklisted === true
        || statusUpper === 'BLACKLISTED'
        || lowerTags.has('blacklisted')
      );
      const isDisplaced = (
        row.isDisplaced === true
        || row.is_displaced === true
        || metadata?.isDisplaced === true
        || opMetadata?.isDisplaced === true
        || statusUpper === 'DISPLACED'
        || lowerTags.has('displaced')
      );
      const blacklistedReason = text(
        row.blacklistedReason ?? row.blacklisted_reason ?? opMetadata?.blacklistedReason ?? metadata?.blacklistedReason,
      ) || null;
      const displacedReason = text(
        row.displacedReason ?? row.displaced_reason ?? opMetadata?.displacedReason ?? metadata?.displacedReason,
      ) || null;
      const operatorName = text(row.operatorName ?? row.operator_name ?? row.sanchalakName ?? row.sanchalak_name) || null;
      const ownerName = text(row.ownerName ?? row.owner_name ?? row.vehicleOwnerName ?? row.sawariDhaniName) || '—';
      const paperOwnerName = text(row.paperOwnerName ?? row.paper_owner_name ?? row.sawariDhaniName) || null;
      const memberNumber = text(row.memberNumber ?? row.member_number);
      const billingCategory = text(row.billingCategory ?? row.billing_category);
      const tqmsVehicleType = text(row.tqmsVehicleType ?? row.tqms_vehicle_type);
      return {
        id: text(row.id ?? row.vehicleResourceId ?? row.vehicleId),
        vehicleId: text(row.vehicleId ?? row.vehicle_id ?? row.id),
        ...(memberNumber ? { memberNumber } : {}),
        vehicleNumber: text(row.vehicleNumber ?? row.vehicle_number) || '—',
        normalizedVehicleNumber: text(row.normalizedVehicleNumber ?? row.vehicleNumber ?? row.vehicle_number),
        vehicleType: text(row.vehicleType ?? row.vehicle_type) || '—',
        ...(billingCategory ? { billingCategory } : {}),
        ...(tqmsVehicleType ? { tqmsVehicleType } : {}),
        vehicleOwnerName: ownerName,
        operatorName,
        ...(paperOwnerName ? { paperOwnerName } : {}),
        phone: text(row.phone),
        branch: text(row.branch ?? row.branchName ?? row.sanghBranch),
        status: rawStatus || '—',
        address: text(row.address),
        citizenshipNumber: text(row.citizenshipNumber ?? row.citizenship_number ?? row.identityNumber),
        isDummyPhoneUsed: Boolean(row.isDummyPhoneUsed ?? row.is_dummy_phone_used),
        isBlacklisted,
        isDisplaced,
        ...(blacklistedReason ? { blacklistedReason } : {}),
        ...(displacedReason ? { displacedReason } : {}),
        tags,
      };
    });

  const pageRaw = Number(data.page);
  const pageSizeRaw = Number(data.pageSize ?? data.page_size);
  return {
    rows,
    total: parsedTotal,
    page: Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : (params?.page ?? 1),
    pageSize: Number.isFinite(pageSizeRaw) && pageSizeRaw > 0 ? pageSizeRaw : (params?.pageSize ?? 25),
  };
}

export async function fetchProjectedTqmsMemberRegistry(
  params: ProjectedTqmsMemberRegistryParams = {},
  signal?: AbortSignal,
): Promise<ProjectedTqmsMemberRegistryPage | null> {
  try {
    const payload = await apiClient.get<unknown>(endpoints.vehicles.list(params), { signal });
    return normalizeProjectedTqmsMemberRegistryPayload(payload, params);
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

export async function fetchTqmsMemberRegistry(signal?: AbortSignal, branchName = ''): Promise<TqmsRegistryVehicle[]> {
  const payload = await fetchRawVehicleResources(signal);
  return parseTqmsMemberRegistry(payload, branchName)
    .filter((vehicle) => matchesTqmsSanghBranch(vehicle.branch, branchName))
    .filter((vehicle) => isEligibleTqmsRegistryVehicle(vehicle, { requireActiveStatus: false }));
}