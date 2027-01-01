import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { ApiError } from '@/lib/api/errors';
import { apiRequest } from '@/lib/api/request';
import {
  createBranch,
  updateBranch,
} from '@/features/administration/branches/api/branches.api';
import { BranchForm } from '@/features/administration/branches/components/BranchForm';
import { BranchesTable } from '@/features/administration/branches/components/BranchesTable';
import {
  DUPLICATE_BRANCH_CODE_ERROR,
  DUPLICATE_BRANCH_ERROR,
  DUPLICATE_BRANCH_NAME_ERROR,
  findDuplicateBranchByCode,
  findDuplicateBranchByName,
  normalizeBranchCode,
  normalizeBranchName,
  parseBranch,
  parseBranchList,
  parseBranchMutationError,
  toBranchRequest,
  validateBranch,
} from '@/features/administration/branches/schemas/branch.schema';
import type {
  BranchFields,
  BranchRecord,
} from '@/features/administration/branches/types/branch.types';
import {
  assertContainsText,
  assertExcludesText,
  renderComponentHtml,
} from '@/tests/helpers/ui-test-utils';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

function makeBranchFields(overrides: Partial<BranchFields> = {}): BranchFields {
  return {
    name: 'Hetauda Main Branch',
    code: 'HTD-01',
    address: 'Hetauda-4, Makwanpur',
    phone: '9800000001',
    contactPerson: 'Ram Thapa',
    billingEntityIds: ['1'],
    allowManualReceiptAmountOverride: false,
    status: 'ACTIVE',
    ...overrides,
  };
}

function makeStoredBranchResource(id: number | string, fields: BranchFields) {
  return {
    id,
    resource_name: 'BranchResource',
    inner_content: {
      name: fields.name,
      code: fields.code,
      address: fields.address,
      phone: fields.phone,
      contactPerson: fields.contactPerson,
      billingEntityIds: fields.billingEntityIds.map((item) => (/^\d+$/u.test(item) ? Number(item) : item)),
      allowManualReceiptAmountOverride: fields.allowManualReceiptAmountOverride,
      status: fields.status,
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

describe('Branch (Sakha) duplicate code/name prevention and backend error code handling', () => {
  test('normalizeBranchCode and normalizeBranchName normalize casing, spacing, and Nepali digits', () => {
    assert.equal(normalizeBranchCode('  HTD - 01 '), 'htd - 01');
    assert.equal(normalizeBranchCode('KTM-०१'), 'ktm-01');
    assert.equal(normalizeBranchName('  Hetauda   Main '), 'hetauda main');
    assert.equal(normalizeBranchName('शाखा १  काउन्टर'), 'शाखा 1 काउन्टर');
  });

  test('findDuplicateBranchByCode, findDuplicateBranchByName, and validateBranch block duplicates across create and rename', () => {
    const existing: BranchRecord[] = [
      { id: '1', ...makeBranchFields() },
      { id: '2', ...makeBranchFields({ name: 'Chitwan Branch', code: 'CHT-02' }) },
    ];

    const duplicateCodeIssue = validateBranch(
      makeBranchFields({ name: 'New Branch', code: ' htd-०1 ' }),
      { existingBranches: existing },
    );
    assert.deepEqual(duplicateCodeIssue, {
      field: 'code',
      code: 'DUPLICATE_BRANCH_CODE',
      message: DUPLICATE_BRANCH_CODE_ERROR,
    });

    const duplicateNameIssue = validateBranch(
      makeBranchFields({ name: '  HETAUDA   main  branch ', code: 'NEW-99' }),
      { existingBranches: existing },
    );
    assert.deepEqual(duplicateNameIssue, {
      field: 'name',
      code: 'DUPLICATE_BRANCH_NAME',
      message: DUPLICATE_BRANCH_NAME_ERROR,
    });

    assert.equal(
      validateBranch(
        makeBranchFields({ name: 'Pokhara Branch', code: 'PKR-03' }),
        { existingBranches: existing },
      ),
      null,
    );

    assert.equal(findDuplicateBranchByCode('HTD-01', existing, '1'), null);
    assert.equal(findDuplicateBranchByName('Hetauda Main Branch', existing, '1'), null);
    assert.equal(validateBranch(makeBranchFields(), { existingBranches: existing, excludeId: '1' }), null);

    const renameConflict = validateBranch(
      makeBranchFields({ name: 'Chitwan Branch', code: 'HTD-01' }),
      { existingBranches: existing, excludeId: '2' },
    );
    assert.equal(renameConflict?.field, 'code');
    assert.equal(renameConflict?.code, 'DUPLICATE_BRANCH_CODE');
  });

  test('parseBranchMutationError resolves backend error codes for inner_content.code, inner_content.name, and generic errors', () => {
    const codeError = parseBranchMutationError(
      new ApiError(
        'Request failed (409): inner_content.code already exists (DUPLICATE_BRANCH_CODE)',
        409,
        'inner_content.code already exists',
        'DUPLICATE_BRANCH_CODE',
        { detail: { code: 'DUPLICATE_BRANCH_CODE', message: 'inner_content.code already exists' } },
      ),
    );
    assert.equal(codeError.field, 'code');
    assert.equal(codeError.code, 'DUPLICATE_BRANCH_CODE');
    assert.equal(codeError.status, 409);
    assert.ok(codeError.message.includes(DUPLICATE_BRANCH_CODE_ERROR));
    assert.ok(codeError.message.includes('(DUPLICATE_BRANCH_CODE)'));

    const nameError = parseBranchMutationError(
      new ApiError(
        'Request failed (409): Duplicate inner_content.name (BRANCH_NAME_EXISTS)',
        409,
        'Duplicate inner_content.name',
        undefined,
        { error_code: 'BRANCH_NAME_EXISTS', detail: 'Duplicate inner_content.name' },
      ),
    );
    assert.equal(nameError.field, 'name');
    assert.equal(nameError.code, 'BRANCH_NAME_EXISTS');
    assert.ok(nameError.message.includes(DUPLICATE_BRANCH_NAME_ERROR));
    assert.ok(nameError.message.includes('(BRANCH_NAME_EXISTS)'));

    const conflictStatusOnly = parseBranchMutationError(
      new ApiError('Request failed (409): Resource conflict', 409, 'Resource conflict'),
    );
    assert.equal(conflictStatusOnly.status, 409);
    assert.ok(conflictStatusOnly.message.includes(DUPLICATE_BRANCH_ERROR));
    assert.ok(conflictStatusOnly.message.includes('(HTTP 409)'));

    const genericBackendError = parseBranchMutationError(
      new ApiError('Request failed (422): Invalid branch payload (BRANCH_INVALID)', 422, 'Invalid branch payload', 'BRANCH_INVALID'),
    );
    assert.equal(genericBackendError.field, undefined);
    assert.equal(genericBackendError.code, 'BRANCH_INVALID');
    assert.ok(genericBackendError.message.includes('Invalid branch payload'));
    assert.ok(genericBackendError.message.includes('(BRANCH_INVALID)'));
  });

  test('apiRequest parses object detail with error_code cleanly without crashing', async () => {
    const restore = setupBrowserFetchMock(async () => new Response(
      JSON.stringify({
        detail: {
          error_code: 'DUPLICATE_BRANCH_CODE',
          message: 'BranchResource inner_content.code already exists',
        },
      }),
      { status: 409, headers: { 'Content-Type': 'application/json' } },
    ));

    try {
      await assert.rejects(
        () => apiRequest('create/BranchResource', { method: 'POST', body: '{}' }),
        (error: unknown) => {
          assert.ok(error instanceof ApiError);
          assert.equal(error.status, 409);
          assert.equal(error.code, 'DUPLICATE_BRANCH_CODE');
          assert.match(error.message, /BranchResource inner_content\.code already exists \(DUPLICATE_BRANCH_CODE\)/);
          const parsed = parseBranchMutationError(error);
          assert.equal(parsed.field, 'code');
          assert.equal(parsed.code, 'DUPLICATE_BRANCH_CODE');
          assert.ok(parsed.message.includes('(DUPLICATE_BRANCH_CODE)'));
          return true;
        },
      );
    } finally {
      restore();
    }
  });

  test('createBranch rejects duplicate code pre-POST, creates on 404 empty list, and propagates backend 409 error codes', async () => {
    let postCalled = false;
    const existing = makeBranchFields();

    const restoreDuplicate = setupBrowserFetchMock(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.includes('read/BranchResource/all')) {
        return new Response(JSON.stringify([makeStoredBranchResource(1, existing)]), { status: 200 });
      }
      if (method === 'POST') {
        postCalled = true;
        return new Response(JSON.stringify(makeStoredBranchResource(2, existing)), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      await assert.rejects(
        () => createBranch(makeBranchFields({ name: 'Different Branch', code: '  htd-01 ' })),
        (error: unknown) => {
          assert.ok(error instanceof ApiError);
          assert.equal(error.status, 409);
          assert.equal(error.code, 'DUPLICATE_BRANCH_CODE');
          return true;
        },
      );
      assert.equal(postCalled, false);
    } finally {
      restoreDuplicate();
    }

    let createdId = '';
    const restoreEmpty = setupBrowserFetchMock(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.includes('read/BranchResource/all')) {
        return new Response(JSON.stringify({ detail: 'No resources found for resource name: BranchResource' }), {
          status: 404,
        });
      }
      if (method === 'POST' && url.includes('create/BranchResource')) {
        createdId = '11';
        return new Response(JSON.stringify(makeStoredBranchResource(11, existing)), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      const created = await createBranch(existing);
      assert.equal(createdId, '11');
      assert.equal(created.id, '11');
      assert.equal(created.code, existing.code);
    } finally {
      restoreEmpty();
    }

    const restoreBackend409 = setupBrowserFetchMock(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.includes('read/BranchResource/all')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (method === 'POST' && url.includes('create/BranchResource')) {
        return new Response(
          JSON.stringify({
            error: {
              code: 'BRANCH_CODE_UNIQUE_VIOLATION',
              message: 'Duplicate inner_content.code in BranchResource',
            },
          }),
          { status: 409 },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      await assert.rejects(
        () => createBranch(existing),
        (error: unknown) => {
          assert.ok(error instanceof ApiError);
          assert.equal(error.code, 'BRANCH_CODE_UNIQUE_VIOLATION');
          const parsed = parseBranchMutationError(error);
          assert.equal(parsed.field, 'code');
          assert.ok(parsed.message.includes('(BRANCH_CODE_UNIQUE_VIOLATION)'));
          return true;
        },
      );
    } finally {
      restoreBackend409();
    }
  });

  test('updateBranch blocks duplicate code changes while allowing unchanged code/name status updates', async () => {
    let putCount = 0;
    const branchOne = makeBranchFields({ name: 'Hetauda', code: 'HTD-01' });
    const branchTwo = makeBranchFields({ name: 'Chitwan', code: 'CHT-02' });

    const restore = setupBrowserFetchMock(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.includes('read/BranchResource/all')) {
        return new Response(JSON.stringify([
          makeStoredBranchResource(1, branchOne),
          makeStoredBranchResource(2, branchTwo),
        ]), { status: 200 });
      }
      if (method === 'PUT' && url.includes('update/BranchResource/2')) {
        putCount += 1;
        return new Response('', { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      await assert.rejects(
        () => updateBranch('2', { ...branchTwo, code: 'htd-01' }),
        (error: unknown) => {
          assert.ok(error instanceof ApiError);
          assert.equal(error.status, 409);
          assert.equal(error.code, 'DUPLICATE_BRANCH_CODE');
          return true;
        },
      );
      assert.equal(putCount, 0);

      await updateBranch('2', { ...branchTwo, status: 'INACTIVE' });
      assert.equal(putCount, 1);
    } finally {
      restore();
    }
  });

  test('BranchForm renders inline duplicate code/name errors and disables submit when colliding, while allowing editing self', () => {
    const existingBranches: BranchRecord[] = [
      { id: '1', ...makeBranchFields({ name: 'Hetauda Main', code: 'HTD-01' }) },
      { id: '2', ...makeBranchFields({ name: 'Chitwan Desk', code: 'CHT-02' }) },
    ];

    const dupCodeHtml = renderComponentHtml(
      createElement(BranchForm, {
        initialValue: makeBranchFields({ name: 'Birgunj Branch', code: 'htd-01' }),
        existingBranches,
        entities: [],
        isSaving: false,
        onSubmit: async () => {},
        onCancel: () => {},
      }),
    );
    assertContainsText(dupCodeHtml, DUPLICATE_BRANCH_CODE_ERROR);
    assertContainsText(dupCodeHtml, 'disabled=""');

    const dupNameHtml = renderComponentHtml(
      createElement(BranchForm, {
        initialValue: makeBranchFields({ name: 'CHITWAN desk', code: 'CHT-99' }),
        existingBranches,
        entities: [],
        isSaving: false,
        onSubmit: async () => {},
        onCancel: () => {},
      }),
    );
    assertContainsText(dupNameHtml, DUPLICATE_BRANCH_NAME_ERROR);
    assertContainsText(dupNameHtml, 'disabled=""');

    const editSelfHtml = renderComponentHtml(
      createElement(BranchForm, {
        initialValue: makeBranchFields({ name: 'Hetauda Main', code: 'HTD-01' }),
        existingBranches,
        editingId: '1',
        entities: [],
        isSaving: false,
        onSubmit: async () => {},
        onCancel: () => {},
      }),
    );
    assertExcludesText(editSelfHtml, DUPLICATE_BRANCH_CODE_ERROR);
    assertExcludesText(editSelfHtml, DUPLICATE_BRANCH_NAME_ERROR);
  });

  test('validateBranch, createBranch, updateBranch, and BranchForm enforce valid 10-digit mobile numbers starting with 9', async () => {
    const invalidIssue = validateBranch(makeBranchFields({ phone: '12345' }));
    assert.ok(invalidIssue);
    assert.equal(invalidIssue.field, 'phone');
    assert.equal(invalidIssue.code, 'INVALID_PHONE');

    for (const rejectedPhone of [
      '+977-9841234567',
      '9779841234567',
      '9779827786640',
      '984123456',
      '057-52233',
      '057-520670',
      '01-5195477',
      '8841234567',
    ]) {
      const issue = validateBranch(makeBranchFields({ phone: rejectedPhone }));
      assert.ok(issue, `Expected ${rejectedPhone} to be rejected`);
      assert.equal(issue.field, 'phone');
      assert.equal(issue.code, 'INVALID_PHONE');
    }

    assert.equal(validateBranch(makeBranchFields({ phone: '' })), null);
    assert.equal(validateBranch(makeBranchFields({ phone: '9841234567' })), null);
    assert.equal(validateBranch(makeBranchFields({ phone: '९८४१२३४५६७' })), null);
    assert.equal(toBranchRequest(makeBranchFields({ phone: '९८४१२३४५६७' })).inner_content.phone, '9841234567');

    const branchesHookSource = readWorkspaceFile('features', 'administration', 'branches', 'hooks', 'useBranches.ts');
    const branchesPageSource = readWorkspaceFile('features', 'administration', 'branches', 'components', 'BranchesPage.tsx');
    assert.ok(branchesHookSource.includes('fetchBranches'));
    assert.ok(branchesHookSource.includes('invalidateQueries'));
    assert.ok(branchesPageSource.includes('शाखा सूची अद्यावधिक भयो'));

    const invalidFormHtml = renderComponentHtml(
      createElement(BranchForm, {
        initialValue: makeBranchFields({ phone: '+977-9841234567' }),
        existingBranches: [],
        entities: [],
        isSaving: false,
        onSubmit: async () => {},
        onCancel: () => {},
      }),
    );
    assertContainsText(invalidFormHtml, 'role="alert"');
    assertContainsText(invalidFormHtml, 'aria-invalid="true"');
    // FE-30: Save stays clickable on phoneInlineError so submit validates, focuses, and scrolls to phone input
    assertExcludesText(invalidFormHtml, 'disabled=""');

    const validFormHtml = renderComponentHtml(
      createElement(BranchForm, {
        initialValue: makeBranchFields({ phone: '9841234567' }),
        existingBranches: [],
        entities: [],
        isSaving: false,
        onSubmit: async () => {},
        onCancel: () => {},
      }),
    );
    assertExcludesText(validFormHtml, 'role="alert"');

    let mutationCount = 0;
    const restore = setupBrowserFetchMock(async () => {
      mutationCount += 1;
      return new Response('[]', { status: 200 });
    });

    try {
      await assert.rejects(
        () => createBranch(makeBranchFields({ phone: '0000000000' })),
        (error: unknown) => error instanceof ApiError && error.code === 'INVALID_PHONE',
      );
      await assert.rejects(
        () => updateBranch('1', makeBranchFields({ phone: 'invalid-phone' })),
        (error: unknown) => error instanceof ApiError && error.code === 'INVALID_PHONE',
      );
      assert.equal(mutationCount, 0);
    } finally {
      restore();
    }
  });

  test('parseBranchList returns all valid active, inactive, duplicate-code, and variant-shaped branches sorted by ID', () => {
    const parsed = parseBranchList({
      branches: [
        {
          id: 12,
          resource_name: 'BranchResource',
          inner_content: { name: 'L sakha', code: 'LB-01', status: 'ACTIVE', billingEntityIds: [10, null, ''] },
        },
        {
          id: 11,
          resource_name: 'BranchResource',
          innerContent: { name: 'sakha karyalaye', code: 'LB-01', status: 'INACTIVE' },
        },
        {
          ID: '2',
          resource_name: null,
          branch_name: 'Kathmandu',
          branch_code: '05',
          isActive: false,
          billing_entity_ids: [{ id: 1 }, 3, undefined],
        },
        {
          id: 5,
          resource_name: 'BranchResource',
          inner_content: { code: 'CODE-ONLY', status: 'DISABLED' },
        },
        {
          id: 11,
          resource_name: 'BranchResource',
          inner_content: { name: 'sakha karyalaye duplicate id', code: 'LB-01', status: 'INACTIVE' },
        },
        {
          id: 99,
          resource_name: 'BranchResource',
          inner_content: {},
        },
      ],
    });

    assert.equal(parsed.length, 4);
    assert.deepEqual(
      parsed.map((branch) => ({
        id: branch.id,
        name: branch.name,
        code: branch.code,
        status: branch.status,
        billingEntityIds: branch.billingEntityIds,
      })),
      [
        { id: '2', name: 'Kathmandu', code: '05', status: 'INACTIVE', billingEntityIds: ['1', '3'] },
        { id: '5', name: 'CODE-ONLY', code: 'CODE-ONLY', status: 'INACTIVE', billingEntityIds: [] },
        { id: '11', name: 'sakha karyalaye', code: 'LB-01', status: 'INACTIVE', billingEntityIds: [] },
        { id: '12', name: 'L sakha', code: 'LB-01', status: 'ACTIVE', billingEntityIds: ['10'] },
      ],
    );
  });

  test('BranchesPage, useBranches, SSR route, and Providers wire full BranchResource loading and synchronous bootstrap seeding', () => {
    const branchesPageSource = readWorkspaceFile('features', 'administration', 'branches', 'components', 'BranchesPage.tsx');
    const branchesHookSource = readWorkspaceFile('features', 'administration', 'branches', 'hooks', 'useBranches.ts');
    const branchesRouteSource = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'branches', 'page.tsx');
    const providersSource = readWorkspaceFile('provider', 'app-providers.tsx');

    assert.ok(branchesPageSource.includes('useBranches({ includeAll: true })'));
    assert.ok(branchesPageSource.includes('>शाखाहरू</h1>'));
    assert.equal(branchesPageSource.includes('>Branches</h1>'), false);
    assert.ok(branchesHookSource.includes('administrationKeys.branchesAll()'));
    assert.ok(branchesRouteSource.includes('prefetchServerBranches'));
    assert.ok(providersSource.includes('seedBootstrapCaches(client, initialBootstrap, initialUser)'));

    const tableHtml = renderComponentHtml(
      createElement(BranchesTable, {
        rows: [{ id: '1', ...makeBranchFields() }],
        isSaving: false,
        onView: () => {},
        onEdit: () => {},
        onToggleStatus: () => {},
      }),
    );
    assertContainsText(tableHtml, 'म्यानुअल रकम परिवर्तन');
    assertExcludesText(tableHtml, 'Manual Amount Override');
  });

  test('parseBranch, toBranchRequest, validateBranch, and BranchForm support receiptStartNumber starting sequence', () => {
    const defaultBranch = parseBranch({
      id: 1,
      resource_name: 'BranchResource',
      inner_content: { name: 'Main Branch', code: '0', status: 'ACTIVE', address: '', phone: '', contactPerson: '' },
    });
    assert.equal(defaultBranch.receiptStartNumber, 1);

    const snakeCaseBranch = parseBranch({
      id: 2,
      resource_name: 'BranchResource',
      inner_content: {
        name: 'East Branch',
        code: 'EB',
        status: 'ACTIVE',
        address: '',
        phone: '',
        contactPerson: '',
        receipt_start_number: 100,
      },
    });
    assert.equal(snakeCaseBranch.receiptStartNumber, 100);

    const camelCaseBranch = parseBranch({
      id: 3,
      resource_name: 'BranchResource',
      inner_content: {
        name: 'West Branch',
        code: 'WB',
        status: 'ACTIVE',
        address: '',
        phone: '',
        contactPerson: '',
        receiptStartNumber: '२५',
      },
    });
    assert.equal(camelCaseBranch.receiptStartNumber, 25);

    assert.equal(toBranchRequest(makeBranchFields({ code: '0', receiptStartNumber: 5 })).inner_content.receiptStartNumber, 5);
    assert.equal(toBranchRequest(makeBranchFields({ code: '0' })).inner_content.receiptStartNumber, 1);

    for (const invalidStart of [0, -5, 1.5]) {
      const issue = validateBranch(makeBranchFields({ receiptStartNumber: invalidStart }));
      assert.ok(issue, `Expected ${invalidStart} to be rejected`);
      assert.equal(issue.field, 'receiptStartNumber');
      assert.equal(issue.code, 'INVALID_RECEIPT_START_NUMBER');
    }

    assert.equal(validateBranch(makeBranchFields({ receiptStartNumber: 1 })), null);
    assert.equal(validateBranch(makeBranchFields({ receiptStartNumber: 100 })), null);

    const formHtml = renderComponentHtml(
      createElement(BranchForm, {
        initialValue: makeBranchFields({ code: '0', receiptStartNumber: 1 }),
        existingBranches: [],
        entities: [],
        isSaving: false,
        onSubmit: async () => {},
        onCancel: () => {},
      }),
    );
    assertContainsText(formHtml, 'सुरु रसिद नम्बर');
    assertContainsText(formHtml, 'पहिलो रसिद नम्बर: 0.1');
  });
});
