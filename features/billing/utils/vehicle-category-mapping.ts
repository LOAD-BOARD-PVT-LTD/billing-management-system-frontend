import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';

function normalize(value: string): string {
	return value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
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
	return null;
}
