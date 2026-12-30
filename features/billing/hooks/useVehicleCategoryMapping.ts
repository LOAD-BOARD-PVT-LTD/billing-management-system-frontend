'use client';

import { useMemo } from 'react';
import { useTqmsVehicleTypes } from '@/features/vehicle/mappings/tqms-vehicle-type/hooks/useTqmsVehicleTypes';
import { useVehicleTypes } from '@/features/vehicle/type/hooks/useVehicleTypes';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import {
	findMappedVehicleCategory,
	resolveVehicleCategoryMapping,
} from '@/features/billing/utils/vehicle-category-mapping';
import type { BillingVehicle } from '../model/types';
import { toEnglishDigits } from '@/utils/numbers';

export type VehicleCategoryMappingState = 'checking' | 'mapped' | 'not_mapped' | 'error';

function normalize(value: string) {
	return toEnglishDigits(value).normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

function normalizeCompact(value: string) {
	return normalize(value).replace(/[^\p{L}\p{N}]+/gu, '');
}

export function useVehicleCategoryMapping(vehicle: BillingVehicle) {
	const vehicleTypeId = vehicle.tqmsVehicleTypeId.trim();
	const directCategoryId = vehicle.vehicleCategoryId?.trim() ?? '';
	const {
		records: categories,
		isLoading: isLoadingCategories,
		isSaving,
		loadError: categoryLoadError,
		reload: reloadCategories,
		update,
	} = useVehicleTypes();
	const resolution = useMemo(
		() => resolveVehicleCategoryMapping({
			categories,
			directCategoryId,
			vehicleType: vehicle.vehicleType,
			vehicleTypeId,
			vehicleCategoryName: vehicle.vehicleCategoryName,
			isLoadingCategories,
		}),
		[categories, directCategoryId, isLoadingCategories, vehicle.vehicleCategoryName, vehicle.vehicleType, vehicleTypeId],
	);
	const needsTqmsLookup = resolution.needsTqmsLookup;
	const {
		data: tqmsTypes,
		isLoading: isLoadingTqmsTypes,
		loadError: tqmsLoadError,
		reload: reloadTqmsTypes,
		sync: syncTqmsTypes,
	} = useTqmsVehicleTypes(needsTqmsLookup);

	const tqmsType = useMemo(() => {
		const vehicleTypeName = normalize(vehicle.vehicleType);
		const vehicleTypeNameCompact = normalizeCompact(vehicle.vehicleType);
		const normalizedTypeId = normalize(vehicleTypeId);
		return tqmsTypes.find((type) =>
			[type.id, type.name, type.code].some((value) => {
				const normVal = normalize(value);
				if (!normVal) return false;
				return normVal === normalizedTypeId
					|| normVal === vehicleTypeName
					|| (vehicleTypeNameCompact !== '' && normalizeCompact(value) === vehicleTypeNameCompact);
			}),
		) ?? null;
	}, [tqmsTypes, vehicle.vehicleType, vehicleTypeId]);
	const fallbackVehicleType = vehicle.vehicleType.trim();
	const resolvedVehicleTypeId = vehicleTypeId
		|| tqmsType?.id
		|| (fallbackVehicleType && fallbackVehicleType !== 'सवारी प्रकार उपलब्ध छैन' ? fallbackVehicleType : '');

	const mappedCategory = useMemo(
		() => (
			resolution.resolvedCategory
			?? findMappedVehicleCategory(
				categories,
				resolvedVehicleTypeId,
				[tqmsType?.code ?? '', tqmsType?.name ?? '', vehicle.vehicleType],
			)
		),
		[categories, resolution.resolvedCategory, resolvedVehicleTypeId, tqmsType, vehicle.vehicleType],
	);

	const isChecking = (isLoadingCategories && !resolution.provisionalCategory)
		|| (needsTqmsLookup && isLoadingTqmsTypes);
	const error = categoryLoadError
		? `बिलिङ सवारी श्रेणी लोड गर्न सकिएन: ${categoryLoadError}`
		: needsTqmsLookup && tqmsLoadError
			? `TQMS सवारी प्रकार लोड गर्न सकिएन: ${tqmsLoadError}`
			: !isChecking && !resolvedVehicleTypeId && !mappedCategory
				? `“${vehicle.vehicleType}” सवारी प्रकारको TQMS ID भेटिएन। TQMS प्रकार सूची सिंक गर्नुहोस्।`
				: null;
	const state: VehicleCategoryMappingState = isChecking
		? 'checking'
		: error
			? 'error'
			: mappedCategory
				? 'mapped'
				: 'not_mapped';

	const mapToCategory = async (category: VehicleTypeRecord) => {
		if (!resolvedVehicleTypeId) {
			throw new Error('यो सवारीको TQMS प्रकार पुष्टि नभएसम्म नक्साङ्कन गर्न सकिँदैन।');
		}

		const assignedCategory = categories.find((candidate) =>
			candidate.id !== category.id
			&& candidate.vehicleTypes.some((mappedType) => normalize(mappedType) === normalize(resolvedVehicleTypeId)),
		);
		if (assignedCategory) {
			throw new Error(`यो TQMS प्रकार पहिले नै ${assignedCategory.category} श्रेणीमा म्याप गरिएको छ।`);
		}

		await update(category.id, {
			categoryName: category.category,
			vehicleTypes: [...new Set([...category.vehicleTypes, resolvedVehicleTypeId])],
		});

		const refreshed = await reloadCategories();
		const mappingIsSaved = refreshed.data?.some((record) =>
			record.id === category.id
			&& record.vehicleTypes.some((typeId) => normalize(typeId) === normalize(resolvedVehicleTypeId)),
		);
		if (!mappingIsSaved) {
			throw new Error('नक्साङ्कन सुरक्षित भएको पुष्टि हुन सकेन। श्रेणी पुनः लोड गरेर फेरि जाँच गर्नुहोस्।');
		}
	};

	return {
		state,
		error,
		categories,
		tqmsType: tqmsType ?? (resolvedVehicleTypeId ? {
			id: resolvedVehicleTypeId,
			name: vehicle.vehicleType,
			code: resolvedVehicleTypeId,
		} : null),
		mappedCategory,
		isSaving,
		reloadCategories,
		reloadTqmsTypes,
		syncTqmsTypes,
		mapToCategory,
	};
}
