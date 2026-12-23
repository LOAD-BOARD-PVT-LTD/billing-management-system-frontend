import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import { toEnglishDigits } from '@/utils/numbers';

function normalize(value: string): string {
	return toEnglishDigits(value)
		.normalize('NFKC')
		.trim()
		.replace(/\s+/gu, ' ')
		.toLocaleLowerCase();
}

function normalizeCompact(value: string): string {
	return normalize(value).replace(/[^\p{L}\p{N}]+/gu, '');
}

export function findMappedVehicleCategory(
	categories: VehicleTypeRecord[],
	vehicleTypeId: string,
	vehicleTypeAliases: readonly string[] = [],
): VehicleTypeRecord | null {
	const normalizedTypeId = normalize(vehicleTypeId);
	const directMatch = normalizedTypeId ? categories.find((category) => (
		category.vehicleTypes.some((mappedType) => normalize(mappedType) === normalizedTypeId)
	)) : null;
	if (directMatch) return directMatch;

	for (const alias of vehicleTypeAliases) {
		const normalizedAlias = normalize(alias);
		if (!normalizedAlias) continue;

		const aliasMatches = categories.filter((category) => (
			category.vehicleTypes.some((mappedType) => normalize(mappedType) === normalizedAlias)
		));
		if (aliasMatches.length > 1) return null;
		if (aliasMatches.length === 1) return aliasMatches[0];
	}

	// Fallback: match punctuation/hyphen-insensitive forms uniquely across category vehicle types.
	for (const candidate of [vehicleTypeId, ...vehicleTypeAliases]) {
		const compactCandidate = normalizeCompact(candidate);
		if (!compactCandidate) continue;
		const compactMatches = categories.filter((category) => (
			category.vehicleTypes.some((mappedType) => normalizeCompact(mappedType) === compactCandidate)
		));
		if (compactMatches.length === 1) return compactMatches[0];
	}
	return null;
}

export interface VehicleCategoryResolutionInput {
	categories: VehicleTypeRecord[];
	directCategoryId?: string;
	vehicleType: string;
	vehicleTypeId: string;
	vehicleCategoryName?: string;
	isLoadingCategories: boolean;
}

export interface VehicleCategoryResolutionResult {
	directOrNameCategory: VehicleTypeRecord | null;
	resolvedCategory: VehicleTypeRecord | null;
	provisionalCategory: VehicleTypeRecord | null;
	needsTqmsLookup: boolean;
}

export function resolveVehicleCategoryMapping(
	input: VehicleCategoryResolutionInput,
): VehicleCategoryResolutionResult {
	const directCategoryId = input.directCategoryId?.trim() ?? '';
	const vehicleTypeId = input.vehicleTypeId.trim();
	const normalizedCategoryName = normalize(input.vehicleCategoryName ?? '');

	const directCategoryById = directCategoryId
		? input.categories.find((category) => category.id === directCategoryId) ?? null
		: null;
	const directCategoryByName = normalizedCategoryName
		? input.categories.find((category) => normalize(category.category) === normalizedCategoryName) ?? null
		: null;
	const nameMappedCategory = findMappedVehicleCategory(input.categories, '', [input.vehicleType]);
	const typeIdMappedCategory = findMappedVehicleCategory(input.categories, vehicleTypeId);
	const directOrNameCategory = directCategoryById ?? directCategoryByName ?? nameMappedCategory ?? typeIdMappedCategory;
	const provisionalCategory: VehicleTypeRecord | null = (
		input.isLoadingCategories && directCategoryId
			? {
				id: directCategoryId,
				category: input.vehicleCategoryName?.trim() || input.vehicleType,
				vehicleTypes: vehicleTypeId ? [vehicleTypeId] : [],
			}
			: null
	);
	const resolvedCategory = directOrNameCategory ?? provisionalCategory;
	const needsTqmsLookup = !input.isLoadingCategories && !resolvedCategory;

	return {
		directOrNameCategory,
		resolvedCategory,
		provisionalCategory,
		needsTqmsLookup,
	};
}
