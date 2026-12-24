export interface VehicleStatusMetadata {
  isBlacklisted: boolean;
  blacklistedReason: string | null;
  blacklistedAt: string | null;
  blacklistedBy?: string | null;
  blacklistRemovalReason?: string | null;
  blacklistSource?: 'billing-member' | 'tqms';
  tags: string[];
  performedBy?: string | null;
  expectedVersion?: number | null;
}

export interface VehicleBlacklistRecord extends VehicleStatusMetadata {
  id: string;
  vehicleResourceId?: string;
  memberNumber?: string;
  billNumber?: string;
  vehicleId: string;
  vehicleNumber: string;
  vehicleType: string;
  ownerName: string;
  phone: string;
  branch: string;
  performedBy: string | null;
}

export { VehicleBlacklistPage } from '@/features/vehicle/blacklist/components/VehicleBlacklistPage';
