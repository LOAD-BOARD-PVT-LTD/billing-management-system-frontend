import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	findMappedVehicleCategory,
	resolveVehicleCategoryMapping,
} from '@/features/billing/utils/vehicle-category-mapping';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';

const categories: VehicleTypeRecord[] = [
	{ id: 'category-truck', category: 'Truck', vehicleTypes: ['type-1'] },
	{ id: 'category-bus', category: 'Bus', vehicleTypes: ['type-2'] },
];

describe('Vehicle category billing gate mapping lookup', () => {
	it('finds the category mapped to the selected TQMS vehicle type ID', () => {
		assert.equal(findMappedVehicleCategory(categories, ' type-1 ')?.id, 'category-truck');
	});

	it('does not treat an unmapped vehicle type as billable', () => {
		assert.equal(findMappedVehicleCategory(categories, 'type-3'), null);
		assert.equal(findMappedVehicleCategory(categories, ''), null);
	});

	it('resolves an existing mapping when TQMS search returns the display name instead of its mapped ID', () => {
		assert.equal(findMappedVehicleCategory(categories, 'new-tqms-id', ['type-1'])?.id, 'category-truck');
	});

	it('does not guess when a legacy display-name mapping matches multiple categories', () => {
		const ambiguousCategories = [
			{ id: 'category-truck', category: 'Truck', vehicleTypes: ['Truck'] },
			{ id: 'category-truck-2', category: 'Truck 2', vehicleTypes: ['Truck'] },
		];
		assert.equal(findMappedVehicleCategory(ambiguousCategories, '', ['Truck']), null);
	});

	it('prioritizes directCategoryId and normalized vehicleType name over legacy numeric IDs in other categories', () => {
		const liveLikeCategories: VehicleTypeRecord[] = [
			{ id: '14', category: 'Heavy', vehicleTypes: ['trailer 6 wheeler 10 ton', '3'] },
			{ id: '3', category: 'Tipper', vehicleTypes: ['Tipper 10 wheeler', 'abc'] },
		];

		const withDirectId = resolveVehicleCategoryMapping({
			categories: liveLikeCategories,
			directCategoryId: '3',
			vehicleType: 'ABC',
			vehicleTypeId: '3',
			vehicleCategoryName: 'Tipper',
			isLoadingCategories: false,
		});
		assert.equal(withDirectId.resolvedCategory?.id, '3');
		assert.equal(withDirectId.resolvedCategory?.category, 'Tipper');
		assert.equal(withDirectId.needsTqmsLookup, false);

		const withoutDirectId = resolveVehicleCategoryMapping({
			categories: liveLikeCategories,
			directCategoryId: '',
			vehicleType: 'ABC',
			vehicleTypeId: '3',
			isLoadingCategories: false,
		});
		assert.equal(withoutDirectId.resolvedCategory?.id, '3');
		assert.equal(withoutDirectId.resolvedCategory?.category, 'Tipper');
		assert.equal(withoutDirectId.needsTqmsLookup, false);
	});

	it('returns provisional category and skips TQMS lookup while categories are loading when directCategoryId is present', () => {
		const whileLoadingWithId = resolveVehicleCategoryMapping({
			categories: [],
			directCategoryId: '3',
			vehicleType: 'ABC',
			vehicleTypeId: '3',
			vehicleCategoryName: 'Tipper',
			isLoadingCategories: true,
		});
		assert.equal(whileLoadingWithId.provisionalCategory?.id, '3');
		assert.equal(whileLoadingWithId.provisionalCategory?.category, 'Tipper');
		assert.equal(whileLoadingWithId.resolvedCategory?.id, '3');
		assert.equal(whileLoadingWithId.needsTqmsLookup, false);

		const whileLoadingWithoutId = resolveVehicleCategoryMapping({
			categories: [],
			directCategoryId: '',
			vehicleType: 'ABC',
			vehicleTypeId: '3',
			isLoadingCategories: true,
		});
		assert.equal(whileLoadingWithoutId.resolvedCategory, null);
		assert.equal(whileLoadingWithoutId.needsTqmsLookup, false);
	});

	it('requests TQMS lookup only after categories finish loading without a match', () => {
		const unresolved = resolveVehicleCategoryMapping({
			categories,
			directCategoryId: '',
			vehicleType: 'Unmapped Type',
			vehicleTypeId: '',
			isLoadingCategories: false,
		});
		assert.equal(unresolved.resolvedCategory, null);
		assert.equal(unresolved.needsTqmsLookup, true);
	});

	it('matches punctuation/hyphen/digit variants and vehicleCategoryName without triggering mapping popup', () => {
		const variantCategories: VehicleTypeRecord[] = [
			{ id: 'cat-1', category: 'Heavy Tipper', vehicleTypes: ['Tipper-10 Wheeler', 'BA 111 JHA 2222'] },
		];

		assert.equal(
			findMappedVehicleCategory(variantCategories, '', ['Tipper 10 Wheeler'])?.id,
			'cat-1',
		);
		assert.equal(
			findMappedVehicleCategory(variantCategories, '', ['BA-१११-JHA-२२२२'])?.id,
			'cat-1',
		);

		const resolvedByCategoryName = resolveVehicleCategoryMapping({
			categories: variantCategories,
			directCategoryId: '',
			vehicleType: 'Unknown Variant',
			vehicleTypeId: '',
			vehicleCategoryName: 'Heavy Tipper',
			isLoadingCategories: false,
		});
		assert.equal(resolvedByCategoryName.resolvedCategory?.id, 'cat-1');
		assert.equal(resolvedByCategoryName.needsTqmsLookup, false);
	});
});
