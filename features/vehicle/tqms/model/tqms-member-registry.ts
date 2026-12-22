export interface TqmsRegistryVehicle {
  id: string;
  vehicleId: string;
  memberNumber?: string;
  vehicleNumber: string;
  normalizedVehicleNumber: string;
  vehicleType: string;
  billingCategory?: string;
  tqmsVehicleType?: string;
  vehicleOwnerName: string;
  operatorName: string | null;
  paperOwnerName?: string | null;
  phone: string;
  branch: string;
  status: string;
  address: string;
  citizenshipNumber: string;
  isDummyPhoneUsed: boolean;
  isBlacklisted?: boolean;
  isDisplaced?: boolean;
  blacklistedReason?: string | null;
  displacedReason?: string | null;
  tags?: string[];
}