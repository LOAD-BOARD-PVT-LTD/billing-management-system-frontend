import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { apiClient } from '@/lib/api/client';
import { updateVehicleType } from '@/features/vehicle/type/api/vehicle-type.api';
import {
  findConflictingVehicleTypeAssignments,
  findExactVehicleCategoryByName,
  mergeVehicleTypeAssignments,
  normalizeVehicleCategoryName,
  parseVehicleCategoryListResponse,
  parseVehicleCategoryUpdateRequest,
  resolveVehicleCategorySavePlan,
} from '@/features/vehicle/type/schemas/vehicle-type.schema';

describe('Vehicle category rename and overlapping mapping resolution', () => {
  test('findConflictingVehicleTypeAssignments allows saving existing overlapping TQMS types on edit while still blocking new conflicts', () => {
    const assignedTypeCategories = {
      'bus 34 seater': 'Bus',
      '20 chakkey truck malbahak': 'Bus',
      '2': 'Heavy',
      '10 ton': 'Tipper',
    };
    const existingOwnTypeIds = ['Bus 34 seater', '20 chakkey truck malbahak', '2', 'Ambulence'];

    // Renaming or trimming items that already belong to the edited record must not fail validation
    assert.deepEqual(
      findConflictingVehicleTypeAssignments(existingOwnTypeIds, assignedTypeCategories, existingOwnTypeIds),
      [],
    );
    assert.deepEqual(
      findConflictingVehicleTypeAssignments(['Bus 34 seater', 'Ambulence'], assignedTypeCategories, existingOwnTypeIds),
      [],
    );

    // Adding a NEW item that is already assigned to another category must still fail
    assert.deepEqual(
      findConflictingVehicleTypeAssignments(
        [...existingOwnTypeIds, '10 Ton'],
        assignedTypeCategories,
        existingOwnTypeIds,
      ),
      ['10 Ton (Tipper)'],
    );

    // Creating a new category (no existingOwnTypeIds) rejects all already-assigned items
    assert.deepEqual(
      findConflictingVehicleTypeAssignments(['Bus 34 seater', '2'], assignedTypeCategories),
      ['Bus 34 seater (Bus)', '2 (Heavy)'],
    );
  });

  test('parseVehicleCategoryListResponse prefers category_name over legacy category and still reads category-only rows', () => {
    const parsed = parseVehicleCategoryListResponse([
      {
        id: 18,
        resource_name: 'VehicleCategoryResource',
        inner_content: {
          category: 'Old Bus',
          category_name: 'Updated Bus',
          vehicle_types: ['Bus 37 seater'],
        },
        external_content: null,
      },
      {
        id: 19,
        resource_name: 'VehicleCategoryResource',
        inner_content: {
          category: 'Solo Category',
          vehicle_types: ['Mini Bus'],
        },
        external_content: null,
      },
    ]);

    assert.equal(parsed[0].category, 'Updated Bus');
    assert.equal(parsed[1].category, 'Solo Category');
  });

  test('updateVehicleType writes both category_name and category in inner_content', async () => {
    const originalPut = apiClient.put;
    let capturedPath = '';
    let capturedBody: unknown = null;

    apiClient.put = async <T>(path: string, body?: unknown): Promise<T> => {
      capturedPath = path;
      capturedBody = body;
      return undefined as T;
    };

    try {
      await updateVehicleType('7', {
        categoryName: 'Express Bus',
        vehicleTypes: ['Bus 34 seater', 'Ambulence'],
      });
    } finally {
      apiClient.put = originalPut;
    }

    assert.equal(capturedPath, 'update/VehicleCategoryResource/7');
    const validated = parseVehicleCategoryUpdateRequest(capturedBody);
    assert.equal(validated.inner_content.category_name, 'Express Bus');
    assert.equal(validated.inner_content.category, 'Express Bus');
    assert.deepEqual(validated.inner_content.vehicle_types, ['Bus 34 seater', 'Ambulence']);
  });
});

describe('Duplicate vehicle category prevention and TQMS mapping shift', () => {
  const sampleRecords = [
    { id: '1', category: 'Heavy', vehicleTypes: ['FFtest'] },
    { id: '2', category: 'Tipper', vehicleTypes: ['10 Ton'] },
    { id: '3', category: 'Heavy ', vehicleTypes: ['22 dimensional'] },
  ];

  test('normalizeVehicleCategoryName trims, collapses spaces, and lowercases', () => {
    assert.equal(normalizeVehicleCategoryName('  Heavy   Truck  '), 'heavy truck');
    assert.equal(normalizeVehicleCategoryName('   '), '');
  });

  test('findExactVehicleCategoryByName matches exact trimmed/case-insensitive names and ignores substrings', () => {
    assert.equal(findExactVehicleCategoryByName(sampleRecords, 'Heavy')?.id, '1');
    assert.equal(findExactVehicleCategoryByName(sampleRecords, '  heavy ')?.id, '1');
    assert.equal(findExactVehicleCategoryByName(sampleRecords, 'Heavy', '1')?.id, '3');
    assert.equal(findExactVehicleCategoryByName(sampleRecords, 'Heav'), null);
    assert.equal(findExactVehicleCategoryByName(sampleRecords, 'Heavy Truck'), null);
    assert.equal(findExactVehicleCategoryByName(sampleRecords, '   '), null);
  });

  test('mergeVehicleTypeAssignments preserves order and appends only case-insensitively unique entries', () => {
    const merged = mergeVehicleTypeAssignments(['FFtest', '2'], ['fftest', 'Container 6 Wheeler 20 ft', ' 2 ', 'New Type']);
    assert.deepEqual(merged.mergedTypes, ['FFtest', '2', 'Container 6 Wheeler 20 ft', 'New Type']);
    assert.deepEqual(merged.addedTypes, ['Container 6 Wheeler 20 ft', 'New Type']);
  });

  test('resolveVehicleCategorySavePlan returns create for unique category names', () => {
    const plan = resolveVehicleCategorySavePlan({
      records: sampleRecords,
      editingRecord: null,
      category: 'Mini Truck',
      selectedTypeIds: ['Mini Truck 4 Ton'],
    });

    assert.deepEqual(plan, {
      action: 'create',
      categoryName: 'Mini Truck',
      vehicleTypes: ['Mini Truck 4 Ton'],
    });
  });

  test('resolveVehicleCategorySavePlan shifts newly selected TQMS types to exact-name-match category instead of creating a duplicate', () => {
    for (const inputName of ['Heavy', 'heavy', '  Heavy  ']) {
      const plan = resolveVehicleCategorySavePlan({
        records: sampleRecords,
        editingRecord: null,
        category: inputName,
        selectedTypeIds: ['New Heavy Trailer'],
      });

      assert.deepEqual(plan, {
        action: 'shift-to-existing',
        target: sampleRecords[0],
        categoryName: 'Heavy',
        vehicleTypes: ['FFtest', 'New Heavy Trailer'],
        addedTypes: ['New Heavy Trailer'],
      });
    }
  });

  test('resolveVehicleCategorySavePlan blocks shifting when selected TQMS type is already mapped to a different category or already mapped to target', () => {
    assert.throws(
      () =>
        resolveVehicleCategorySavePlan({
          records: sampleRecords,
          editingRecord: null,
          category: 'heavy',
          selectedTypeIds: ['10 Ton'],
        }),
      /अन्य सवारी श्रेणीमा म्याप छन्: 10 Ton \(Tipper\)/,
    );

    assert.throws(
      () =>
        resolveVehicleCategorySavePlan({
          records: sampleRecords,
          editingRecord: null,
          category: 'Heavy',
          selectedTypeIds: ['FFtest'],
        }),
      /पहिले नै "Heavy" श्रेणीमा म्याप छन्/,
    );
  });

  test('resolveVehicleCategorySavePlan blocks duplicate names when renaming in edit mode, while allowing edits on existing rows without rename', () => {
    assert.throws(
      () =>
        resolveVehicleCategorySavePlan({
          records: sampleRecords,
          editingRecord: sampleRecords[1],
          category: 'heavy',
          selectedTypeIds: ['10 Ton'],
        }),
      /"Heavy" सवारी श्रेणी पहिले नै अवस्थित छ। डुप्लिकेट श्रेणी नाम प्रयोग गर्न मिल्दैन।/,
    );

    const editWithoutRename = resolveVehicleCategorySavePlan({
      records: sampleRecords,
      editingRecord: sampleRecords[0],
      category: 'Heavy',
      selectedTypeIds: ['FFtest', 'Extra Heavy'],
    });
    assert.deepEqual(editWithoutRename, {
      action: 'update',
      targetId: '1',
      categoryName: 'Heavy',
      vehicleTypes: ['FFtest', 'Extra Heavy'],
    });
  });
});
