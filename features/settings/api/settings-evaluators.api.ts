import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';

export interface CalculateVatV1Input {
  items: Array<{
    entityId?: string | number;
    billingEntityId?: string | number;
    amount: number;
  }>;
  subtotal?: number;
  discount?: number;
  [key: string]: unknown;
}

export interface EvaluateLinkedFeesV1Input {
  vehicleType?: string;
  vehicleCategoryId?: string | number;
  fiscalYear?: string;
  selectedRuleIds?: Array<string | number>;
  [key: string]: unknown;
}

export function calculateVatV1<T = Record<string, unknown>>(payload: CalculateVatV1Input): Promise<T> {
  return apiClient.post<T>(endpoints.settings.calculateVat, payload);
}

export function fetchVehicleArrearsV1<T = Record<string, unknown>>(
  vehicleNumber: string,
  signal?: AbortSignal,
): Promise<T> {
  return apiClient.get<T>(endpoints.settings.arrears(vehicleNumber.trim()), { signal });
}

export function evaluateLinkedFeesV1<T = Record<string, unknown>>(
  payload: EvaluateLinkedFeesV1Input,
): Promise<T> {
  return apiClient.post<T>(endpoints.settings.evaluateLinkedFees, payload);
}

export function checkReceiptCancellationV1<T = Record<string, unknown>>(
  billId: string | number,
  signal?: AbortSignal,
): Promise<T> {
  return apiClient.get<T>(endpoints.settings.cancellationCheck(billId), { signal });
}

export function checkInsuranceEligibilityV1<T = Record<string, unknown>>(
  vehicleNumber: string,
  signal?: AbortSignal,
): Promise<T> {
  return apiClient.get<T>(endpoints.settings.insuranceEligibility(vehicleNumber.trim()), { signal });
}

export function fetchFiscalYearSelectorV1<T = Record<string, unknown>>(
  signal?: AbortSignal,
): Promise<T> {
  return apiClient.get<T>(endpoints.settings.fiscalYearSelector, { signal });
}

export function checkFiscalYearAccessV1<T = Record<string, unknown>>(
  fiscalYear: string,
  signal?: AbortSignal,
): Promise<T> {
  return apiClient.get<T>(endpoints.settings.fiscalYearAccess(fiscalYear.trim()), { signal });
}

export function fetchDisplacedTaggingV1<T = Record<string, unknown>>(
  signal?: AbortSignal,
): Promise<T> {
  return apiClient.get<T>(endpoints.settings.displacedTagging, { signal });
}
