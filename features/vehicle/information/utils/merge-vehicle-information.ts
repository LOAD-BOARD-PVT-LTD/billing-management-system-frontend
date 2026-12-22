import type { MemberListRecord } from '@/features/members/model/member';
import type { TqmsRegistryVehicle } from '@/features/vehicle/tqms/model/tqms-member-registry';
import type { VehicleInformationRow } from '@/features/vehicle/information/model/vehicle-information';

function normalizePlate(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toLocaleLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]/gu, '');
}

function preferText(...values: Array<string | null | undefined>): string {
  for (const value of values) {
    const trimmed = (value ?? '').trim();
    if (trimmed && trimmed !== '—') return trimmed;
  }
  return '';
}

function uniqueTags(...lists: Array<readonly string[] | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    if (!list) continue;
    for (const raw of list) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(trimmed);
    }
  }
  return out;
}

function canMatchVehicleAndMember(vehicle: TqmsRegistryVehicle, member: MemberListRecord): boolean {
  const vResourceId = vehicle.id.trim();
  const mResourceId = (member.vehicleResourceId ?? member.cacheId ?? '').trim();
  if (vResourceId && mResourceId && vResourceId === mResourceId) {
    return true;
  }
  const vId = vehicle.vehicleId.trim();
  const mId = member.vehicleId.trim();
  if (vId && mId) {
    return vId === mId;
  }
  const vPlate = normalizePlate(vehicle.normalizedVehicleNumber || vehicle.vehicleNumber);
  const mPlate = normalizePlate(member.vehicleNumber);
  return Boolean(vPlate && mPlate && vPlate === mPlate);
}

export function buildVehicleInformationRow(
  vehicle: TqmsRegistryVehicle | null,
  member: MemberListRecord | null,
): VehicleInformationRow {
  const vehicleResourceId = preferText(member?.vehicleResourceId, member?.cacheId, vehicle?.id);
  const vehicleId = preferText(member?.vehicleId, vehicle?.vehicleId, vehicleResourceId);
  const vehicleNumber = preferText(member?.vehicleNumber, vehicle?.vehicleNumber) || '—';
  const ownerName = preferText(
    member?.sawariDhaniName,
    member?.ownerName,
    vehicle?.vehicleOwnerName,
  ) || '—';
  const sanchalakName = preferText(member?.sanchalakName, vehicle?.operatorName, ownerName);
  const paperOwnerName = preferText(member?.paperOwnerName, vehicle?.paperOwnerName, ownerName);
  const tags = uniqueTags(vehicle?.tags, member?.tags);
  const isBlacklisted = Boolean(member?.isBlacklisted || vehicle?.isBlacklisted);
  const isDisplaced = Boolean(member?.isDisplaced || vehicle?.isDisplaced);
  const memberNumber = preferText(member?.memberNumber, vehicle?.memberNumber);
  const hasRealMemberNumber = Boolean(memberNumber && memberNumber !== vehicleId);
  const vehicleStatus = preferText(vehicle?.status, member?.status) || '—';
  const membershipStatus = member
    ? member.status
    : isBlacklisted
      ? 'BLACKLISTED'
      : isDisplaced
        ? 'DISPLACED'
        : hasRealMemberNumber
          ? 'ACTIVE'
          : 'NON_MEMBER';
  const billingStatus = member
    ? member.billingStatus
    : membershipStatus;
  const id = vehicleResourceId || vehicleId || normalizePlate(vehicleNumber) || 'unknown';

  return {
    id,
    vehicleResourceId,
    vehicleId,
    memberNumber: hasRealMemberNumber || Boolean(member?.memberNumber && member.memberNumber !== '—')
      ? memberNumber
      : '',
    vehicleNumber,
    vehicleType: preferText(member?.vehicleType, vehicle?.vehicleType) || '—',
    tqmsVehicleType: preferText(member?.tqmsVehicleType, vehicle?.tqmsVehicleType, vehicle?.vehicleType),
    billingCategory: preferText(vehicle?.billingCategory),
    ownerName,
    sanchalakName,
    paperOwnerName,
    ownerCount: member?.ownerCount ?? (
      vehicle?.operatorName && vehicle.operatorName.trim() !== vehicle.vehicleOwnerName.trim() ? 2 : 1
    ),
    phone: preferText(member?.phone, vehicle?.phone),
    isDummyPhoneUsed: Boolean(vehicle?.isDummyPhoneUsed),
    address: preferText(member?.address, vehicle?.address),
    citizenshipNumber: preferText(member?.citizenshipNumber, vehicle?.citizenshipNumber),
    branch: preferText(member?.branchName, vehicle?.branch),
    vehicleStatus,
    membershipStatus,
    billingStatus,
    isActive: Boolean(member?.isActive),
    isDisplaced,
    displacedReason: preferText(member?.displacedReason, vehicle?.displacedReason) || null,
    displacedAt: preferText(member?.displacedAt) || null,
    displacedBy: preferText(member?.displacedBy) || null,
    isBlacklisted,
    blacklistedReason: preferText(member?.blacklistedReason, vehicle?.blacklistedReason) || null,
    blacklistedAt: preferText(member?.blacklistedAt) || null,
    blacklistedBy: preferText(member?.blacklistedBy) || null,
    blacklistSource: preferText(member?.blacklistSource) || (hasRealMemberNumber ? 'billing-member' : 'tqms'),
    blacklistRemovalReason: preferText(member?.blacklistRemovalReason) || null,
    tags,
    billNumber: preferText(member?.billNumber),
    billingDate: preferText(member?.billingDate),
    periodStart: preferText(member?.periodStart),
    expiryDate: preferText(member?.expiryDate),
    fiscalYearName: preferText(member?.fiscalYearName, member?.fiscalYear),
    billIssuer: preferText(member?.billIssuer),
  };
}

export function mergeVehicleInformationRows(
  vehicles: readonly TqmsRegistryVehicle[],
  members: readonly MemberListRecord[],
  options: { includeUnmatchedMembers?: boolean } = {},
): VehicleInformationRow[] {
  const membersByResourceId = new Map<string, MemberListRecord>();
  const membersByVehicleId = new Map<string, MemberListRecord>();
  const membersByPlate = new Map<string, MemberListRecord[]>();

  for (const member of members) {
    const resId = (member.vehicleResourceId ?? member.cacheId ?? '').trim();
    if (resId && !membersByResourceId.has(resId)) {
      membersByResourceId.set(resId, member);
    }
    const vId = member.vehicleId.trim();
    if (vId && !membersByVehicleId.has(vId)) {
      membersByVehicleId.set(vId, member);
    }
    const plate = normalizePlate(member.vehicleNumber);
    if (plate) {
      const bucket = membersByPlate.get(plate) ?? [];
      bucket.push(member);
      membersByPlate.set(plate, bucket);
    }
  }

  const matchedMembers = new Set<MemberListRecord>();
  const rows: VehicleInformationRow[] = [];

  for (const vehicle of vehicles) {
    let matched: MemberListRecord | null = null;
    const resId = vehicle.id.trim();
    if (resId && membersByResourceId.has(resId)) {
      const candidate = membersByResourceId.get(resId)!;
      if (canMatchVehicleAndMember(vehicle, candidate)) {
        matched = candidate;
      }
    }
    if (!matched && vehicle.vehicleId.trim() && membersByVehicleId.has(vehicle.vehicleId.trim())) {
      const candidate = membersByVehicleId.get(vehicle.vehicleId.trim())!;
      if (canMatchVehicleAndMember(vehicle, candidate)) {
        matched = candidate;
      }
    }
    if (!matched) {
      const plate = normalizePlate(vehicle.normalizedVehicleNumber || vehicle.vehicleNumber);
      if (plate) {
        const candidates = membersByPlate.get(plate) ?? [];
        matched = candidates.find((candidate) => canMatchVehicleAndMember(vehicle, candidate)) ?? null;
      }
    }
    if (matched) matchedMembers.add(matched);
    rows.push(buildVehicleInformationRow(vehicle, matched));
  }

  if (options.includeUnmatchedMembers) {
    for (const member of members) {
      if (matchedMembers.has(member)) continue;
      rows.push(buildVehicleInformationRow(null, member));
    }
  }

  return rows;
}
