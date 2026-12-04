export type VehicleHistoryChangeType =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'IDENTITY_CHANGE'
  | 'VEHICLE_NUMBER_CHANGE'
  | 'SYNC';

export interface VehicleHistoryChangedField {
  field: string;
  before: unknown;
  after: unknown;
}

export interface VehicleHistoryEntry {
  id: string;
  vehicleId: string;
  vehicleNumber: string;
  previousVehicleNumber: string;
  event: string;
  actorName: string;
  remarks: string;
  timestamp: string;
  raw: Record<string, unknown>;
}

export interface RecordVehicleHistoryInput {
  vehicleUid?: string;
  previousDbId?: string | number;
  newDbId?: string | number;
  previousVehicleId?: string | number;
  newVehicleId?: string | number;
  previousVehicleNumber?: string;
  newVehicleNumber?: string;
  changeType?: VehicleHistoryChangeType;
  reason?: string;
  changedBy?: string;
  timestamp?: string;
  changedFields?: VehicleHistoryChangedField[];
  snapshot?: Record<string, unknown>;
  vehicleId?: string | number;
  vehicleNumber?: string;
  event?: string;
  remarks?: string;
  [key: string]: unknown;
}
