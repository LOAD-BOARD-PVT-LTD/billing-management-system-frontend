import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import type {
  VehicleCategoryCreateInput,
  VehicleCategoryCreateRequest,
  VehicleCategoryUpdateInput,
} from '@/features/vehicle/type/types/vehicle-type.types';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { ApiError, isApiError } from '@/lib/api/errors';
import { fetchAllResourceRows } from '@/lib/api/stream-resource';
import {
  parseVehicleCategoryCreateResponse,
  parseVehicleCategoryListResponse,
  parseVehicleCategoryUpdateRequest,
  vehicleCategoryCreateRequestSchema,
} from '@/features/vehicle/type/schemas/vehicle-type.schema';

export async function fetchVehicleTypes(): Promise<VehicleTypeRecord[]> {
  const payload = await fetchAllResourceRows(endpoints.resources.vehicleCategory);
  return parseVehicleCategoryListResponse(payload);
}

function normalizeVehicleTypeMutationError(error: unknown, categoryName: string): never {
  const duplicateMessage = `"${categoryName.trim()}" सवारी श्रेणी पहिले नै अवस्थित छ। डुप्लिकेट श्रेणी नाम प्रयोग गर्न मिल्दैन।`;
  if (isApiError(error) && error.status === 409) {
    throw new ApiError(duplicateMessage, 409, error.detail, error.code ?? 'CONFLICT', error.payload);
  }
  if (error instanceof Error && /\(409\)|\bCONFLICT\b/iu.test(error.message)) {
    throw new ApiError(duplicateMessage, 409, error.message, 'CONFLICT');
  }
  throw error;
}

export async function createVehicleType(payload: VehicleCategoryCreateInput): Promise<VehicleTypeRecord> {
  const requestBody: VehicleCategoryCreateRequest = vehicleCategoryCreateRequestSchema.parse({
    inner_content: {
      category: payload.category,
      vehicle_types: payload.selectedTypeIds,
    },
  });

  try {
    const payloadFromServer = await apiClient.post<unknown>(endpoints.resources.vehicleCategory.create(), requestBody);
    const resource = parseVehicleCategoryCreateResponse(payloadFromServer);

    return {
      id: String(resource.id),
      category: resource.inner_content.category,
      vehicleTypes: resource.inner_content.vehicle_types.map((vehicleType) => vehicleType.trim()).filter(Boolean),
    };
  } catch (error) {
    normalizeVehicleTypeMutationError(error, payload.category);
  }
}

export async function updateVehicleType(id: string | number, payload: VehicleCategoryUpdateInput): Promise<void> {
  const normalizedId = typeof id === 'number' ? id : /^\d+$/u.test(id) ? Number(id) : id;
  const requestBody = parseVehicleCategoryUpdateRequest({
    id: normalizedId,
    resource_name: 'VehicleCategoryResource',
    inner_content: {
      category_name: payload.categoryName,
      category: payload.categoryName,
      vehicle_types: payload.vehicleTypes,
    },
    external_content: null,
  });

  try {
    await apiClient.put<void>(endpoints.resources.vehicleCategory.update(id), requestBody);
  } catch (error) {
    normalizeVehicleTypeMutationError(error, payload.categoryName);
  }
}
