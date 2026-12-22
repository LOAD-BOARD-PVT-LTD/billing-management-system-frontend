import type { MemberStatus } from '@/features/members/model/member';

export type VehicleInformationFilter = 'all' | 'members' | 'non-members' | 'blacklisted' | 'displaced';

export type VehicleMembershipStatus = MemberStatus | 'NON_MEMBER';

export interface VehicleInformationRow {
  id: string;
  vehicleResourceId: string;
  vehicleId: string;
  memberNumber: string;
  vehicleNumber: string;
  vehicleType: string;
  tqmsVehicleType: string;
  billingCategory: string;
  ownerName: string;
  sanchalakName: string;
  paperOwnerName: string;
  ownerCount: number;
  phone: string;
  isDummyPhoneUsed: boolean;
  address: string;
  citizenshipNumber: string;
  branch: string;
  vehicleStatus: string;
  membershipStatus: VehicleMembershipStatus;
  billingStatus: MemberStatus | 'NON_MEMBER';
  isActive: boolean;
  isDisplaced: boolean;
  displacedReason: string | null;
  displacedAt: string | null;
  displacedBy: string | null;
  isBlacklisted: boolean;
  blacklistedReason: string | null;
  blacklistedAt: string | null;
  blacklistedBy: string | null;
  blacklistSource: string | null;
  blacklistRemovalReason: string | null;
  tags: string[];
  billNumber: string;
  billingDate: string;
  periodStart: string;
  expiryDate: string;
  fiscalYearName: string;
  billIssuer: string;
}

export interface VehicleInformationPageData {
  rows: VehicleInformationRow[];
  total: number;
  page: number;
  pageSize: number;
  filter: VehicleInformationFilter;
  lastSyncedAt: string;
}
