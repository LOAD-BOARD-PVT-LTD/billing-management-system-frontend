import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import {
  BillingEntitiesTable,
  isBillingEntityVatApplied,
} from '@/features/administration/billing-entities/components/BillingEntitiesTable';
import { BillingEntityForm } from '@/features/administration/billing-entities/components/BillingEntityForm';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { assertContainsText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';
import {
  createBillingEntity,
  updateBillingEntity,
} from '@/features/administration/billing-entities/api/billing-entities.api';
import {
  DUPLICATE_BILLING_ENTITY_NAME_ERROR,
  INVALID_BILLING_ENTITY_EMAIL_ERROR,
  findDuplicateBillingEntityByName,
  isValidBillingEntityEmail,
  normalizeBillingEntityName,
  validateBillingEntity,
} from '@/features/administration/billing-entities/schemas/billing-entity.schema';
import type {
  BillingEntityFields,
  BillingEntityRecord,
} from '@/features/administration/billing-entities/types/billing-entity.types';

function makeEntityFields(overrides: Partial<BillingEntityFields> = {}): BillingEntityFields {
  return {
    entity: 'Narayani Transport Sangh',
    registrationNumber: 'REG-101',
    panNumber: '601234567',
    contactPerson: 'Suman Shrestha',
    email: 'office@narayani.org',
    phoneNumber: '9800000001',
    hotlineNumber: '9800000002',
    website: 'https://narayani.org',
    address: 'Hetauda-4, Makwanpur',
    status: 'ACTIVE',
    isDefault: false,
    ...overrides,
  };
}

function makeStoredResource(id: number | string, fields: BillingEntityFields) {
  return {
    id,
    resource_name: 'BillingEntityResource',
    inner_content: {
      Entity: fields.entity,
      'Registration Number': fields.registrationNumber,
      'PAN number': fields.panNumber,
      'Contact Person': fields.contactPerson,
      Email: fields.email,
      'Phone Number': fields.phoneNumber,
      'Hotline Number': fields.hotlineNumber,
      Website: fields.website,
      Address: fields.address,
      Status: fields.status,
      Default: fields.isDefault,
    },
    external_content: null,
  };
}

function setupBrowserFetchMock(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
) {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;

  const storage = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
    clear: () => storage.clear(),
    key: () => null,
    get length() {
      return storage.size;
    },
  };

  // @ts-expect-error Mocking browser window for node:test
  globalThis.window = {
    dispatchEvent: () => true,
  };

  globalThis.fetch = handler;

  return () => {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
    globalThis.window = originalWindow;
  };
}

describe('Billing Entity duplicate name prevention', () => {
  test('normalizeBillingEntityName normalizes whitespace, casing, and Nepali digits', () => {
    assert.equal(normalizeBillingEntityName('  Narayani   Transport  '), 'narayani transport');
    assert.equal(normalizeBillingEntityName('NARAYANI transport'), 'narayani transport');
    assert.equal(normalizeBillingEntityName('शाखा १  संघ'), 'शाखा 1 संघ');
  });

  test('findDuplicateBillingEntityByName and validateBillingEntity prevent duplicate names on create and rename', () => {
    const existing: BillingEntityRecord[] = [
      { id: '1', ...makeEntityFields() },
      { id: '2', ...makeEntityFields({ entity: 'Bima Samiti Desk', panNumber: '609999999' }) },
    ];

    // Identical duplicate (including exact same details)
    assert.equal(
      validateBillingEntity(makeEntityFields(), { existingEntities: existing }),
      DUPLICATE_BILLING_ENTITY_NAME_ERROR,
    );

    // Case / whitespace variant duplicate
    assert.equal(
      validateBillingEntity(makeEntityFields({ entity: '  narayani   TRANSPORT  sangh ' }), { existingEntities: existing }),
      DUPLICATE_BILLING_ENTITY_NAME_ERROR,
    );

    // Unique name is allowed
    assert.equal(
      validateBillingEntity(makeEntityFields({ entity: 'Cargo Welfare Fund' }), { existingEntities: existing }),
      null,
    );

    // Editing the same record without changing name is allowed
    assert.equal(
      findDuplicateBillingEntityByName('Narayani Transport Sangh', existing, '1'),
      null,
    );
    assert.equal(
      validateBillingEntity(makeEntityFields(), { existingEntities: existing, excludeId: '1' }),
      null,
    );

    // Editing record #2 to collide with record #1's name is blocked
    assert.equal(
      validateBillingEntity(makeEntityFields({ entity: 'Narayani Transport Sangh' }), {
        existingEntities: existing,
        excludeId: '2',
      }),
      DUPLICATE_BILLING_ENTITY_NAME_ERROR,
    );
  });

  test('createBillingEntity rejects duplicates before issuing POST and allows creation on 404 empty list', async () => {
    let postCalled = false;
    const existingFields = makeEntityFields();

    const restore = setupBrowserFetchMock(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.includes('read/BillingEntityResource/all')) {
        return new Response(JSON.stringify([makeStoredResource(1, existingFields)]), { status: 200 });
      }
      if (method === 'POST') {
        postCalled = true;
        return new Response(JSON.stringify(makeStoredResource(2, existingFields)), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      await assert.rejects(
        () => createBillingEntity(makeEntityFields({ entity: '  NARAYANI  transport  sangh ' })),
        new RegExp(DUPLICATE_BILLING_ENTITY_NAME_ERROR.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')),
      );
      assert.equal(postCalled, false);
    } finally {
      restore();
    }

    // Also verify creation succeeds when no entities exist yet (404 No resources found)
    let createdOnEmpty = false;
    const restoreEmpty = setupBrowserFetchMock(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.includes('read/BillingEntityResource/all')) {
        return new Response(JSON.stringify({ detail: 'No resources found for resource name: BillingEntityResource' }), {
          status: 404,
        });
      }
      if (method === 'POST' && url.includes('create/BillingEntityResource')) {
        createdOnEmpty = true;
        return new Response(JSON.stringify(makeStoredResource(10, existingFields)), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      const created = await createBillingEntity(existingFields);
      assert.equal(createdOnEmpty, true);
      assert.equal(created.id, '10');
      assert.equal(created.entity, existingFields.entity);
    } finally {
      restoreEmpty();
    }
  });

  test('updateBillingEntity blocks renaming to an existing name while allowing unchanged-name status updates', async () => {
    let putCount = 0;
    const entityOne = makeEntityFields({ entity: 'Narayani Sangh' });
    const entityTwo = makeEntityFields({ entity: 'Narayani Bima' });

    const restore = setupBrowserFetchMock(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.includes('read/BillingEntityResource/all')) {
        return new Response(JSON.stringify([
          makeStoredResource(1, entityOne),
          makeStoredResource(2, entityTwo),
        ]), { status: 200 });
      }
      if (method === 'PUT' && url.includes('update/BillingEntityResource/2')) {
        putCount += 1;
        return new Response('', { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      await assert.rejects(
        () => updateBillingEntity('2', makeEntityFields({ entity: 'narayani sangh' })),
        new RegExp(DUPLICATE_BILLING_ENTITY_NAME_ERROR.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')),
      );
      assert.equal(putCount, 0);

      // Unchanged-name status update still succeeds (important even if legacy duplicates exist)
      await updateBillingEntity('2', { ...entityTwo, status: 'INACTIVE' });
      assert.equal(putCount, 1);
    } finally {
      restore();
    }
  });

  test('BillingEntitiesTable renders VAT / Non-VAT column showing VAT लागू vs VAT लागू छैन', () => {
    const entities: BillingEntityRecord[] = [
      { id: '1', ...makeEntityFields({ entity: 'Narayani Branch' }) },
      { id: '2', ...makeEntityFields({ entity: 'Narayani Yatayat Pra Li.' }) },
    ];
    const enabledVat = { enabled: true, rate: 13, billingEntityIds: ['1'] };

    assert.equal(isBillingEntityVatApplied('1', enabledVat), true);
    assert.equal(isBillingEntityVatApplied('2', enabledVat), false);
    assert.equal(isBillingEntityVatApplied('1', { enabled: false, rate: 13, billingEntityIds: ['1'] }), false);
    assert.equal(isBillingEntityVatApplied('1', { enabled: true, rate: 0, billingEntityIds: ['1'] }), false);

    const html = renderComponentHtml(
      createElement(BillingEntitiesTable, {
        rows: entities,
        vatSettings: enabledVat,
        onEdit: () => {},
        onStatusChange: () => {},
        isSaving: false,
      }),
    );

    assertContainsText(html, 'बिलिङ इकाइ');
    assertContainsText(html, 'दर्ता नं. / प्यान नं.');
    assertContainsText(html, 'सम्पर्क');
    assertContainsText(html, 'ठेगाना');
    assertContainsText(html, 'मुख्य');
    assertContainsText(html, 'भ्याट / गैर-भ्याट');
    assertContainsText(html, 'अवस्था');
    assertContainsText(html, 'कार्य');
    assertContainsText(html, 'VAT लागू');
    assertContainsText(html, 'VAT लागू छैन');
    assertContainsText(html, '१३%');
  });

  test('BillingEntity validation rejects typo email domains like she@gmaill.com and wires direct refresh with toast feedback', () => {
    assert.equal(isValidBillingEntityEmail('office@narayani.org'), true);
    assert.equal(isValidBillingEntityEmail('user@gmail.com'), true);
    assert.equal(isValidBillingEntityEmail('she@gmaill.com'), false);
    assert.equal(isValidBillingEntityEmail('user@gmial.com'), false);
    assert.equal(isValidBillingEntityEmail('bad@domain..com'), false);

    assert.equal(
      validateBillingEntity(makeEntityFields({ email: 'she@gmaill.com' })),
      INVALID_BILLING_ENTITY_EMAIL_ERROR,
    );

    const invalidEmailHtml = renderComponentHtml(
      createElement(BillingEntityForm, {
        initialValue: makeEntityFields({ email: 'she@gmaill.com' }),
        existingEntities: [],
        isSubmitting: false,
        onSubmit: async () => {},
        onCancel: () => {},
      }),
    );
    assertContainsText(invalidEmailHtml, INVALID_BILLING_ENTITY_EMAIL_ERROR);
    assertContainsText(invalidEmailHtml, 'disabled=""');

    const hookSource = readWorkspaceFile('features', 'administration', 'billing-entities', 'hooks', 'useBillingEntities.ts');
    const pageSource = readWorkspaceFile('features', 'administration', 'billing-entities', 'components', 'BillingEntitiesPage.tsx');
    const vehicleTypeSource = readWorkspaceFile('features', 'vehicle', 'type', 'components', 'VehicleTypeList.tsx');
    assert.ok(hookSource.includes('fetchBillingEntities'));
    assert.ok(hookSource.includes('staleTime: 0'));
    assert.ok(pageSource.includes('बिलिङ इकाइ सूची अद्यावधिक भयो'));
    assert.equal(vehicleTypeSource.includes('vehicleTypeKeys.lists()'), false);
    assert.ok(vehicleTypeSource.includes('await reload()'));
    assert.ok(vehicleTypeSource.includes('सवारी प्रकार सूची अद्यावधिक भयो'));
  });
});
