import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { searchTqmsVehicles } from '@/features/vehicle/tqms/api/tqms-vehicle-search.api';
import {
  parseTqmsVehicleSearchMatches,
  parseTqmsVehicleSearchResponse,
} from '@/features/billing/schemas/tqms-vehicle-search.schema';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import { findDuplicateBillItems } from '@/features/billing/utils/duplicate-bill-check';
import { buildBillResourceContent, createBill } from '@/features/billing/api/bill-resource.api';
import { ensureVehicleResourceId } from '@/features/billing/api/vehicle-resource.api';
import { getBillValidationMessages } from '@/features/billing/utils/bill-validation';
import {
	buildFeeHeadBillingItems,
	calculateBillingRuleAmount,
} from '@/features/billing/utils/build-fee-head-billing-items';
import {
  applySelectedDhaniOwner,
  extractVehicleOwnersList,
  requiresDhaniOwnerSelection,
} from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import { BillingHeader } from '@/features/billing/components/create-bill/BillingHeader';
import { BillingItems } from '@/features/billing/components/create-bill/BillingItems';
import { VehicleBilling, resolveFiscalYearStartDate } from '@/features/billing/components/create-bill/VehicleBilling';
import { formatBikramSambatDate } from '@/utils/nepali-calender-dates/nepali-date';
import { VehicleOwnerSelectDialog } from '@/features/billing/components/create-bill/VehicleOwnerSelectDialog';
import type { BillingRule, FeeHead, FiscalYear } from '@/features/billing-rules/model/types';
import { apiClient } from '@/lib/api/client';
import { createQueryClient } from '@/lib/query/query-client';
import type { BillingLine, BillingVehicle } from '@/features/billing/model/types';
import type { BillDetails, MembershipBillInput } from '@/features/billing/model/bill.types';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import {
  assertContainsText,
  assertExcludesText,
  renderComponentHtml,
} from '@/tests/helpers/ui-test-utils';

describe('2. Membership Billing Flow & Rules', () => {
  const originalPost = apiClient.post;
  afterEach(() => {
    apiClient.post = originalPost;
  });

  test('multiplies monthly periodic rule amounts by selected months but leaves yearly rates unchanged', () => {
    const monthlyRule: BillingRule = {
      id: 'monthly-rule',
      feeHeadId: 'fee-1',
      fiscalYear: 'year-1',
      billingEntityId: null,
      scope: 'COMMON',
      vehicleCategoryId: null,
      frequency: 'PERIODIC',
      period: 'MONTH',
      validity: 'SAME_DAY',
      amount: 150,
      status: 'ACTIVE',
    };
    const yearlyRule: BillingRule = {
      ...monthlyRule,
      id: 'yearly-rule',
      period: 'FISCAL_YEAR',
      validity: 'END_OF_FISCAL_YEAR',
    };
    const feeHead: FeeHead = {
      id: 'fee-1',
      fiscalYear: 'year-1',
      name: 'Road fee',
      status: 'ACTIVE',
    };

    assert.equal(calculateBillingRuleAmount(monthlyRule, 3), 450);
    assert.equal(calculateBillingRuleAmount(yearlyRule, 3), 150);
    assert.equal(buildFeeHeadBillingItems([feeHead], [monthlyRule], [], {}, 3)[0]?.amount, 450);
    assert.equal(buildFeeHeadBillingItems([feeHead], [yearlyRule], [], {}, 3)[0]?.amount, 150);
  });

  describe('TQMS Vehicle Search', () => {
    test('sends active status and vehicle number in search payload', async () => {
      let capturedPayload: unknown;
      apiClient.post = async <T>(_url: string, body?: unknown): Promise<T> => {
        capturedPayload = body;
        return [
          {
            VehicleId: 'V101',
            VehicleNumber: 'Ba 1 Ja 1234',
            VehicleType: 'Taxi',
            Owners: [{ Name: 'Ram Bahadur', Phone: '9800000000', SanghBranch: 'Kathmandu', Type: 'Main Owner' }],
          },
        ] as unknown as T;
      };

      const vehicles = await searchTqmsVehicles('Ba 1 Ja 1234');
      assert.deepEqual(capturedPayload, { page: 1, page_size: 20, vehicle_number: 'Ba 1 Ja 1234', status: 'ACTIVE' });
      assert.equal(vehicles.length, 1);
      assert.equal(vehicles[0].vehicleNumber, 'Ba 1 Ja 1234');
      assert.equal(vehicles[0].ownerName, 'Ram Bahadur');
      assert.equal(vehicles[0].branch, 'Kathmandu');
    });

    test('keeps the Nepali query for the API and matches English digits in returned TQMS vehicle numbers', async () => {
      let capturedPayload: unknown;
      apiClient.post = async <T>(_url: string, body?: unknown): Promise<T> => {
        capturedPayload = body;
        return {
          Code: 200,
          Message: 'Success',
          Data: {
            Paging: { Page: 1, PageSize: 20, TotalItems: 2, TotalPages: 1 },
            cache_results: [],
            tqms_results: [
              {
                VehicleId: 35592,
                VehicleNumber: 'State-5-E-RR-0122',
                NormalizedVehicleNumber: 'State-5-E-RR-0122',
                VehicleType: 'Container 12 wheeler 21 ton',
                Owners: [{ Name: 'Owner A', SanghBranch: 'Loadboard sthaniya' }],
              },
              {
                VehicleId: 27650,
                VehicleNumber: 'Province-3-54-012-CA-456',
                NormalizedVehicleNumber: 'Province-3-54-012-CA-456',
                VehicleType: '4 wheel gadi',
                Owners: [{ Name: 'Owner B', SanghBranch: 'Loadboard sthaniya' }],
              },
            ],
          },
        } as T;
      };

      const vehicles = await searchTqmsVehicles('०१२');

      assert.deepEqual(capturedPayload, { page: 1, page_size: 20, vehicle_number: '०१२', status: 'ACTIVE' });
      assert.deepEqual(
        vehicles.map((vehicle) => vehicle.vehicleNumber),
        ['State-5-E-RR-0122', 'Province-3-54-012-CA-456'],
      );
    });

    test('pairs cached billing data with current TQMS data by vehicle ID', () => {
      const match = parseTqmsVehicleSearchMatches({
        Code: 200,
        Message: 'Success',
        Data: {
          Paging: { Page: 1, PageSize: 20, TotalItems: 1, TotalPages: 1 },
          cache_results: [{
            cache_id: 6490,
            VehicleId: 36064,
            VehicleNumber: 'Ga Pra-12-12-GHA-1221',
            VehicleType: 'Bus',
            Owners: [{ Name: 'Previous owner' }],
            metadata: { tags: ['blacklisted'] },
            source: 'cache',
            is_in_billing: true,
            is_in_tqms: true,
          }],
          tqms_results: [{
            VehicleId: 36064,
            VehicleNumber: 'Ga Pra-12-12-GHA-1223',
            VehicleType: 'Bus',
            Owners: [{ Name: 'Current owner' }],
            source: 'tqms',
            is_in_billing: true,
            is_in_tqms: true,
          }],
        },
      }, 'Ga Pra-12-12-GHA-1223')[0];

      assert.ok(match);
      assert.equal(match.tqmsVehicle.vehicleNumber, 'Ga Pra-12-12-GHA-1223');
      assert.equal(match.cacheVehicle?.vehicleNumber, 'Ga Pra-12-12-GHA-1221');
      assert.equal(match.cacheId, '6490');
      assert.deepEqual(match.cacheRecord?.metadata, { tags: ['blacklisted'] });
      assert.equal('source' in match.tqmsVehicle.resourceContent, false);
    });

    test('uses second owner as dhani name while keeping first (main) owner phone, address, and default active SMS phone', () => {
      const [vehicle] = parseTqmsVehicleSearchResponse([{
        VehicleId: 'V102',
        VehicleNumber: 'Ba 1 Ja 5678',
        VehicleType: 'Taxi',
        Owners: [
          {
            Name: 'Operator Name',
            Phone: '9800000001',
            Address: 'Operator Address',
            SanghBranch: 'Operator Branch',
            isSanchalk: true,
          },
          {
            Name: 'Dhani Name',
            Phone: '9800000002',
            Address: 'Dhani Address',
            SanghBranch: 'Dhani Branch',
            isDhani: true,
          },
        ],
      }], '5678');

      assert.equal(vehicle.ownerName, 'Dhani Name');
      assert.equal(vehicle.operatorName, 'Operator Name');
      assert.equal(vehicle.phone, '9800000001');
      assert.equal(vehicle.smsPhone, '9800000001');
      assert.equal(vehicle.ownerAddress, 'Operator Address');
      assert.equal(vehicle.branch, 'Dhani Branch');
    });

    test('uses one owner marked as both dhani and sanchalak as the sole dhani', () => {
      const [vehicle] = parseTqmsVehicleSearchResponse([{
        VehicleId: 'V103',
        VehicleNumber: 'Ba 1 Ja 7890',
        VehicleType: 'Taxi',
        Owners: [{
          Name: 'Single Dhani',
          Phone: '9800000003',
          Address: 'Single Address',
          SanghBranch: 'Single Branch',
          isDhani: true,
          isSanchalk: true,
        }],
      }], '7890');

      assert.equal(vehicle.ownerName, 'Single Dhani');
      assert.equal(vehicle.operatorName, 'Single Dhani');
      assert.equal(vehicle.phone, '9800000003');
      assert.equal(vehicle.ownerAddress, 'Single Address');
      assert.equal(vehicle.branch, 'Single Branch');
    });

    test('returns empty array without calling API when vehicle number is blank', async () => {
      let called = false;
      apiClient.post = async <T>(): Promise<T> => {
        called = true;
        return [] as unknown as T;
      };

      const result = await searchTqmsVehicles('   ');
      assert.equal(called, false);
      assert.deepEqual(result, []);
    });

    test('parses nested data responses from different API envelope structures', () => {
      const nestedEnvelope = {
        data: {
          items: [
            {
              VehicleId: 55,
              VehicleNumber: 'Na 2 Kha 9999',
              VehicleType: 'Bus',
              Owners: [{ Name: 'Hari', SanghBranch: 'Pokhara' }],
            },
          ],
        },
      };

      const parsed = parseTqmsVehicleSearchResponse(nestedEnvelope, '9999');
      assert.equal(parsed.length, 1);
      assert.equal(parsed[0].id, '55');
      assert.equal(parsed[0].vehicleNumber, 'Na 2 Kha 9999');
    });

    test('uses the second owner as dhani name and keeps first owner as operator and contact source', () => {
      const parsed = parseTqmsVehicleSearchResponse([{
        VehicleId: 'V201',
        VehicleNumber: 'Ba 1 Ja 201',
        Owners: [
          { Name: 'Operator Name', Type: 'Operator', Phone: '9800000000', Address: 'Main Addr' },
          { Name: 'Vehicle Owner', Type: 'Main Owner', Phone: '9811111111', Address: 'Second Addr' },
        ],
      }], '201');

      assert.equal(parsed[0].ownerName, 'Vehicle Owner');
      assert.equal(parsed[0].operatorName, 'Operator Name');
      assert.equal(parsed[0].phone, '9800000000');
      assert.equal(parsed[0].smsPhone, '9800000000');
      assert.equal(parsed[0].ownerAddress, 'Main Addr');
    });

    test('supports selecting any owner as billing receipt dhani while preserving main owner contact details', () => {
      const [vehicle] = parseTqmsVehicleSearchResponse([{
        VehicleId: 'V202',
        VehicleNumber: 'Ba 1 Ja 202',
        VehicleType: 'Bus',
        Owners: [
          { Name: 'First Main Owner', Phone: '9800000001', Address: 'Birgunj' },
          { Name: 'Second Dhani', Phone: '9800000002', Address: 'Hetauda' },
          { Name: 'Third Co-Owner', Phone: '9800000003', Address: 'Chitwan' },
        ],
      }], '202');

      const ownersList = extractVehicleOwnersList(vehicle.resourceContent.Owners);
      assert.equal(ownersList.length, 3);
      assert.equal(vehicle.ownerName, 'Second Dhani');
      assert.equal(vehicle.operatorName, 'First Main Owner');

      const chosenThird = applySelectedDhaniOwner(vehicle, 2);
      assert.equal(chosenThird.ownerName, 'Third Co-Owner');
      assert.equal(chosenThird.operatorName, 'First Main Owner');
      assert.equal(chosenThird.phone, '9800000001');
      assert.equal(chosenThird.ownerAddress, 'Birgunj');
      assert.equal(chosenThird.smsPhone, '9800000001');

      const chosenFirst = applySelectedDhaniOwner(vehicle, 0);
      assert.equal(chosenFirst.ownerName, 'First Main Owner');
      assert.equal(chosenFirst.operatorName, 'Second Dhani');
      assert.equal(chosenFirst.phone, '9800000001');
      assert.equal(chosenFirst.ownerAddress, 'Birgunj');
    });

    test('falls back to top-level sanghBranch when owner SanghBranch is null or owners are empty', () => {
      const vehicles = parseTqmsVehicleSearchResponse([
        {
          VehicleId: 'V301',
          VehicleNumber: 'BA-5-KHA-8282',
          VehicleType: 'Truck',
          sanghBranch: 'Loadboard sthaniya',
          Owners: [{ Name: 'Owner One', SanghBranch: null }],
        },
        {
          VehicleId: 'V302',
          VehicleNumber: 'BA-5-KHA-8283',
          VehicleType: 'Truck',
          SanghBranch: 'Birgunj',
          Owners: [],
        },
      ], 'BA-5-KHA');

      assert.equal(vehicles.length, 2);
      assert.equal(vehicles[0].branch, 'Loadboard sthaniya');
      assert.equal(vehicles[1].branch, 'Birgunj');
    });

    test('requires dhani owner selection only when there are more than two owners', () => {
      assert.equal(requiresDhaniOwnerSelection([]), false);
      assert.equal(requiresDhaniOwnerSelection([{ Name: 'Single Owner' }]), false);
      assert.equal(
        requiresDhaniOwnerSelection([{ Name: 'Operator One' }, { Name: 'Dhani Two' }]),
        false,
      );
      assert.equal(
        requiresDhaniOwnerSelection([
          { Name: 'Main Owner' },
          { Name: 'Second Dhani' },
          { Name: 'Third Co-Owner' },
        ]),
        true,
      );
    });

    test('renders BillingHeader with sanchalak label without dhani selection button for two-owner vehicles, and shows it for three-plus owners', () => {
      const [twoOwnerVehicle] = parseTqmsVehicleSearchResponse([{
        VehicleId: 'V203',
        VehicleNumber: 'ME-12-PHA-1213',
        VehicleType: 'Truck',
        Owners: [
          { Name: 'Ram Main Owner', Phone: '9841000001', Address: 'Hetauda' },
          { Name: 'Shyam Dhani', Phone: '9841000002', Address: 'Chitwan' },
        ],
      }], 'ME-12-PHA-1213');

      const queryClient = createQueryClient();
      const twoOwnerHtml = renderComponentHtml(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(BillingHeader, {
            selectedVehicle: twoOwnerVehicle,
            onSelectVehicle: () => {},
            onClearSelection: () => {},
            onSmsPhoneChange: () => {},
            onVehicleResourceStatusChange: () => {},
            onOpenOwnerSelect: () => {},
            loadReceipts: async () => [],
          }),
        ),
      );

      assertContainsText(twoOwnerHtml, 'धनीको नाम');
      assertContainsText(twoOwnerHtml, 'Shyam Dhani');
      assertContainsText(twoOwnerHtml, 'संचालकको नाम');
      assertContainsText(twoOwnerHtml, 'Ram Main Owner');
      assertContainsText(twoOwnerHtml, 'धनीको फोन');
      assertContainsText(twoOwnerHtml, '9841000001');
      assertContainsText(twoOwnerHtml, 'सक्रिय SMS नम्बर');
      assertContainsText(twoOwnerHtml, 'धनीको ठेगाना');
      assertContainsText(twoOwnerHtml, 'Hetauda');
      assertExcludesText(twoOwnerHtml, 'धनी छान्नुहोस्');

      const [threeOwnerVehicle] = parseTqmsVehicleSearchResponse([{
        VehicleId: 'V204',
        VehicleNumber: 'ME-12-PHA-1214',
        VehicleType: 'Truck',
        Owners: [
          { Name: 'Ram Main Owner', Phone: '9841000001', Address: 'Hetauda' },
          { Name: 'Shyam Dhani', Phone: '9841000002', Address: 'Chitwan' },
          { Name: 'Hari Co-Owner', Phone: '9841000003', Address: 'Birgunj' },
        ],
      }], 'ME-12-PHA-1214');

      const threeOwnerHtml = renderComponentHtml(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(BillingHeader, {
            selectedVehicle: threeOwnerVehicle,
            onSelectVehicle: () => {},
            onClearSelection: () => {},
            onSmsPhoneChange: () => {},
            onVehicleResourceStatusChange: () => {},
            onOpenOwnerSelect: () => {},
            loadReceipts: async () => [],
          }),
        ),
      );
      assertContainsText(threeOwnerHtml, 'धनी छान्नुहोस्');

      const workspaceSource = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'BillingWorkspace.tsx');
      assert.ok(workspaceSource.includes('requiresDhaniOwnerSelection'));
      assert.ok(workspaceSource.includes('VehicleOwnerSelectDialog'));
      assert.ok(workspaceSource.includes('triggerOwnerSafeguardIfNeeded'));
      assert.ok(workspaceSource.includes('applySelectedDhaniOwner'));
      assert.ok(typeof VehicleOwnerSelectDialog === 'function');
    });

    test('keeps VehicleOwnerSelectDialog header/footer pinned with scrollable owner radiogroup for 3+ owners', () => {
      const fiveOwners = [
        { Name: 'First Main Owner', Phone: '9800000001', Address: 'Birgunj' },
        { Name: 'Second Dhani', Phone: '9800000002', Address: 'Hetauda' },
        { Name: 'Third Co-Owner', Phone: '9800000003', Address: 'Chitwan' },
        { Name: 'Fourth Co-Owner', Phone: '9800000004', Address: 'Pokhara' },
        { Name: 'Fifth Co-Owner', Phone: '9800000005', Address: 'Itahari' },
      ];
      const extracted = extractVehicleOwnersList(fiveOwners);
      assert.equal(extracted.length, 5);
      assert.equal(requiresDhaniOwnerSelection(fiveOwners), true);

      const dialogSource = readWorkspaceFile(
        'features',
        'billing',
        'components',
        'create-bill',
        'VehicleOwnerSelectDialog.tsx',
      );
      assert.ok(dialogSource.includes('flex flex-col overflow-hidden sm:max-w-lg'));
      assert.ok(dialogSource.includes('min-h-0 flex-1 space-y-2 overflow-y-auto'));
      assert.ok(dialogSource.includes('shrink-0'));
    });

    test('throws when search results payload is malformed/unsupported format', () => {
      const corruptPayload = {
        data: {
          items: [{ unexpectedKey: true }],
        },
      };

      assert.throws(
        () => parseTqmsVehicleSearchResponse(corruptPayload, '1234'),
        /TQMS vehicle search returned results in an unsupported format/,
      );
    });

    test('accepts fuzzy multisangh backend matches like Ko Pra-90-99-PHA-78 -> Ko Pra-98-99-PHA-78 without false unsupported-format errors', () => {
      const multisanghPayload = {
        Code: 200,
        Message: 'Success',
        Data: {
          Paging: { Page: 1, PageSize: 20, TotalItems: 1, TotalPages: 1 },
          cache_results: [
            {
              Owners: [
                {
                  Name: 'मान राज मोक्तान',
                  Type: null,
                  Phone: '9600228877',
                  Address: 'Gandaki Province (P4), Tanahun, kt, kt',
                  OwnerId: 14500,
                  SanghBranch: 'Loadboard sthaniya',
                },
                {
                  Name: 'Yuijan',
                  Type: 'INDIVIDUAL',
                  Phone: '',
                  Address: 'ktm',
                  OwnerId: 0,
                  SanghBranch: 'Loadboard sthaniya',
                },
              ],
              VehicleId: 36071,
              VehicleType: 'LODDDTest TqqmSSTqqmSSTqqmSS',
              sanghBranch: 'Loadboard sthaniya',
              Registration: { Status: 'ACTIVE' },
              VehicleNumber: 'Ko Pra-98-99-PHA-78',
              NormalizedVehicleNumber: 'KOPRA9899PHA78',
              metadata: {},
              source: 'cache',
              is_in_billing: true,
              is_in_tqms: true,
              cache_id: 7542,
              has_valid_bill: true,
              valid_bill_resource_id: '298',
              valid_bill_count: 2,
            },
          ],
          tqms_results: [
            {
              VehicleId: 36071,
              VehicleNumber: 'Ko Pra-98-99-PHA-78',
              NormalizedVehicleNumber: 'KOPRA9899PHA78',
              VehicleType: 'LODDDTest TqqmSSTqqmSSTqqmSS',
              Registration: { Status: 'ACTIVE' },
              Owners: [
                {
                  Name: 'मान राज मोक्तान',
                  Phone: '9600228877',
                  Address: 'Gandaki Province (P4), Tanahun, kt, kt',
                  SanghBranch: 'Loadboard sthaniya',
                  OwnerId: 14500,
                  Type: null,
                },
                {
                  Name: 'Yuijan',
                  Phone: '',
                  Address: 'ktm',
                  SanghBranch: 'Loadboard sthaniya',
                  OwnerId: 0,
                  Type: 'INDIVIDUAL',
                },
              ],
              source: 'tqms',
              is_in_billing: true,
              is_in_tqms: true,
            },
          ],
        },
      };

      const matches = parseTqmsVehicleSearchMatches(multisanghPayload, 'Ko Pra-90-99-PHA-78');
      assert.equal(matches.length, 1);
      assert.equal(matches[0]?.tqmsVehicle.vehicleNumber, 'Ko Pra-98-99-PHA-78');
      assert.equal(matches[0]?.cacheId, '7542');
      assert.equal(matches[0]?.tqmsVehicle.branch, 'Loadboard sthaniya');
      assert.equal(matches[0]?.tqmsVehicle.operatorName, 'मान राज मोक्तान');
      assert.equal(matches[0]?.tqmsVehicle.ownerName, 'Yuijan');
      assert.equal(matches[0]?.tqmsVehicle.phone, '9600228877');

      const mixedDirectAndFuzzy = parseTqmsVehicleSearchMatches({
        Data: {
          cache_results: [],
          tqms_results: [
            {
              VehicleId: 1,
              VehicleNumber: 'Ko Pra-98-99-PHA-78',
              VehicleType: 'Truck',
              Owners: [{ Name: 'Fuzzy Owner', SanghBranch: 'Loadboard sthaniya' }],
            },
            {
              VehicleId: 2,
              VehicleNumber: 'Ko Pra-90-99-PHA-78',
              VehicleType: 'Truck',
              Owners: [{ Name: 'Exact Owner', SanghBranch: 'Loadboard sthaniya' }],
            },
          ],
        },
      }, 'Ko Pra-90-99-PHA-78');
      assert.equal(mixedDirectAndFuzzy.length, 1);
      assert.equal(mixedDirectAndFuzzy[0]?.tqmsVehicle.vehicleNumber, 'Ko Pra-90-99-PHA-78');

      assert.throws(
        () => parseTqmsVehicleSearchMatches({
          Data: {
            cache_results: [],
            tqms_results: [{ unexpectedKey: true }],
          },
        }, 'Ko Pra-90-99-PHA-78'),
        /TQMS vehicle search returned results in an unsupported format/,
      );
    });
  });

  describe('TQMS Sangh Branch Filtering', () => {
    test('blank filter matches all branches', () => {
      assert.equal(matchesTqmsSanghBranch('Kathmandu', ''), true);
      assert.equal(matchesTqmsSanghBranch('Pokhara', '   '), true);
    });

    test('exact and case-insensitive matching with whitespace trimming', () => {
      assert.equal(matchesTqmsSanghBranch('Chitwan', 'chitwan'), true);
      assert.equal(matchesTqmsSanghBranch('  Chitwan  ', 'CHITWAN'), true);
      assert.equal(matchesTqmsSanghBranch('Chitwan', 'Pokhara'), false);
    });

    test('matches within semicolon or comma-separated branch lists', () => {
      assert.equal(matchesTqmsSanghBranch('Kathmandu; Pokhara, Chitwan', 'pokhara'), true);
      assert.equal(matchesTqmsSanghBranch('Kathmandu; Pokhara, Chitwan', 'chitwan'), true);
      assert.equal(matchesTqmsSanghBranch('Kathmandu; Pokhara, Chitwan', 'Biratnagar'), false);
    });

    test('matches the configured branch within an unstructured multi-branch value', () => {
      assert.equal(matchesTqmsSanghBranch('Hetauda / Birgunj and Kathmandu', 'birgunj'), true);
      assert.equal(matchesTqmsSanghBranch('Hetauda / Birgunj and Kathmandu', 'pokhara'), false);
    });

    test('uses the vehicle owner branch when owners have different branches', () => {
      const vehiclePayload = {
        VehicleId: 'V1',
        VehicleNumber: 'Ba 1 Ja 500',
        Owners: [
          { Name: 'Operator', SanghBranch: 'Hetauda', isSanchalk: true },
          { Name: 'Dhani', SanghBranch: 'Birgunj', isDhani: true },
        ],
      };
      const parsed = parseTqmsVehicleSearchResponse([vehiclePayload], '500');
      assert.equal(parsed[0].branch, 'Birgunj');
      assert.equal(matchesTqmsSanghBranch(parsed[0].branch, 'hetauda'), false);
      assert.equal(matchesTqmsSanghBranch(parsed[0].branch, 'birgunj'), true);
      assert.equal(matchesTqmsSanghBranch(parsed[0].branch, 'kathmandu'), false);
    });
  });

  describe('Bill Validation Rules (getBillValidationMessages)', () => {
    const validVehicle: BillingVehicle = {
      id: 'V100',
      tqmsVehicleId: 'V100',
      tqmsVehicleTypeId: 'T1',
      vehicleNumber: 'Ba 2 Kha 4321',
      vehicleType: 'Microbus',
      ownerName: 'Shyam Shrestha',
      phone: '9841234567',
      smsPhone: '9841234567',
      ownerAddress: 'Kathmandu',
      branch: 'Kathmandu',
      fiscalYear: '',
      billingDate: '2081-05-01',
      periodStart: '2081-05-01',
      periodEnd: '2081-05-30',
      billingMonths: 1,
      company: '',
      companyShare: '',
      rate: '',
      rateDate: '',
      previousPeriod: '',
      remainingPeriod: '',
      resourceContent: {},
    };

    const validDetails: BillDetails = {
      branchId: 'BR-1',
      branchName: 'Kathmandu Branch',
      branchCode: 'KTM',
      branchAddress: 'Teku',
      branchPhone: '01-4123456',
      branchContactPerson: 'Manager',
      allowManualReceiptAmountOverride: false,
      fiscalYear: 'FY-8182',
      fiscalYearName: '2081/82',
      billingDate: '2081-05-01',
      periodStart: '2081-05-01',
      periodEnd: '2081-05-30',
      billingMonths: 1,
    };

    const validItems: BillingLine[] = [
      {
        id: 'L1',
        title: 'Monthly Subscription',
        amount: 1000,
        entity: 'Main Association',
        entityId: 'ENT-1',
        feeHeadId: 'FH-1',
      },
    ];

    const baseValidationInput = {
      vehicle: validVehicle,
      details: validDetails,
      items: validItems,
      activeBillingEntityIds: new Set(['ENT-1']),
      subtotal: 1000,
      discount: 0,
      isLoadingRules: false,
      isLoadingLinkedFeeRules: false,
      linkedFeeRulesError: null,
      hasPeriodicBillingRule: true,
      billingMonths: 1,
      ruleAmounts: { L1: 1000 },
      isCheckingBlacklist: false,
      blacklistError: null,
      isBlacklisted: false,
    };

    test('passes with no error messages for valid input', () => {
      const messages = getBillValidationMessages(baseValidationInput);
      assert.deepEqual(messages, []);
    });

    test('blocks if vehicle is missing', () => {
      const messages = getBillValidationMessages({ ...baseValidationInput, vehicle: null });
      assert.ok(messages.includes('पहिले सवारी छान्नुहोस्।'));
    });

    test('blocks if vehicle is checking blacklist, has error, or is blacklisted', () => {
      assert.ok(
        getBillValidationMessages({ ...baseValidationInput, isCheckingBlacklist: true })
          .includes('सवारीको कालोसूची अवस्था जाँच हुँदैछ।'),
      );
      assert.ok(
        getBillValidationMessages({ ...baseValidationInput, blacklistError: 'Network down' })
          .includes('कालोसूची अवस्था जाँच गर्न सकिएन: Network down'),
      );
      assert.ok(
        getBillValidationMessages({ ...baseValidationInput, isBlacklisted: true })
          .includes('यो सवारी कालोसूचीमा छ। यसका लागि बिल बनाउन मिल्दैन।'),
      );
    });

    test('blocks if branch code is missing or empty', () => {
      const messages = getBillValidationMessages({
        ...baseValidationInput,
        details: { ...validDetails, branchCode: '   ' },
      });
      assert.ok(messages.some((msg) => msg.includes('शाखाको कोड उपलब्ध छैन')));
    });

    test('blocks if period start is after period end', () => {
      const messages = getBillValidationMessages({
        ...baseValidationInput,
        details: { ...validDetails, periodStart: '2081-06-01', periodEnd: '2081-05-01' },
      });
      assert.ok(messages.includes('अवधिको सुरु मिति अन्त्य मितिभन्दा पछि हुन मिल्दैन।'));
    });

    test('validates billing months for periodic rules (must be integer 1 to 12)', () => {
      assert.ok(
        getBillValidationMessages({ ...baseValidationInput, billingMonths: 0 })
          .some((msg) => msg.includes('१ देखि १२ सम्मको बिलिङ महिना छान्नुहोस्')),
      );
      assert.ok(
        getBillValidationMessages({ ...baseValidationInput, billingMonths: 13 })
          .some((msg) => msg.includes('१ देखि १२ सम्मको बिलिङ महिना छान्नुहोस्')),
      );
      assert.ok(
        getBillValidationMessages({ ...baseValidationInput, billingMonths: 2.5 })
          .some((msg) => msg.includes('१ देखि १२ सम्मको बिलिङ महिना छान्नुहोस्')),
      );
    });

    test('blocks when items list is empty', () => {
      const messages = getBillValidationMessages({
        ...baseValidationInput,
        items: [],
        subtotal: 0,
      });
      assert.ok(messages.some((msg) => msg.includes('बिलमा कम्तीमा एउटा शुल्क थप्नुहोस्')));
    });

    test('blocks if item has empty title, missing entity ID, or inactive entity ID', () => {
      const invalidItem: BillingLine = {
        id: 'L1',
        title: '   ',
        amount: 500,
        entity: '',
        entityId: 'INACTIVE-ENT',
      };
      const messages = getBillValidationMessages({
        ...baseValidationInput,
        items: [invalidItem],
        subtotal: 500,
      });
      assert.ok(messages.includes('सबै शुल्कका लागि शीर्षक छान्नुहोस्।'));
      assert.ok(messages.includes('निष्क्रिय Billing Entity भएको शुल्कमा बिल बनाउन मिल्दैन। सक्रिय Billing Entity चयन गर्नुहोस्।'));
    });

    test('blocks negative item amounts', () => {
      const negativeItem: BillingLine = {
        id: 'L1',
        title: 'Refund',
        amount: -100,
        entity: 'Main',
        entityId: 'ENT-1',
      };
      const messages = getBillValidationMessages({
        ...baseValidationInput,
        items: [negativeItem],
        subtotal: -100,
      });
      assert.ok(messages.includes('शुल्क रकम शून्य वा सोभन्दा बढी हुनुपर्छ।'));
    });

    test('enforces manual amount override permission based on branch setting', () => {
      const standardRuleItem: BillingLine = {
        ...validItems[0],
        ruleId: 'L1',
      };
      const standardMessages = getBillValidationMessages({
        ...baseValidationInput,
        details: { ...validDetails, allowManualReceiptAmountOverride: false },
        items: [standardRuleItem],
        subtotal: 1000,
        ruleAmounts: { L1: 1000 },
      });
      assert.deepEqual(standardMessages, []);

      const manualItem: BillingLine = {
        id: 'L1',
        title: 'Special Fee',
        amount: 800,
        entity: 'Main',
        entityId: 'ENT-1',
        ruleId: 'L1',
        isManual: true,
      };
      const blockedMessages = getBillValidationMessages({
        ...baseValidationInput,
        details: { ...validDetails, allowManualReceiptAmountOverride: false },
        items: [manualItem],
        subtotal: 800,
      });
      assert.ok(blockedMessages.includes('चयन गरिएको शाखामा Manual Amount Override अनुमति छैन।'));

      const allowedMessages = getBillValidationMessages({
        ...baseValidationInput,
        details: { ...validDetails, allowManualReceiptAmountOverride: true },
        items: [manualItem],
        subtotal: 800,
      });
      assert.equal(allowedMessages.length, 0);
    });

    test('blocks invalid discount values: below 0 or above subtotal; allows discount equal to subtotal', () => {
      assert.ok(
        getBillValidationMessages({ ...baseValidationInput, discount: -50 })
          .includes('छुट रकम कुल रकमभन्दा बढी हुन मिल्दैन।'),
      );
      assert.ok(
        getBillValidationMessages({ ...baseValidationInput, discount: 1500, subtotal: 1000 })
          .includes('छुट रकम कुल रकमभन्दा बढी हुन मिल्दैन।'),
      );
      const messagesEqual = getBillValidationMessages({ ...baseValidationInput, discount: 1000, subtotal: 1000 });
      assert.equal(messagesEqual.length, 0);
    });
  });

  describe('Duplicate Bill Check (findDuplicateBillItems)', () => {
    const newBill = {
      vehicle: { id: 'V1', vehicleNumber: 'Ba 1 Ja 100', vehicleType: 'Taxi', ownerName: 'Ram', phone: '980', address: 'Ktm' },
      branch: { id: 'B1', name: 'Kathmandu', BranchCode: 'KTM', address: 'Ktm', phone: '01', contactPerson: 'Mgr' },
      fiscalYear: 'FY8182',
      periodStart: '2081-01-01',
      periodEnd: '2081-01-30',
      items: [
        { feeHeadId: 'FH-1', billingEntityId: 'ENT-1', billingEntity: 'Sangh', ruleId: 'R-1', amount: 500, title: 'Monthly Dues' },
      ],
    };

    test('detects duplicate when vehicle, branch, fiscal year, period, and fee item match', () => {
      const existingBills = [
        {
          id: 'BILL-99',
          receiptNumber: 'KTM.99',
          vehicleNumber: 'Ba 1 Ja 100',
          branchName: 'Kathmandu',
          bill: {
            content: {
              vehicle: { id: 'V1', vehicleNumber: 'Ba 1 Ja 100', vehicleType: 'Taxi', ownerName: 'Ram', phone: '980', address: 'Ktm' },
              branch: { id: 'B1', name: 'Kathmandu', BranchCode: 'KTM', address: 'Ktm', phone: '01', contactPerson: 'Mgr' },
              fiscalYear: 'FY8182',
              fiscalYearName: '2081/82',
              periodStart: '2081-01-01',
              periodEnd: '2081-01-30',
              billingDate: '2081-01-02',
              billingMonths: 1,
              items: [
                { feeHeadId: 'FH-1', billingEntityId: 'ENT-1', billingEntity: 'Sangh', ruleId: 'R-1', amount: 500, title: 'Monthly Dues' },
              ],
              subtotal: 500,
              discount: 0,
              total: 500,
              paymentMethod: 'नगद',
              note: '',
            },
          },
        },
      ];

      const duplicates = findDuplicateBillItems(newBill, existingBills);
      assert.equal(duplicates.length, 1);
      assert.equal(duplicates[0].existingBillId, 'BILL-99');
      assert.equal(duplicates[0].receiptNumber, 'KTM.99');
      assert.equal(duplicates[0].feeHeadId, 'FH-1');
      assert.equal(duplicates[0].existingAmount, 500);
    });

    test('does not detect duplicate when billing periods differ', () => {
      const existingBills = [
        {
          id: 'BILL-99',
          bill: {
            content: {
              vehicle: { id: 'V1', vehicleNumber: 'Ba 1 Ja 100', vehicleType: 'Taxi', ownerName: 'Ram', phone: '980', address: 'Ktm' },
              branch: { id: 'B1', name: 'Kathmandu', BranchCode: 'KTM', address: 'Ktm', phone: '01', contactPerson: 'Mgr' },
              fiscalYear: 'FY8182',
              fiscalYearName: '2081/82',
              periodStart: '2081-02-01',
              periodEnd: '2081-02-30',
              billingDate: '2081-02-02',
              billingMonths: 1,
              items: [
                { feeHeadId: 'FH-1', billingEntityId: 'ENT-1', billingEntity: 'Sangh', ruleId: 'R-1', amount: 500, title: 'Monthly Dues' },
              ],
              subtotal: 500,
              discount: 0,
              total: 500,
              paymentMethod: 'नगद',
              note: '',
            },
          },
        },
      ];

      const duplicates = findDuplicateBillItems(newBill, existingBills);
      assert.equal(duplicates.length, 0);
    });

    test('does not detect duplicate when fee heads differ', () => {
      const existingBills = [
        {
          id: 'BILL-99',
          bill: {
            content: {
              vehicle: { id: 'V1', vehicleNumber: 'Ba 1 Ja 100', vehicleType: 'Taxi', ownerName: 'Ram', phone: '980', address: 'Ktm' },
              branch: { id: 'B1', name: 'Kathmandu', BranchCode: 'KTM', address: 'Ktm', phone: '01', contactPerson: 'Mgr' },
              fiscalYear: 'FY8182',
              fiscalYearName: '2081/82',
              periodStart: '2081-01-01',
              periodEnd: '2081-01-30',
              billingDate: '2081-01-02',
              billingMonths: 1,
              items: [
                { feeHeadId: 'FH-DIFFERENT', billingEntityId: 'ENT-1', billingEntity: 'Sangh', ruleId: 'R-1', amount: 500, title: 'Other' },
              ],
              subtotal: 500,
              discount: 0,
              total: 500,
              paymentMethod: 'नगद',
              note: '',
            },
          },
        },
      ];

      const duplicates = findDuplicateBillItems(newBill, existingBills);
      assert.equal(duplicates.length, 0);
    });
  });

  describe('Bill Payload Construction (buildBillResourceContent)', () => {
    test('builds complete membership BillResourcePayload with correct fields and totals', () => {
      const vehicle: BillingVehicle = {
        id: 'V909',
        tqmsVehicleId: 'V909',
        tqmsVehicleTypeId: 'T1',
        vehicleNumber: 'Ba 3 Kha 5555',
        vehicleType: 'Truck',
        ownerName: 'Bikash Rai',
        operatorName: 'Hari Driver',
        route: 'Bagmati Province (P3), Kathmandu',
        phone: '9811111111',
        smsPhone: '9811111111',
        ownerAddress: 'Bharatpur',
        branch: 'Narayangarh',
        fiscalYear: '',
        billingDate: '',
        periodStart: '',
        periodEnd: '',
        billingMonths: 0,
        company: '',
        companyShare: '',
        rate: '',
        rateDate: '',
        previousPeriod: '',
        remainingPeriod: '',
        resourceContent: {},
      };

      const input: MembershipBillInput = {
        billingType: 'MEMBERSHIP',
        vehicle,
        details: {
          branchId: 'BR-10',
          branchName: 'Narayangarh Branch',
          branchCode: 'NAR',
          branchAddress: 'Narayangarh',
          branchPhone: '056-520000',
          branchContactPerson: 'Shiva',
          allowManualReceiptAmountOverride: false,
          fiscalYear: 'FY-8182',
          fiscalYearName: '2081/82',
          billingDate: '2081-04-15',
          periodStart: '2081-04-01',
          periodEnd: '2081-04-30',
          billingMonths: 1,
        },
        items: [
          {
            id: 'item-1',
            feeHeadId: 'FH-10',
            title: 'Sangh Membership',
            entityId: 'ENT-5',
            entity: 'Sangh Chitwan',
            ruleId: 'RULE-1',
            billingMonths: 2,
            amount: 1500,
          },
        ],
        subtotal: 1500,
        discount: 200,
        paymentMethod: 'नगद',
        note: 'Member paid on time',
        createdBy: {
          id: 'USER-1',
          name: 'Accountant',
          username: 'accountant@sangh.org',
        },
      };

      const payload = buildBillResourceContent(input);
      assert.equal(payload.billingType, 'MEMBERSHIP');
      assert.equal(payload.vehicle.vehicleNumber, 'Ba 3 Kha 5555');
      assert.equal(payload.vehicle.ownerName, 'Bikash Rai');
      assert.equal(payload.vehicle.operatorName, 'Hari Driver');
      assert.equal(payload.vehicle.route, 'Bagmati Province (P3), Kathmandu');
      assert.equal(payload.vehicle.smsPhone, '9811111111');
      assert.equal(payload.branch.id, 'BR-10');
      assert.equal(payload.branch.BranchCode, 'NAR');
      assert.equal(payload.fiscalYear, 'FY-8182');
      assert.equal('fiscalYearId' in payload, false);
      assert.equal(payload.billingDate, '2081-04-15');
      assert.equal(payload.subtotal, 1500);
      assert.equal(payload.discount, 200);
      assert.equal(payload.total, 1300);
      assert.equal(payload.paymentMethod, 'नगद');
      assert.equal(payload.note, 'Member paid on time');
      assert.equal(payload.createdBy?.name, 'Accountant');
      assert.equal(payload.items.length, 1);
      assert.equal(payload.items[0].title, 'Sangh Membership');
      assert.equal(payload.items[0].amount, 1500);
      assert.equal(payload.items[0].billingMonths, 2);
    });

    test('creates a new bill with only one owner name when TQMS marks that owner in both roles', () => {
      const vehicle: BillingVehicle = {
        id: 'V910',
        tqmsVehicleId: 'V910',
        tqmsVehicleTypeId: 'T1',
        vehicleNumber: 'Ba 3 Kha 5556',
        vehicleType: 'Truck',
        ownerName: 'Single Owner',
        operatorName: ' single owner ',
        phone: '9811111111',
        smsPhone: '9811111111',
        ownerAddress: 'Bharatpur',
        branch: 'Narayangarh',
        fiscalYear: '',
        billingDate: '',
        periodStart: '',
        periodEnd: '',
        billingMonths: 0,
        company: '',
        companyShare: '',
        rate: '',
        rateDate: '',
        previousPeriod: '',
        remainingPeriod: '',
        resourceContent: {},
      };
      const input: MembershipBillInput = {
        billingType: 'MEMBERSHIP',
        vehicle,
        details: {
          branchId: 'BR-10',
          branchName: 'Narayangarh Branch',
          branchCode: 'NAR',
          branchAddress: 'Narayangarh',
          branchPhone: '056-520000',
          branchContactPerson: 'Shiva',
          allowManualReceiptAmountOverride: false,
          fiscalYear: 'FY-8182',
          fiscalYearName: '2081/82',
          billingDate: '2081-04-15',
          periodStart: '2081-04-01',
          periodEnd: '2081-04-30',
          billingMonths: 1,
        },
        items: [],
        subtotal: 0,
        discount: 0,
        paymentMethod: 'नगद',
        note: '',
      };

      const payload = buildBillResourceContent(input);
      assert.equal(payload.vehicle.ownerName, 'Single Owner');
      assert.equal('operatorName' in payload.vehicle, false);
    });

    test('includes billing vehicleResourceId and cacheId in BillResource top-level and vehicle object while keeping vehicle.id as tqmsVehicleId', async () => {
      const baseVehicle: BillingVehicle = {
        id: '6490',
        vehicleResourceId: '6490',
        cacheId: '6490',
        tqmsVehicleId: '36064',
        tqmsVehicleTypeId: 'T1',
        vehicleNumber: 'Ba 3 Kha 5558',
        vehicleType: 'Truck',
        ownerName: 'Ram Owner',
        phone: '9811111111',
        smsPhone: '9811111111',
        ownerAddress: 'Bharatpur',
        branch: 'Narayangarh',
        fiscalYear: '',
        billingDate: '',
        periodStart: '',
        periodEnd: '',
        billingMonths: 0,
        company: '',
        companyShare: '',
        rate: '',
        rateDate: '',
        previousPeriod: '',
        remainingPeriod: '',
        resourceContent: {},
      };
      const baseDetails: BillDetails = {
        branchId: 'BR-10',
        branchName: 'Narayangarh Branch',
        branchCode: 'NAR',
        branchAddress: 'Narayangarh',
        branchPhone: '056-520000',
        branchContactPerson: 'Shiva',
        allowManualReceiptAmountOverride: false,
        fiscalYear: '2083/84',
        fiscalYearName: '2083/84',
        billingDate: '2026-11-27',
        periodStart: '2026-11-27',
        periodEnd: '2026-12-26',
        billingMonths: 1,
      };

      const withResourceId = buildBillResourceContent({
        billingType: 'MEMBERSHIP',
        vehicle: baseVehicle,
        details: baseDetails,
        items: [],
        subtotal: 0,
        discount: 0,
        paymentMethod: 'नगद',
        note: '',
      });
      assert.equal(withResourceId.vehicleResourceId, '6490');
      assert.equal(withResourceId.cacheId, '6490');
      assert.equal(withResourceId.vehicle.vehicleResourceId, '6490');
      assert.equal(withResourceId.vehicle.cacheId, '6490');
      assert.equal(withResourceId.vehicle.id, '36064');

      const withDistinctIds = buildBillResourceContent({
        billingType: 'MEMBERSHIP',
        vehicle: { ...baseVehicle, vehicleResourceId: '8821', cacheId: '6490' },
        details: baseDetails,
        items: [],
        subtotal: 0,
        discount: 0,
        paymentMethod: 'नगद',
        note: '',
      });
      assert.equal(withDistinctIds.vehicleResourceId, '8821');
      assert.equal(withDistinctIds.cacheId, '6490');
      assert.equal(withDistinctIds.vehicle.vehicleResourceId, '8821');
      assert.equal(withDistinctIds.vehicle.cacheId, '6490');

      const onlyVehicleResourceId = buildBillResourceContent({
        billingType: 'MEMBERSHIP',
        vehicle: { ...baseVehicle, vehicleResourceId: '7711', cacheId: undefined },
        details: baseDetails,
        items: [],
        subtotal: 0,
        discount: 0,
        paymentMethod: 'नगद',
        note: '',
      });
      assert.equal(onlyVehicleResourceId.vehicleResourceId, '7711');
      assert.equal(onlyVehicleResourceId.cacheId, '7711');
      assert.equal(onlyVehicleResourceId.vehicle.cacheId, '7711');

      const onlyCacheId = buildBillResourceContent({
        billingType: 'MEMBERSHIP',
        vehicle: { ...baseVehicle, vehicleResourceId: undefined, cacheId: '5511' },
        details: baseDetails,
        items: [],
        subtotal: 0,
        discount: 0,
        paymentMethod: 'नगद',
        note: '',
      });
      assert.equal(onlyCacheId.vehicleResourceId, '5511');
      assert.equal(onlyCacheId.cacheId, '5511');
      assert.equal(onlyCacheId.vehicle.vehicleResourceId, '5511');

      const withoutResourceId = buildBillResourceContent({
        billingType: 'MEMBERSHIP',
        vehicle: { ...baseVehicle, id: '36064', vehicleResourceId: undefined, cacheId: undefined },
        details: baseDetails,
        items: [],
        subtotal: 0,
        discount: 0,
        paymentMethod: 'नगद',
        note: '',
      });
      assert.equal('vehicleResourceId' in withoutResourceId, false);
      assert.equal('cacheId' in withoutResourceId, false);
      assert.equal('vehicleResourceId' in withoutResourceId.vehicle, false);
      assert.equal('cacheId' in withoutResourceId.vehicle, false);
      assert.equal(withoutResourceId.vehicle.id, '36064');

      let postedPath = '';
      let postedBody: Record<string, unknown> | null = null;
      apiClient.post = async <T>(reqPath: string, body?: unknown): Promise<T> => {
        postedPath = reqPath;
        postedBody = body as Record<string, unknown>;
        return { id: 901 } as T;
      };

      const saved = await createBill({
        billingType: 'MEMBERSHIP',
        vehicle: { ...baseVehicle, vehicleResourceId: '8821', cacheId: '6490' },
        details: baseDetails,
        items: [],
        subtotal: 500,
        discount: 0,
        paymentMethod: 'नगद',
        note: '',
      });
      assert.equal(saved.id, '901');
      assert.equal(postedPath, 'create/BillResource');
      assert.equal((postedBody as Record<string, unknown> | null)?.resource_name, 'BillResource');
      const inner = (postedBody as { inner_content?: Record<string, unknown> } | null)?.inner_content;
      assert.equal(inner?.vehicleResourceId, '8821');
      assert.equal(inner?.cacheId, '6490');
      const innerVehicle = inner?.vehicle as Record<string, unknown> | undefined;
      assert.equal(innerVehicle?.id, '36064');
      assert.equal(innerVehicle?.vehicleResourceId, '8821');
      assert.equal(innerVehicle?.cacheId, '6490');
    });

    test('ensureVehicleResourceId creates a VehicleResource when missing so new bills track vehicleResourceId', async () => {
      const originalGet = apiClient.get;
      let createdBody: Record<string, unknown> | null = null;
      apiClient.get = async <T>(): Promise<T> => ([] as unknown as T);
      apiClient.post = async <T>(_path: string, body?: unknown): Promise<T> => {
        createdBody = body as Record<string, unknown>;
        return { id: 8821 } as T;
      };

      try {
        const vehicle: BillingVehicle = {
          id: '36116',
          tqmsVehicleId: '36116',
          tqmsVehicleTypeId: '9',
          vehicleNumber: 'Province-2-03-001-KA-3772',
          vehicleType: 'Trailer 14 wheeler 25 Ton',
          ownerName: 'Nikesh mainali',
          phone: '9863454545',
          smsPhone: '9863454545',
          ownerAddress: 'Madhesh Province (P2), Mahottari, ,',
          branch: 'Main Branch',
          fiscalYear: '2083/84',
          billingDate: '2026-11-29',
          periodStart: '2026-11-29',
          periodEnd: '2026-12-15',
          billingMonths: 0,
          company: '',
          companyShare: '',
          rate: '',
          rateDate: '',
          previousPeriod: '',
          remainingPeriod: '',
          resourceContent: {},
        };

        const resolvedId = await ensureVehicleResourceId(vehicle);
        assert.equal(resolvedId, '8821');
        assert.equal((createdBody as Record<string, unknown> | null)?.resource_name, 'VehicleResource');

        const payload = buildBillResourceContent({
          billingType: 'MEMBERSHIP',
          vehicle: { ...vehicle, vehicleResourceId: resolvedId },
          details: {
            branchId: '1',
            branchName: 'Main Branch',
            branchCode: 'MAIN',
            branchAddress: 'Hetauda-4,Parijatpath',
            branchPhone: '057-522338',
            branchContactPerson: '',
            allowManualReceiptAmountOverride: false,
            fiscalYear: '2083/84',
            fiscalYearName: '2083/84',
            billingDate: '2026-11-29',
            periodStart: '2026-11-29',
            periodEnd: '2026-12-15',
            billingMonths: 0,
          },
          items: [],
          subtotal: 100,
          discount: 0,
          paymentMethod: 'नगद',
          note: '',
        });
        assert.equal(payload.vehicleResourceId, '8821');
        assert.equal(payload.vehicle.vehicleResourceId, '8821');
        assert.equal(payload.vehicle.id, '36116');
        assert.equal(payload.fiscalYear, '2083/84');
        assert.equal('fiscalYearId' in payload, false);
      } finally {
        apiClient.get = originalGet;
      }
    });

    test('renders वित्तीय वर्ष in Nepali numerals inside VehicleBilling workspace selector', () => {
      const fiscalYears: FiscalYear[] = [
        {
          id: 'fy-2083',
          code: '2083/84',
          name: '2083/84',
          startDate: '2026-07-17',
          endDate: '2027-07-16',
          status: 'ACTIVE',
          isDefault: true,
        },
      ];
      const vehicle: BillingVehicle = {
        id: '36064',
        tqmsVehicleId: '36064',
        tqmsVehicleTypeId: '1',
        vehicleNumber: 'BA-09-KHA-5555',
        vehicleType: 'Truck',
        ownerName: 'Dinesh Kumar Shrestha',
        phone: '9803205738',
        smsPhone: '9803205738',
        ownerAddress: 'Hetauda',
        branch: 'Main Branch',
        fiscalYear: '2083/84',
        billingDate: '2026-11-28',
        periodStart: '2026-11-28',
        periodEnd: '2027-07-16',
        billingMonths: 1,
        company: '',
        companyShare: '',
        rate: '',
        rateDate: '',
        previousPeriod: '',
        remainingPeriod: '',
        resourceContent: {},
      };

      const html = renderComponentHtml(
        createElement(
          QueryClientProvider,
          { client: createQueryClient() },
          createElement(VehicleBilling, {
            vehicle,
            fiscalYears,
            selectedFiscalYear: 'fy-2083',
            isLoadingBillingRules: false,
            billingRulesError: null,
            billingMonths: 1,
            hasRecurringRule: false,
            periodEndStrategy: null,
            onFiscalYearChange: () => {},
            onReloadBillingRules: () => {},
            onBillingDetailsChange: () => {},
          }),
        ),
      );

      assertContainsText(html, '२०८३/८४');
      assertExcludesText(html, '2083/84');
    });

    test('resolveFiscalYearStartDate returns first day of selected fiscal year and VehicleBilling syncs देखि and सम्म on fiscal year change', () => {
      const fy2082 = resolveFiscalYearStartDate({
        id: '2082/83',
        code: '2082/83',
        name: '2082/83',
        startDate: '2025-07-17',
        endDate: '2026-07-16',
        status: 'ACTIVE',
      });
      assert.ok(fy2082);
      assert.equal(formatBikramSambatDate(fy2082), '2082-04-01');

      const fy2083FromLabelFallback = resolveFiscalYearStartDate({
        id: '2083/84',
        code: '2083/84',
        name: '2083/84',
        startDate: '',
        endDate: '',
        status: 'ACTIVE',
      });
      assert.ok(fy2083FromLabelFallback);
      assert.equal(formatBikramSambatDate(fy2083FromLabelFallback), '2083-04-01');

      assert.equal(resolveFiscalYearStartDate(undefined), undefined);
      assert.equal(
        resolveFiscalYearStartDate({
          id: 'bad',
          code: 'invalid',
          name: 'invalid',
          startDate: 'not-a-date',
          endDate: '',
          status: 'ACTIVE',
        }),
        undefined,
      );

      const source = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'VehicleBilling.tsx');
      assert.ok(source.includes('const fiscalYearStart = resolveFiscalYearStartDate(activeFiscalYear);'));
      assert.ok(source.includes('setPeriodStart(fiscalYearStart);'));
      assert.ok(source.includes('setPeriodEnd(fiscalYearStart);'));
    });

    test('renders fee head selection checkboxes and periodic monthly selector even when allowManualAmountOverride is false', () => {
      const html = renderComponentHtml(
        createElement(BillingItems, {
          items: [
            {
              id: 'rule-monthly',
              title: 'मासिक शुल्क',
              amount: 900,
              entity: 'नारायणी संघ',
              entityId: 'ent-1',
              feeHeadId: 'fh-monthly',
              ruleId: 'rule-monthly',
              billingMonths: 2,
            },
            {
              id: 'rule-annual',
              title: 'वार्षिक शुल्क',
              amount: 500,
              entity: 'नारायणी संघ',
              entityId: 'ent-1',
              feeHeadId: 'fh-annual',
              ruleId: 'rule-annual',
            },
          ],
          feeHeads: [
            { id: 'fh-monthly', name: 'मासिक शुल्क', status: 'ACTIVE', fiscalYear: '2083/84' },
            { id: 'fh-annual', name: 'वार्षिक शुल्क', status: 'ACTIVE', fiscalYear: '2083/84' },
          ],
          entities: [
            {
              id: 'ent-1',
              entity: 'नारायणी संघ',
              registrationNumber: '1',
              panNumber: '1',
              contactPerson: 'Admin',
              email: 'admin@example.org',
              phoneNumber: '9800000000',
              hotlineNumber: '',
              website: '',
              address: 'Hetauda',
              status: 'ACTIVE',
              isDefault: true,
            },
          ],
          isLoadingRules: false,
          rulesError: null,
          periodicRuleId: null,
          monthlyPeriodicRuleIds: new Set(['rule-monthly']),
          billingMonths: 3,
          allowManualAmountOverride: false,
          selectedItemIds: new Set<string>(),
          autoLinkedItemIds: new Set<string>(),
          onChange: () => {},
          onSelectItemForReceipt: () => {},
          onDeselectItemFromReceipt: () => {},
          onAddManualItem: () => {},
          onDeleteManualItem: () => {},
          onReloadRules: () => {},
        }),
      );

      assertContainsText(html, 'मासिक शुल्क छान्नुहोस्');
      assertContainsText(html, 'वार्षिक शुल्क छान्नुहोस्');
      assertContainsText(html, 'मासिक शुल्क को बिलिङ महिना संख्या');
      assertContainsText(html, 'value="2"');
      assertContainsText(html, 'नारायणी संघ');
      assertExcludesText(html, 'role="combobox"');
      assertContainsText(html, 'महिना');
    });

    test('renders manual fee deletion and editable billing entity controls', () => {
      const html = renderComponentHtml(
        createElement(BillingItems, {
          items: [{
            id: 'manual-1',
            title: 'म्यानुअल शुल्क',
            amount: 250,
            entity: 'नारायणी संघ',
            entityId: 'ent-1',
            feeHeadId: 'fh-manual',
            isManual: true,
          }],
          feeHeads: [
            { id: 'fh-manual', name: 'म्यानुअल शुल्क', status: 'ACTIVE', fiscalYear: '2083/84' },
          ],
          entities: [{
            id: 'ent-1',
            entity: 'नारायणी संघ',
            registrationNumber: '1',
            panNumber: '1',
            contactPerson: 'Admin',
            email: 'admin@example.org',
            phoneNumber: '9800000000',
            hotlineNumber: '',
            website: '',
            address: 'Hetauda',
            status: 'ACTIVE',
            isDefault: true,
          }],
          isLoadingRules: false,
          rulesError: null,
          periodicRuleId: null,
          billingMonths: 1,
          allowManualAmountOverride: true,
          selectedItemIds: new Set(['manual-1']),
          autoLinkedItemIds: new Set<string>(),
          onChange: () => {},
          onSelectItemForReceipt: () => {},
          onDeselectItemFromReceipt: () => {},
          onAddManualItem: () => {},
          onDeleteManualItem: () => {},
          onReloadRules: () => {},
        }),
      );

      assertContainsText(html, 'म्यानुअल शुल्क हटाउनुहोस्');
      assertContainsText(html, 'role="combobox"');
    });
  });
});
