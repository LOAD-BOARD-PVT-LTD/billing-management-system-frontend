import { z } from 'zod';

import type {
  VehicleCategoryResourceResponse,
  VehicleCategoryUpdateRequest,
  VehicleTypeRecord,
} from '@/features/vehicle/type/types/vehicle-type.types';
import type { VehicleTypeFormValues } from '@/features/vehicle/type/types/vehicle-type.types';

const vehicleCategoryInnerContentSchema = z
  .object({
    category: z.string().trim().min(1).optional(),
    category_name: z.string().trim().min(1).optional(),
    vehicle_types: z.array(z.string().trim()).optional().default([]),
  })
  .transform((value) => {
    const category = value.category_name ?? value.category;

    if (!category) {
      throw new Error('Vehicle category name is required.');
    }

    return {
      category,
      vehicle_types: (value.vehicle_types ?? []).map((vehicleType) => vehicleType.trim()).filter(Boolean),
    };
  });

export const vehicleCategoryResourceResponseSchema = z.object({
  id: z.union([z.number(), z.string().trim().min(1)]),
  resource_name: z.string().trim().min(1),
  inner_content: vehicleCategoryInnerContentSchema,
  external_content: z.unknown().nullable(),
});

export const vehicleCategoryListResponseSchema = z.array(vehicleCategoryResourceResponseSchema);

export const vehicleCategoryCreateRequestSchema = z.object({
  inner_content: z.object({
    category: z.string().trim().min(1, 'सवारी श्रेणी आवश्यक छ।'),
    vehicle_types: z.array(z.string().trim().min(1)).min(1, 'कम्तिमा एउटा TQMS प्रकार चयन गर्नुहोस्।'),
  }),
});

export const vehicleCategoryUpdateRequestSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().trim().min(1)]),
  resource_name: z.literal('VehicleCategoryResource'),
  inner_content: z.object({
    category_name: z.string().trim().min(1, 'सवारी श्रेणी आवश्यक छ।'),
    category: z.string().trim().min(1).optional(),
    vehicle_types: z.array(z.string().trim().min(1)),
  }),
  external_content: z.null(),
});

export function parseVehicleCategoryUpdateRequest(value: unknown): VehicleCategoryUpdateRequest {
  const result = vehicleCategoryUpdateRequestSchema.safeParse(value);
  if (!result.success) {
    const details = result.error.issues[0]?.message ?? 'Invalid update request';
    throw new Error(`Invalid vehicle category update: ${details}`);
  }

  return result.data;
}

export function parseVehicleCategoryListResponse(value: unknown): VehicleTypeRecord[] {
  const result = vehicleCategoryListResponseSchema.safeParse(value);
  if (!result.success) {
    const details = result.error.issues[0]?.message ?? 'Invalid response format';
    throw new Error(`Could not read vehicle categories: ${details}`);
  }

  return result.data.map((resource) => ({
    id: String(resource.id),
    category: resource.inner_content.category,
    vehicleTypes: resource.inner_content.vehicle_types.map((vehicleType) => vehicleType.trim()).filter(Boolean),
  }));
}

export function parseVehicleCategoryCreateResponse(value: unknown): VehicleCategoryResourceResponse {
  const result = vehicleCategoryResourceResponseSchema.safeParse(value);
  if (!result.success) {
    const details = result.error.issues[0]?.message ?? 'Invalid response format';
    throw new Error(`Vehicle category was created, but the response was invalid: ${details}`);
  }

  return result.data;
}

export function validateVehicleTypeForm(values: VehicleTypeFormValues) {
  const errors: Partial<Record<'category' | 'selectedTypeIds' | 'code', string>> = {};

  const category = values.category.trim();

  if (!category) {
    errors.category = 'सवारी श्रेणी आवश्यक छ।';
  }

  if (!values.selectedTypeIds.length) {
    errors.selectedTypeIds = 'कम्तिमा एउटा TQMS प्रकार चयन गर्नुहोस्।';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function findConflictingVehicleTypeAssignments(
  selectedTypeIds: readonly string[],
  assignedTypeCategories: Readonly<Record<string, string>>,
  existingOwnTypeIds: readonly string[] = [],
): string[] {
  const existingOwnSet = new Set(existingOwnTypeIds.map((value) => value.trim().toLocaleLowerCase()));

  return selectedTypeIds.flatMap((typeId) => {
    const normalizedTypeId = typeId.trim().toLocaleLowerCase();
    if (existingOwnSet.has(normalizedTypeId)) return [];
    const category = assignedTypeCategories[normalizedTypeId];
    return category ? [`${typeId} (${category})`] : [];
  });
}

export function normalizeVehicleCategoryName(value: string): string {
  return value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

export function findExactVehicleCategoryByName(
  records: readonly VehicleTypeRecord[],
  categoryName: string,
  excludeId?: string,
): VehicleTypeRecord | null {
  const normalizedTarget = normalizeVehicleCategoryName(categoryName);
  if (!normalizedTarget) return null;

  const matches = records.filter(
    (record) => record.id !== excludeId && normalizeVehicleCategoryName(record.category) === normalizedTarget,
  );
  if (!matches.length) return null;

  const trimmedTarget = categoryName.trim();
  return matches.find((record) => record.category.trim() === trimmedTarget) ?? matches[0];
}

export function mergeVehicleTypeAssignments(
  existingTypes: readonly string[],
  incomingTypes: readonly string[],
): { mergedTypes: string[]; addedTypes: string[] } {
  const seen = new Set<string>();
  const mergedTypes: string[] = [];
  const addedTypes: string[] = [];

  for (const rawType of existingTypes) {
    const cleaned = rawType.trim();
    if (!cleaned) continue;
    const normalized = cleaned.toLocaleLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    mergedTypes.push(cleaned);
  }

  for (const rawType of incomingTypes) {
    const cleaned = rawType.trim();
    if (!cleaned) continue;
    const normalized = cleaned.toLocaleLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    mergedTypes.push(cleaned);
    addedTypes.push(cleaned);
  }

  return { mergedTypes, addedTypes };
}

export type VehicleCategorySavePlan =
  | {
      action: 'create';
      categoryName: string;
      vehicleTypes: string[];
    }
  | {
      action: 'update';
      targetId: string;
      categoryName: string;
      vehicleTypes: string[];
    }
  | {
      action: 'shift-to-existing';
      target: VehicleTypeRecord;
      categoryName: string;
      vehicleTypes: string[];
      addedTypes: string[];
    };

function buildAssignedTypeCategories(
  records: readonly VehicleTypeRecord[],
  excludeId?: string,
): Record<string, string> {
  const assignments: Record<string, string> = {};
  records.forEach((record) => {
    if (record.id === excludeId) return;
    record.vehicleTypes.forEach((typeId) => {
      const normalized = typeId.trim().toLocaleLowerCase();
      if (normalized) {
        assignments[normalized] = record.category;
      }
    });
  });
  return assignments;
}

export function resolveVehicleCategorySavePlan(params: {
  records: readonly VehicleTypeRecord[];
  editingRecord: VehicleTypeRecord | null;
  category: string;
  selectedTypeIds: readonly string[];
}): VehicleCategorySavePlan {
  const categoryName = params.category.trim();
  if (!categoryName) {
    throw new Error('सवारी श्रेणी आवश्यक छ।');
  }

  const selectedTypeIds = params.selectedTypeIds.map((typeId) => typeId.trim()).filter(Boolean);
  if (!selectedTypeIds.length) {
    throw new Error('कम्तिमा एउटा TQMS प्रकार चयन गर्नुहोस्।');
  }

  const normalizedTypeIds = selectedTypeIds.map((typeId) => typeId.toLocaleLowerCase());
  if (new Set(normalizedTypeIds).size !== normalizedTypeIds.length) {
    throw new Error('एउटै TQMS प्रकारलाई एकभन्दा बढी पटक चयन गर्न मिल्दैन।');
  }

  const { editingRecord, records } = params;

  if (editingRecord) {
    const isRenaming =
      normalizeVehicleCategoryName(categoryName) !== normalizeVehicleCategoryName(editingRecord.category);
    if (isRenaming) {
      const duplicate = findExactVehicleCategoryByName(records, categoryName, editingRecord.id);
      if (duplicate) {
        throw new Error(`"${duplicate.category}" सवारी श्रेणी पहिले नै अवस्थित छ। डुप्लिकेट श्रेणी नाम प्रयोग गर्न मिल्दैन।`);
      }
    }

    const assignedTypeCategories = buildAssignedTypeCategories(records, editingRecord.id);
    const conflicts = findConflictingVehicleTypeAssignments(
      selectedTypeIds,
      assignedTypeCategories,
      editingRecord.vehicleTypes,
    );
    if (conflicts.length) {
      throw new Error(`यी TQMS प्रकार अन्य सवारी श्रेणीमा म्याप छन्: ${conflicts.join(', ')}।`);
    }

    return {
      action: 'update',
      targetId: editingRecord.id,
      categoryName,
      vehicleTypes: [...selectedTypeIds],
    };
  }

  const exactMatch = findExactVehicleCategoryByName(records, categoryName);
  if (exactMatch) {
    const assignedWithoutTarget = buildAssignedTypeCategories(records, exactMatch.id);
    const conflicts = findConflictingVehicleTypeAssignments(
      selectedTypeIds,
      assignedWithoutTarget,
      exactMatch.vehicleTypes,
    );
    if (conflicts.length) {
      throw new Error(`यी TQMS प्रकार अन्य सवारी श्रेणीमा म्याप छन्: ${conflicts.join(', ')}।`);
    }

    const { mergedTypes, addedTypes } = mergeVehicleTypeAssignments(exactMatch.vehicleTypes, selectedTypeIds);
    if (addedTypes.length === 0) {
      throw new Error(`चयन गरिएका TQMS प्रकार पहिले नै "${exactMatch.category}" श्रेणीमा म्याप छन्।`);
    }

    return {
      action: 'shift-to-existing',
      target: exactMatch,
      categoryName: exactMatch.category,
      vehicleTypes: mergedTypes,
      addedTypes,
    };
  }

  const assignedTypeCategories = buildAssignedTypeCategories(records);
  const conflicts = findConflictingVehicleTypeAssignments(selectedTypeIds, assignedTypeCategories, []);
  if (conflicts.length) {
    throw new Error(`यी TQMS प्रकार अन्य सवारी श्रेणीमा म्याप छन्: ${conflicts.join(', ')}।`);
  }

  return {
    action: 'create',
    categoryName,
    vehicleTypes: [...selectedTypeIds],
  };
}
