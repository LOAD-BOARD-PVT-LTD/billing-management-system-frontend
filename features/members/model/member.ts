import type { StoredFileReference } from '@/shared/files';

export type MemberStatus = 'ACTIVE' | 'NEW' | 'INACTIVE' | 'DISPLACED' | 'BLACKLISTED';

export interface MemberResourceRecord {
  id: string;
  vehicleId: string;
  vehicleNumber: string;
  status: string;
  isDisplaced: boolean;
  isBlacklisted: boolean;
  reason: string;
  taggedAt: string;
  performedBy: string | null;
  createdForDisplacement: boolean;
  statusBeforeDisplaced: string;
  attachments?: StoredFileReference[];
  resource: Record<string, unknown>;
  innerContent: Record<string, unknown>;
}

export interface MemberListRecord {
  vehicleId: string;
  vehicleResourceId?: string;
  cacheId?: string;
  memberNumber: string;
  vehicleNumber: string;
  tqmsVehicleType: string;
  ownerName: string;
  sanchalakName: string;
  sawariDhaniName: string;
  paperOwnerName?: string;
  citizenshipNumber?: string;
  ownerCount: number;
  phone: string;
  email?: string;
  address: string;
  registrationDate?: string;
  vehicleType: string;
  branchName: string;
  branchCode: string;
  fiscalYear: string;
  fiscalYearName: string;
  billingDate: string;
  periodStart: string;
  expiryDate: string;
  billNumber: string;
  billIssuer: string;
  paidAt: string;
  totalAmount: number;
  isActive: boolean;
  isNew: boolean;
  isDisplaced: boolean;
  isBlacklisted: boolean;
  displacedReason?: string | null;
  displacedAt?: string | null;
  displacedBy?: string | null;
  blacklistedReason?: string | null;
  blacklistedAt?: string | null;
  blacklistedBy?: string | null;
  blacklistSource?: string | null;
  blacklistRemovalReason?: string | null;
  billingStatus: MemberStatus;
  status: MemberStatus;
  tags?: string[];
}

export type MemberResourceInput = {
  vehicleId: string;
  vehicleNumber: string;
  vehicleResourceId?: string;
  reason: string;
  taggedAt: string;
  performedBy: string | null;
};
