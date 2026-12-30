import { fetchMembersProjectedList } from '@/features/members/api/members-projected.api';
import type { MemberListRecord } from '@/features/members/model/member';
import { fetchProjectedTqmsMemberRegistry } from '@/features/vehicle/tqms/api/tqms-member-registry.api';
import type { TqmsRegistryVehicle } from '@/features/vehicle/tqms/model/tqms-member-registry';
import type {
  VehicleInformationFilter,
  VehicleInformationPageData,
} from '@/features/vehicle/information/model/vehicle-information';
import {
  buildVehicleInformationRow,
  mergeVehicleInformationRows,
} from '@/features/vehicle/information/utils/merge-vehicle-information';

export interface VehicleInformationQueryParams {
  page?: number;
  pageSize?: number;
  search?: string;
  branch?: string;
  fiscalYear?: string;
  filter?: VehicleInformationFilter;
}

const MAX_ENRICHMENT_MEMBER_PAGES = 5;
const ENRICHMENT_PAGE_SIZE = 100;

async function fetchMembersForEnrichment(
  params: { fiscalYear?: string; search?: string },
  signal?: AbortSignal,
): Promise<MemberListRecord[]> {
  const collected: MemberListRecord[] = [];
  for (let page = 1; page <= MAX_ENRICHMENT_MEMBER_PAGES; page += 1) {
    const result = await fetchMembersProjectedList(
      {
        tab: 'all',
        page,
        pageSize: ENRICHMENT_PAGE_SIZE,
        ...(params.fiscalYear ? { fiscalYear: params.fiscalYear } : {}),
        ...(params.search ? { search: params.search } : {}),
      },
      signal,
    );
    if (!result || result.rows.length === 0) break;
    collected.push(...result.rows);
    if (collected.length >= result.total || result.rows.length < ENRICHMENT_PAGE_SIZE) break;
  }
  return collected;
}

function memberTabForFilter(filter: VehicleInformationFilter): 'all' | 'all_blacklisted' | 'displaced' | null {
  if (filter === 'blacklisted') return 'all_blacklisted';
  if (filter === 'displaced') return 'displaced';
  if (filter === 'members') return 'all';
  return null;
}

export async function fetchVehicleInformationPage(
  params: VehicleInformationQueryParams = {},
  signal?: AbortSignal,
): Promise<VehicleInformationPageData> {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.max(1, params.pageSize ?? 25);
  const filter: VehicleInformationFilter = params.filter ?? 'all';
  const search = params.search?.trim() || undefined;
  const branch = params.branch?.trim() || undefined;
  const fiscalYear = params.fiscalYear?.trim() || undefined;
  const memberTab = memberTabForFilter(filter);

  if (memberTab) {
    const [membersPage, vehiclesPage] = await Promise.all([
      fetchMembersProjectedList(
        {
          tab: memberTab as never,
          page,
          pageSize,
          ...(fiscalYear ? { fiscalYear } : {}),
          ...(search ? { search } : {}),
        },
        signal,
      ),
      fetchProjectedTqmsMemberRegistry(
        {
          page: 1,
          pageSize: 100,
          ...(branch ? { branch } : {}),
          ...(search ? { search } : {}),
        },
        signal,
      ).catch(() => null),
    ]);

    const memberRows = membersPage?.rows ?? [];
    const vehicleRows = vehiclesPage?.rows ?? [];
    const rows = memberRows.map((member) => {
      const matchedVehicle = findMatchingVehicle(member, vehicleRows);
      return buildVehicleInformationRow(matchedVehicle, member);
    });

    return {
      rows,
      total: membersPage?.total ?? rows.length,
      page: membersPage?.page ?? page,
      pageSize: membersPage?.pageSize ?? pageSize,
      filter,
      lastSyncedAt: new Date().toISOString(),
    };
  }

  const isNonMembersFilter = filter === 'non-members';
  const [vehiclesPage, memberEnrichment] = await Promise.all([
    fetchProjectedTqmsMemberRegistry(
      {
        page,
        pageSize,
        ...(branch ? { branch } : {}),
        ...(search ? { search } : {}),
        ...(isNonMembersFilter ? { membership: 'non_members' } : {}),
      },
      signal,
    ),
    isNonMembersFilter
      ? Promise.resolve([] as MemberListRecord[])
      : fetchMembersForEnrichment({ fiscalYear, search }, signal).catch(() => [] as MemberListRecord[]),
  ]);

  const vehicleRows = vehiclesPage?.rows ?? [];
  const finalRows = mergeVehicleInformationRows(vehicleRows, memberEnrichment, {
    includeUnmatchedMembers: false,
  });

  return {
    rows: finalRows,
    total: vehiclesPage?.total ?? finalRows.length,
    page: vehiclesPage?.page ?? page,
    pageSize: vehiclesPage?.pageSize ?? pageSize,
    filter,
    lastSyncedAt: new Date().toISOString(),
  };
}

function findMatchingVehicle(
  member: MemberListRecord,
  vehicles: readonly TqmsRegistryVehicle[],
): TqmsRegistryVehicle | null {
  const mResId = (member.vehicleResourceId ?? member.cacheId ?? '').trim();
  if (mResId) {
    const byResId = vehicles.find((vehicle) => vehicle.id.trim() === mResId);
    if (byResId) return byResId;
  }
  const mVid = member.vehicleId.trim();
  if (mVid) {
    const byVid = vehicles.find((vehicle) => vehicle.vehicleId.trim() === mVid);
    if (byVid) return byVid;
  }
  const mPlate = member.vehicleNumber.trim().toLocaleLowerCase().replace(/[^a-z0-9\u0900-\u097f]/gu, '');
  if (!mPlate) return null;
  return vehicles.find((vehicle) => {
    const vVid = vehicle.vehicleId.trim();
    if (mVid && vVid && mVid !== vVid) return false;
    const vPlate = (vehicle.normalizedVehicleNumber || vehicle.vehicleNumber)
      .trim()
      .toLocaleLowerCase()
      .replace(/[^a-z0-9\u0900-\u097f]/gu, '');
    return vPlate === mPlate;
  }) ?? null;
}
