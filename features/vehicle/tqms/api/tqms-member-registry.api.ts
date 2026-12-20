import { fetchRawVehicleResources } from '@/features/vehicle/api/vehicle-resource-stream.api';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import type { TqmsRegistryVehicle } from '@/features/vehicle/tqms/model/tqms-member-registry';

type JsonRecord = Record<string, unknown>;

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
  const citizenship = vehicleOwner?.CitizenshipNumber;
  const branchNames = Array.from(new Set(
    owners
      .map((owner) => text(owner.SanghBranch))
      .filter(Boolean),
  ));
  const branches = branchNames.join(', ');

  const entry = {
    branches,
    vehicle: {
      id: text(resource?.id ?? resource?.ID ?? vehicleId ?? vehicleNumber),
      vehicleId,
      vehicleNumber: vehicleNumber || '—',
      normalizedVehicleNumber: text(content.NormalizedVehicleNumber),
      vehicleType: text(content.VehicleType ?? content.vehicleType) || '—',
      vehicleOwnerName: text(vehicleOwner?.Name) || '—',
      operatorName: operator ? text(operator.Name) || null : null,
      phone: text(vehicleOwner?.Phone),
      branch: branches,
      status: text(registration?.Status ?? content.Status) || '—',
      address: text(vehicleOwner?.Address),
      citizenshipNumber: typeof citizenship === 'string' || typeof citizenship === 'number' ? String(citizenship) : '',
      isDummyPhoneUsed: vehicleOwner?.IsDummyPhoneUsed === true,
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

export async function fetchTqmsMemberRegistry(signal?: AbortSignal, branchName = ''): Promise<TqmsRegistryVehicle[]> {
  const payload = await fetchRawVehicleResources(signal);
  return parseTqmsMemberRegistry(payload, branchName)
    .filter((vehicle) => matchesTqmsSanghBranch(vehicle.branch, branchName))
    .filter((vehicle) => isEligibleTqmsRegistryVehicle(vehicle, { requireActiveStatus: false }));
}