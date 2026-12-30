import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
	buildReconciliationVehicleHistoryPayload,
	cleanVehicleInnerContent,
	clearReconciledVehicleSnapshots,
	compareVehiclesForReconciliation,
	executeReconciliationDecision,
	getReconciledVehicleSnapshot,
	isOwnerReconciliationDiff,
	normalizeReconciliationText,
	prepareFirstBillCacheSyncPayload,
	prepareNewMemberPayload,
	prepareOwnerChangePayload,
	prepareTqmsUpdatePayload,
	reconcileVehicleLookup,
	recordReconciledVehicleSnapshot,
	resolveVehicleOwners,
	vehicleResourceToBillingVehicle,
	type ReconciliationAttemptCheckpoint,
} from '@/features/reconciliation';
import { buildReconciliationFingerprint } from '@/features/reconciliation/utils/reconciliation-helpers';
import {
	createVehicleResource,
	findVehicleResource,
	updateVehicleResource,
	type VehicleResourceDocument,
} from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { apiClient } from '@/lib/api/client';

function createMockBillingVehicle(overrides: Partial<BillingVehicle> = {}): BillingVehicle {
	return {
		id: 'res-1',
		tqmsVehicleId: '101',
		tqmsVehicleTypeId: 'type-bus',
		vehicleNumber: 'BA 01 KHA 1234',
		vehicleType: 'Bus',
		// First is sanchalak & main owner contact (Hari Thapa), second is sawari dhani name (Ram Bahadur)
		operatorName: 'Hari Thapa',
		ownerName: 'Ram Bahadur',
		phone: '9800000000',
		smsPhone: '9800000000',
		ownerAddress: 'Lalitpur',
		branch: 'Lalitpur Branch, Kathmandu Branch',
		fiscalYear: '2081/82',
		billingDate: '2026-05-01',
		periodStart: '2026-05-01',
		periodEnd: '2026-06-01',
		billingMonths: 1,
		company: '',
		companyShare: '',
		rate: '1000',
		rateDate: '2026-05-01',
		previousPeriod: '',
		remainingPeriod: '',
		resourceContent: {
			VehicleId: '101',
			VehicleNumber: 'BA 01 KHA 1234',
			VehicleType: 'Bus',
			Owners: [
				{
					Name: 'Hari Thapa',
					Type: 'Operator',
					Phone: '9800000000',
					Address: 'Lalitpur',
					SanghBranch: 'Lalitpur Branch',
				},
				{
					Name: 'Ram Bahadur',
					Type: 'Main Owner',
					Phone: '9841234567',
					Address: 'Kathmandu',
					SanghBranch: 'Kathmandu Branch',
				},
			],
		},
		...overrides,
	};
}

function createMockResource(
	id = 'res-1',
	innerOverrides: Record<string, unknown> = {},
	externalContent: Record<string, unknown> = {},
): VehicleResourceDocument {
	return {
		id,
		resource: {
			id,
			resource_name: 'VehicleResource',
		},
		innerContent: {
			VehicleId: '101',
			VehicleNumber: 'BA 01 KHA 1234',
			VehicleType: 'Bus',
			VehicleTypeId: 'type-bus',
			Owners: [
				{
					Name: 'Hari Thapa',
					Type: 'Operator',
					Phone: '9800000000',
					Address: 'Lalitpur',
					SanghBranch: 'Lalitpur Branch',
				},
				{
					Name: 'Ram Bahadur',
					Type: 'Main Owner',
					Phone: '9841234567',
					Address: 'Kathmandu',
					SanghBranch: 'Kathmandu Branch',
				},
			],
			...innerOverrides,
		},
		externalContent,
	};
}

function createMockReceipt(
	vehicleId: string,
	vehicleNumber: string,
	vehicleOverrides: Partial<BillingVehicle> = {},
): ReceiptRecord {
	const vehicle = createMockBillingVehicle({ tqmsVehicleId: vehicleId, vehicleNumber, ...vehicleOverrides });
	return {
		id: `bill-${vehicleId}-${vehicleNumber}`,
		billingType: 'MEMBERSHIP',
		receiptNumber: 'MAIN.1',
		fiscalYear: '2083/84',
		vehicleNumber,
		finalDigits: '',
		customerName: vehicle.ownerName,
		organizationName: '',
		billingDate: '2083-01-01',
		paymentDate: '2083-01-01',
		validUntil: '2083-12-30',
		paymentMethod: 'नगद',
		status: 'PAID',
		totalAmount: 100,
		branchName: 'Main',
		userName: 'Admin',
		printedCopyCount: 0,
		bill: {
			id: 'bill-id',
			receiptNumber: 'MAIN.1',
			createdAt: '2026-01-01T00:00:00.000Z',
			content: {
				billingType: 'MEMBERSHIP',
				vehicle: {
					id: vehicleId,
					vehicleNumber,
					vehicleType: vehicle.vehicleType,
					ownerName: vehicle.ownerName,
					operatorName: vehicle.operatorName,
					phone: vehicle.phone,
					address: vehicle.ownerAddress,
				},
				branch: {
					id: 'branch-1',
					name: 'Main',
					BranchCode: 'MAIN',
					address: '',
					phone: '',
					contactPerson: '',
				},
				fiscalYear: 'fy-1',
				fiscalYearName: '2083/84',
				billingDate: '2083-01-01',
				periodStart: '2083-01-01',
				periodEnd: '2083-01-01',
				billingMonths: 1,
				items: [],
				subtotal: 100,
				discount: 0,
				total: 100,
				paymentMethod: 'नगद',
				note: '',
			},
		},
	};
}

describe('Vehicle Reconciliation Utility Suite', () => {
	describe('Owner Resolution Domain Logic (Single vs Two Owners)', () => {
		test('when single owner is present: same person is both sawari dhani and sanchalak', () => {
			const owners = [
				{
					Name: 'Bikram Adhikari',
					Phone: '9841111111',
					Address: 'Chitwan',
					SanghBranch: 'Chitwan Branch',
				},
			];

			const resolved = resolveVehicleOwners(owners);
			assert.equal(resolved.sawariDhaniName, 'Bikram Adhikari');
			assert.equal(resolved.sanchalakName, 'Bikram Adhikari'); // Same is sawari dhani and sanchalak
			assert.equal(resolved.phone, '9841111111');
			assert.equal(resolved.ownerAddress, 'Chitwan');
			assert.equal(resolved.branch, 'Chitwan Branch');
		});

		test('when two owners are present: first is sanchalak and main contact, second is sawari dhani', () => {
			const owners = [
				{
					Name: 'Sanchalak First Person',
					Phone: '9801000000',
					Address: 'Pokhara',
					SanghBranch: 'Pokhara Branch',
				},
				{
					Name: 'Sawari Dhani Second Person',
					Phone: '9841999999',
					Address: 'Kathmandu',
					SanghBranch: 'Kathmandu Branch',
				},
			];

			const resolved = resolveVehicleOwners(owners);
			assert.equal(resolved.sanchalakName, 'Sanchalak First Person'); // First is sanchalak
			assert.equal(resolved.sawariDhaniName, 'Sawari Dhani Second Person'); // Second is sawari dhani
			assert.equal(resolved.phone, '9801000000'); // Main owner (first) phone
			assert.equal(resolved.ownerAddress, 'Pokhara'); // Main owner (first) address
		});
	});

	describe('normalizeReconciliationText', () => {
		test('normalizes null, undefined, and empty string to empty string', () => {
			assert.equal(normalizeReconciliationText(null), '');
			assert.equal(normalizeReconciliationText(undefined), '');
			assert.equal(normalizeReconciliationText(''), '');
			assert.equal(normalizeReconciliationText('   '), '');
		});

		test('normalizes dash and placeholder markers to empty string', () => {
			assert.equal(normalizeReconciliationText('—'), '');
			assert.equal(normalizeReconciliationText('-'), '');
			assert.equal(normalizeReconciliationText('none'), '');
			assert.equal(normalizeReconciliationText('NONE'), '');
			assert.equal(normalizeReconciliationText('null'), '');
			assert.equal(normalizeReconciliationText('मालिकको विवरण उपलब्ध छैन'), '');
			assert.equal(normalizeReconciliationText('सवारी प्रकार उपलब्ध छैन'), '');
		});

		test('normalizes case and internal multiple whitespaces', () => {
			assert.equal(normalizeReconciliationText('  Ba  01   KHA  1234 '), 'ba 01 kha 1234');
			assert.equal(normalizeReconciliationText('Narayangarh   Branch'), 'narayangarh branch');
		});
	});

	describe('compareVehiclesForReconciliation', () => {
		test('reports no changes when billing and TQMS details match exactly or with superficial spacing/case differences', () => {
			const billing = createMockBillingVehicle();
			const tqms = createMockBillingVehicle({
				vehicleNumber: 'ba 01 kha 1234',
				ownerName: 'Ram Bahadur  ',
				branch: 'Lalitpur Branch, Kathmandu Branch',
			});

			const diffs = compareVehiclesForReconciliation(billing, tqms);
			const changed = diffs.filter((d) => d.isChanged);

			assert.equal(changed.length, 0);
			assert.equal(diffs.length, 8); // Excludes sthaniya (branch); includes owners array diff
		});

		test('detects ownership change between Billing and TQMS', () => {
			const billing = createMockBillingVehicle({ ownerName: 'Old Owner' });
			const tqms = createMockBillingVehicle({ ownerName: 'New TQMS Owner' });

			const diffs = compareVehiclesForReconciliation(billing, tqms);
			const ownerDiff = diffs.find((d) => d.key === 'ownerName');

			assert.ok(ownerDiff);
			assert.equal(ownerDiff?.isChanged, true);
			assert.equal(ownerDiff?.billingValue, 'Old Owner');
			assert.equal(ownerDiff?.tqmsValue, 'New TQMS Owner');
		});

		test('detects changes in the Owners array (e.g. single owner converted to two owners)', () => {
			const billing = createMockBillingVehicle({
				resourceContent: {
					Owners: [
						{ Name: 'Only Single Owner', Phone: '9841000000', SanghBranch: 'Kathmandu' },
					],
				},
			});
			const tqms = createMockBillingVehicle({
				resourceContent: {
					Owners: [
						{ Name: 'Sanchalak Operator', Phone: '9801000000', SanghBranch: 'Lalitpur' },
						{ Name: 'Sawari Dhani Owner', Phone: '9841000000', SanghBranch: 'Kathmandu' },
					],
				},
			});

			const diffs = compareVehiclesForReconciliation(billing, tqms);
			const ownersDiff = diffs.find((d) => d.key === 'owners');

			assert.ok(ownersDiff);
			assert.equal(ownersDiff?.isChanged, true);
		});

		test('does not trigger reconciliation or owner change popup when only sthaniya (SanghBranch) changes in TQMS', () => {
			const billing = createMockBillingVehicle({
				branch: 'Lumbini Truck Yatayat Byawasayi Sangh',
				resourceContent: {
					VehicleId: '101',
					VehicleNumber: 'BA 01 KHA 1234',
					VehicleType: 'Bus',
					Owners: [
						{ Name: 'Hari Thapa', Type: 'Operator', Phone: '9800000000', Address: 'Lalitpur', SanghBranch: 'Lumbini Truck Yatayat Byawasayi Sangh' },
						{ Name: 'Ram Bahadur', Type: 'Main Owner', Phone: '9841234567', Address: 'Kathmandu', SanghBranch: 'Lumbini Truck Yatayat Byawasayi Sangh' },
					],
				},
			});
			const tqms = createMockBillingVehicle({
				branch: 'Loadboard sthaniya',
				resourceContent: {
					VehicleId: '101',
					VehicleNumber: 'BA 01 KHA 1234',
					VehicleType: 'Bus',
					Owners: [
						{ Name: 'Hari Thapa', Type: 'Operator', Phone: '9800000000', Address: 'Lalitpur', SanghBranch: 'Loadboard sthaniya' },
						{ Name: 'Ram Bahadur', Type: 'Main Owner', Phone: '9841234567', Address: 'Kathmandu', SanghBranch: 'Loadboard sthaniya' },
					],
				},
			});

			const diffs = compareVehiclesForReconciliation(billing, tqms);
			const changedDiffs = diffs.filter((d) => d.isChanged);
			const changedOwnerDiffs = diffs.filter((d) => isOwnerReconciliationDiff(d) && d.isChanged);
			const branchDiff = diffs.find((d) => d.key === 'branch');
			const ownersDiff = diffs.find((d) => d.key === 'owners');

			assert.equal(branchDiff, undefined);
			assert.equal(changedDiffs.length, 0);
			assert.equal(changedOwnerDiffs.length, 0);
			assert.ok(ownersDiff);
			assert.ok(!ownersDiff.billingValue.includes('शाखा'));
			assert.ok(!ownersDiff.tqmsValue.includes('शाखा'));
			assert.ok(!ownersDiff.tqmsValue.includes('Loadboard sthaniya'));
		});
	});

	describe('vehicleResourceToBillingVehicle mapping', () => {
		test('converts VehicleResourceDocument to BillingVehicle respecting two owners rule', () => {
			const resource = createMockResource();
			const vehicle = vehicleResourceToBillingVehicle(resource);

			assert.equal(vehicle.id, 'res-1');
			assert.equal(vehicle.tqmsVehicleId, '101');
			assert.equal(vehicle.tqmsVehicleTypeId, 'type-bus');
			assert.equal(vehicle.vehicleNumber, 'BA 01 KHA 1234');
			assert.equal(vehicle.vehicleType, 'Bus');
			// First is sanchalak & main owner contact, second is sawari dhani name
			assert.equal(vehicle.operatorName, 'Hari Thapa');
			assert.equal(vehicle.ownerName, 'Ram Bahadur');
			assert.equal(vehicle.phone, '9800000000');
			assert.equal(vehicle.smsPhone, '9800000000');
			assert.equal(vehicle.ownerAddress, 'Lalitpur');
		});

		test('respects single owner rule where ownerName and operatorName are identical', () => {
			const resource = createMockResource('res-single', {
				Owners: [
					{
						Name: 'Gita Sharma',
						Phone: '9841555555',
						Address: 'Bhaktapur',
						SanghBranch: 'Bhaktapur Branch',
					},
				],
			});
			const vehicle = vehicleResourceToBillingVehicle(resource);

			assert.equal(vehicle.ownerName, 'Gita Sharma');
			assert.equal(vehicle.operatorName, 'Gita Sharma'); // Same is sawari dhani and sanchalak
			assert.equal(vehicle.phone, '9841555555');
		});

		test('uses saved external SMS phone or sms tag without replacing the TQMS main owner phone', () => {
			const resource = createMockResource('res-sms', {}, { smsPhone: '9811111111' });
			const vehicle = vehicleResourceToBillingVehicle(resource);

			assert.equal(vehicle.phone, '9800000000');
			assert.equal(vehicle.smsPhone, '9811111111');

			const taggedResource = createMockResource('res-sms-tag', {
				metadata: { tags: ['sangh', 'sms:9822222222'] },
			});
			const taggedVehicle = vehicleResourceToBillingVehicle(taggedResource);
			assert.equal(taggedVehicle.phone, '9800000000');
			assert.equal(taggedVehicle.smsPhone, '9822222222');
		});
	});

	describe('End-to-End Reconcile Vehicle Lookup Flow', () => {
		const originalGet = apiClient.get;
		const originalPost = apiClient.post;
		const originalPut = apiClient.put;

		afterEach(() => {
			apiClient.get = originalGet;
			apiClient.post = originalPost;
			apiClient.put = originalPut;
			clearReconciledVehicleSnapshots();
		});

		test('uses cache and TQMS results from one search response when identical', async () => {
			const callSequence: string[] = [];

			apiClient.get = async <T>(path: string): Promise<T> => {
				callSequence.push(`GET:${path}`);
				throw new Error(`Unexpected VehicleResource read: ${path}`);
			};

			apiClient.post = async <T>(path: string, body: unknown): Promise<T> => {
				callSequence.push(`POST:${path}`);
				assert.equal((body as Record<string, unknown>).vehicle_number, 'BA 01 KHA 1234');
				return JSON.parse(
					JSON.stringify({
						Code: 200,
						Data: {
							cache_results: [{
								cache_id: 6490,
								VehicleId: 101,
								VehicleNumber: 'BA 01 KHA 1234',
								VehicleType: 'Bus',
								Owners: [{ Name: 'Ram Bahadur', Phone: '9841234567' }],
							}],
							tqms_results: [{
							VehicleId: '101',
							VehicleNumber: 'BA 01 KHA 1234',
							VehicleType: 'Bus',
							Owners: [{ Name: 'Ram Bahadur', Phone: '9841234567' }],
							}],
						},
					}),
				);
			};

			const result = await reconcileVehicleLookup('BA 01 KHA 1234', {
				receipts: [createMockReceipt('101', 'BA 01 KHA 1234', { operatorName: '' })],
			});

			assert.deepEqual(callSequence, ['POST:tqms/search']);
			assert.equal(result.type, 'MATCHED');
			assert.equal(result.billingVehicle.id, '6490');
			assert.equal(result.billingVehicle.vehicleResourceId, '6490');
		});

		test('returns RECONCILIATION_REQUIRED when cached details and TQMS details differ', async () => {
			apiClient.get = async <T>(): Promise<T> => {
				throw new Error('Reconciliation should not read VehicleResource.');
			};

			apiClient.post = async <T>(): Promise<T> => {
				return JSON.parse(
					JSON.stringify({
						Data: {
							cache_results: [{
								cache_id: 'cache-101',
								VehicleId: '101',
								VehicleNumber: 'BA 01 KHA 1234',
								VehicleType: 'Bus',
								Owners: [{ Name: 'Old Billing Owner', Phone: '9841000000' }],
							}],
							tqms_results: [{
							VehicleId: '101',
							VehicleNumber: 'BA 01 KHA 1234',
							VehicleType: 'Bus',
							Owners: [
								{ Name: 'New Sanchalak', Phone: '9801000000' },
								{ Name: 'New Sawari Dhani', Phone: '9841999999' },
							],
							}],
						},
					}),
				);
			};

			const result = await reconcileVehicleLookup('BA 01 KHA 1234', {
				receipts: [createMockReceipt('101', 'BA 01 KHA 1234', { operatorName: '' })],
			});

			assert.equal(result.type, 'RECONCILIATION_REQUIRED');
			assert.equal(result.billingVehicle.ownerName, 'Old Billing Owner');
			assert.equal(result.tqmsVehicle.ownerName, 'New Sawari Dhani');
			assert.equal(result.tqmsVehicle.operatorName, 'New Sanchalak');
			const diffKeys = result.diffs.filter((d) => d.isChanged).map((d) => d.key);
			assert.ok(diffKeys.includes('ownerName'));
			assert.ok(diffKeys.includes('operatorName'));
			assert.ok(diffKeys.includes('owners'));
		});

		test('uses the selected cache/TQMS pair without searching again', async () => {
			let searchCalled = false;
			apiClient.get = async <T>(path: string): Promise<T> => {
				throw new Error(`Unexpected VehicleResource read: ${path}`);
			};
			apiClient.post = async <T>(): Promise<T> => {
				searchCalled = true;
				throw new Error('TQMS search should not run when a vehicle is preloaded.');
			};

			const preloadedVehicle = createMockBillingVehicle();
			const result = await reconcileVehicleLookup('BA 01 KHA 1234', {
				preloadedMatch: {
					tqmsVehicle: preloadedVehicle,
					cacheVehicle: createMockBillingVehicle(),
					cacheId: 'cache-101',
					cacheRecord: {
						cache_id: 'cache-101',
						VehicleId: '101',
						VehicleNumber: 'BA 01 KHA 1234',
						VehicleType: 'Bus',
						Owners: [
							{ Name: 'Hari Thapa', Type: 'Operator', Phone: '9800000000' },
							{ Name: 'Ram Bahadur', Type: 'Main Owner', Phone: '9841234567' },
						],
					},
				},
				receipts: [createMockReceipt('101', 'BA 01 KHA 1234')],
			});

			assert.equal(searchCalled, false);
			assert.equal(result.tqmsVehicle, preloadedVehicle);
			assert.equal(result.type, 'MATCHED');
		});

		test('pairs a previous cache vehicle with the current TQMS vehicle by ID when its number changed', async () => {
			apiClient.get = async <T>(path: string): Promise<T> => {
				throw new Error(`Unexpected VehicleResource read: ${path}`);
			};
			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [{
						cache_id: 'cache-101',
						VehicleId: '101',
						VehicleNumber: 'Ga Pra-12-12-GHA-1221',
						VehicleType: 'Bus',
						Owners: [{ Name: 'Old Owner' }],
					}],
					tqms_results: [{
						VehicleId: '101',
						VehicleNumber: 'Ga Pra-12-12-GHA-1223',
						VehicleType: 'Bus',
						Owners: [{ Name: 'New Owner' }],
					}],
				},
			} as T);

			const result = await reconcileVehicleLookup('Ga Pra-12-12-GHA-1223');

			assert.equal(result.type, 'RECONCILIATION_REQUIRED');
			assert.equal(result.billingVehicle.vehicleNumber, 'Ga Pra-12-12-GHA-1221');
			assert.equal(result.tqmsVehicle.vehicleNumber, 'Ga Pra-12-12-GHA-1223');
			assert.ok(result.diffs.some((diff) => diff.key === 'vehicleNumber' && diff.isChanged));
		});

		test('falls back to findVehicleResource by VehicleId when cache_results omits a renamed vehicle', async () => {
			const requestedGetPaths: string[] = [];
			apiClient.get = async <T>(path: string): Promise<T> => {
				requestedGetPaths.push(path);
				if (path.includes('search/VehicleResource/VehicleId/101/')) {
					return [{
						id: 'cache-101',
						resource_name: 'VehicleResource',
						inner_content: {
							VehicleId: '101',
							VehicleNumber: 'Ga Pra-12-12-GHA-1221',
							VehicleType: 'Bus',
							Owners: [{ Name: 'Old Owner', Phone: '9841234567' }],
						},
					}] as T;
				}
				return [] as T;
			};
			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [],
					tqms_results: [{
						VehicleId: '101',
						VehicleNumber: 'Ga Pra-12-12-GHA-1223',
						VehicleType: 'Bus',
						Owners: [{ Name: 'Old Owner', Phone: '9841234567' }],
					}],
				},
			} as T);

			const result = await reconcileVehicleLookup('Ga Pra-12-12-GHA-1223', {
				receipts: [createMockReceipt('101', 'Ga Pra-12-12-GHA-1221')],
			});

			assert.ok(requestedGetPaths.some((path) => path.includes('search/VehicleResource/VehicleId/101/')));
			assert.equal(result.type, 'RECONCILIATION_REQUIRED');
			if (result.type === 'RECONCILIATION_REQUIRED') {
				assert.equal(result.billingVehicle.id, 'cache-101');
				assert.equal(result.billingVehicle.vehicleNumber, 'Ga Pra-12-12-GHA-1221');
				assert.equal(result.tqmsVehicle.vehicleNumber, 'Ga Pra-12-12-GHA-1223');
				assert.ok(result.diffs.some((diff) => diff.key === 'vehicleNumber' && diff.isChanged));
			}
		});

		test('returns RESOURCE_MISSING when vehicle has no VehicleResource', async () => {
			apiClient.get = async () => {
				throw new Error('Request failed (404): No resources found for search query');
			};

			apiClient.post = async <T>(): Promise<T> => {
				return JSON.parse(
					JSON.stringify([
						{
							VehicleId: '202',
							VehicleNumber: 'LU 02 KHA 5678',
							VehicleType: 'Truck',
							Owners: [{ Name: 'Fresh Member', Phone: '9851000000' }],
						},
					]),
				);
			};

			const result = await reconcileVehicleLookup('LU 02 KHA 5678');

			assert.equal(result.type, 'RESOURCE_MISSING');
			assert.equal(result.tqmsVehicle.vehicleNumber, 'LU 02 KHA 5678');
			assert.equal(result.hasBillingHistory, false);
		});

		test('recovers when a past bill exists but VehicleResource is missing', async () => {
			apiClient.get = async () => {
				throw new Error('Request failed (404): No resources found for search query');
			};
			apiClient.post = async <T>(): Promise<T> => ([{
				VehicleId: '101',
				VehicleNumber: 'BA 01 KHA 1234',
				VehicleType: 'Bus',
				Owners: [{ Name: 'Current TQMS Owner' }],
			}] as T);

			const result = await reconcileVehicleLookup('BA 01 KHA 1234', {
				receipts: [createMockReceipt('101', 'BA 01 KHA 1234', { operatorName: '' })],
			});

			assert.equal(result.type, 'RESOURCE_MISSING');
			assert.equal(result.hasBillingHistory, true);
			assert.equal(result.tqmsVehicle.ownerName, 'Current TQMS Owner');
		});

		test('creates a VehicleResource from the selected TQMS vehicle snapshot and returns created ID', async () => {
			let requestPath = '';
			let requestBody: unknown;
			apiClient.post = async <T>(path: string, body: unknown): Promise<T> => {
				requestPath = path;
				requestBody = body;
				return { id: 8123 } as T;
			};

			const vehicle = createMockBillingVehicle();
			const createdId = await createVehicleResource(vehicle);

			assert.equal(createdId, '8123');
			assert.equal(requestPath, 'create/VehicleResource');
			assert.deepEqual(requestBody, {
				resource_name: 'VehicleResource',
				inner_content: {
					...vehicle.resourceContent,
					VehicleId: vehicle.tqmsVehicleId,
					VehicleNumber: vehicle.vehicleNumber,
					VehicleType: vehicle.vehicleType,
					VehicleTypeId: vehicle.tqmsVehicleTypeId,
				},
				external_content: null,
			});
		});

		test('persists latest TQMS details to the cached member immediately when no bill exists', async () => {
			let updatedPath = '';
			let updatedBody: Record<string, unknown> | undefined;
			apiClient.get = async <T>(): Promise<T> => ([{
				cache_id: 'cache-1001',
				VehicleId: '1001',
				VehicleNumber: 'Province-5-25-32-JA-1001',
				VehicleType: 'Old Bus',
				Owners: [{ Name: 'Old Owner' }],
			}] as T);
			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [{
						cache_id: 'cache-1001',
						VehicleId: '1001',
						VehicleNumber: 'Province-5-25-32-JA-1001',
						VehicleType: 'Old Bus',
						Owners: [{ Name: 'Old Owner' }],
					}],
					tqms_results: [{
						VehicleId: '1001',
						VehicleNumber: 'Province-5-25-32-JA-1001',
						VehicleType: 'Bus',
						Owners: [{ Name: 'Current TQMS Owner', Phone: '9841000001' }],
					}],
				},
			} as T);
			apiClient.put = async <T>(path: string, body?: unknown): Promise<T> => {
				updatedPath = path;
				updatedBody = body as Record<string, unknown>;
				return undefined as T;
			};

			const result = await reconcileVehicleLookup('Province-5-25-32-JA-1001', { receipts: [] });
			assert.equal(result.type, 'MATCHED');
			if (result.type === 'MATCHED') {
				assert.equal(result.cacheUpdated, true);
				assert.equal(result.billingVehicle.id, 'cache-1001');
				assert.equal(result.billingVehicle.vehicleResourceId, 'cache-1001');
				assert.equal(result.billingVehicle.vehicleType, 'Bus');
				assert.equal(result.billingVehicle.ownerName, 'Current TQMS Owner');
			}
			assert.equal(updatedPath, 'update/VehicleResource/cache-1001');
			assert.equal(
				(updatedBody?.inner_content as Record<string, unknown>).VehicleType,
				'Bus',
			);
			assert.equal(
				getReconciledVehicleSnapshot('cache-1001', '1001')?.innerContent.VehicleType,
				'Bus',
			);
		});

		test('loads fallback receipts for renamed vehicles resolved via findVehicleResource and triggers RECONCILIATION_REQUIRED instead of silent sync', async () => {
			let putCalls = 0;
			let fallbackRequestedFor = '';
			apiClient.get = async <T>(path: string): Promise<T> => {
				if (path.includes('search/VehicleResource/VehicleId/101/')) {
					return [{
						id: 'cache-101',
						resource_name: 'VehicleResource',
						inner_content: {
							VehicleId: '101',
							VehicleNumber: 'Ga Pra-12-12-GHA-1221',
							VehicleType: 'Bus',
							Owners: [{ Name: 'Old Owner', Phone: '9841234567' }],
						},
					}] as T;
				}
				return [] as T;
			};
			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [],
					tqms_results: [{
						VehicleId: '101',
						VehicleNumber: 'Ga Pra-12-12-GHA-1223',
						VehicleType: 'Bus',
						Owners: [{ Name: 'New Owner', Phone: '9855555555' }],
					}],
				},
			} as T);
			apiClient.put = async <T>(): Promise<T> => {
				putCalls += 1;
				return undefined as T;
			};

			const result = await reconcileVehicleLookup('Ga Pra-12-12-GHA-1223', {
				receipts: [],
				loadFallbackReceipts: async (_tqms, billing) => {
					fallbackRequestedFor = billing.vehicleNumber;
					const fallbackReceipt = createMockReceipt('old-id', 'Ga Pra-12-12-GHA-1221');
					fallbackReceipt.bill.content.vehicle.id = '101';
					return [fallbackReceipt];
				},
			});

			assert.equal(fallbackRequestedFor, 'Ga Pra-12-12-GHA-1221');
			assert.equal(putCalls, 0);
			assert.equal(result.type, 'RECONCILIATION_REQUIRED');
			if (result.type === 'RECONCILIATION_REQUIRED') {
				assert.equal(result.receipts?.length, 1);
				assert.equal(result.billingVehicle.vehicleNumber, 'Ga Pra-12-12-GHA-1221');
				assert.equal(result.tqmsVehicle.vehicleNumber, 'Ga Pra-12-12-GHA-1223');
			}
		});

		test('detects OwnerId mismatch, Email change, lowercase owners fallback, and Registration.Status change while excluding SanghBranch', () => {
			const ownerIdDiffs = compareVehiclesForReconciliation(
				createMockBillingVehicle({
					resourceContent: {
						owners: [{ Name: 'Same Name', Phone: '9841000000', Address: 'Ktm', OwnerId: 10, Email: 'old@example.com', SanghBranch: 'Branch A' }],
					},
				}),
				createMockBillingVehicle({
					resourceContent: {
						Owners: [{ Name: 'Same Name', Phone: '9841000000', Address: 'Ktm', OwnerId: 25, Email: 'old@example.com', SanghBranch: 'Branch B' }],
					},
				}),
			);
			assert.equal(ownerIdDiffs.find((diff) => diff.key === 'owners')?.isChanged, true);
			assert.equal(ownerIdDiffs.find((diff) => diff.key === 'branch'), undefined);

			const emailDiffs = compareVehiclesForReconciliation(
				createMockBillingVehicle({
					resourceContent: {
						Owners: [{ Name: 'Same Name', Phone: '9841000000', Address: 'Ktm', Email: 'old@example.com' }],
					},
				}),
				createMockBillingVehicle({
					resourceContent: {
						Owners: [{ Name: 'Same Name', Phone: '9841000000', Address: 'Ktm', Email: 'new@example.com' }],
					},
				}),
			);
			assert.equal(emailDiffs.find((diff) => diff.key === 'owners')?.isChanged, true);

			const regDiffs = compareVehiclesForReconciliation(
				createMockBillingVehicle({
					resourceContent: {
						Owners: [{ Name: 'Same Name', Phone: '9841000000' }],
						Registration: { Status: 'ACTIVE' },
					},
				}),
				createMockBillingVehicle({
					resourceContent: {
						Owners: [{ Name: 'Same Name', Phone: '9841000000' }],
						Registration: { Status: 'INACTIVE' },
					},
				}),
			);
			const regDiff = regDiffs.find((diff) => diff.key === 'registrationStatus');
			assert.ok(regDiff);
			assert.equal(regDiff?.isChanged, true);
			assert.equal(regDiff?.billingValue, 'ACTIVE');
			assert.equal(regDiff?.tqmsValue, 'INACTIVE');
		});

		test('evicts stale sessionStorage snapshot when backend VehicleResource moved on, while suppressing immediate post-confirm lag', () => {
			const previousInnerContent = {
				VehicleId: '101',
				VehicleNumber: 'BA 01 KHA 1234',
				VehicleType: 'Old Bus',
				Owners: [{ Name: 'Old Owner', Phone: '9800000000' }],
			};
			const reconciledInnerContent = {
				VehicleId: '101',
				VehicleNumber: 'BA 01 KHA 1234',
				VehicleType: 'New Bus',
				Owners: [{ Name: 'New Owner', Phone: '9800000000' }],
			};
			recordReconciledVehicleSnapshot({
				cacheId: 'cache-lag',
				tqmsVehicleId: '101',
				innerContent: reconciledInnerContent,
				externalContent: {},
				previousInnerContent,
			});

			// Backend cache still lags at previousInnerContent -> snapshot applies
			const lagMatch = getReconciledVehicleSnapshot('cache-lag', '101', previousInnerContent);
			assert.ok(lagMatch);
			assert.equal(lagMatch?.innerContent.VehicleType, 'New Bus');

			// Backend VehicleResource changed to a newer state -> stale snapshot is ignored and evicted
			const newerBackendInnerContent = {
				VehicleId: '101',
				VehicleNumber: 'BA 01 KHA 1234',
				VehicleType: 'New Bus',
				Owners: [{ Name: 'Third Owner', Phone: '9855555555' }],
			};
			const staleCheck = getReconciledVehicleSnapshot('cache-lag', '101', newerBackendInnerContent);
			assert.equal(staleCheck, null);
			assert.equal(getReconciledVehicleSnapshot('cache-lag', '101', previousInnerContent), null);
		});

		test('prepareFirstBillCacheSyncPayload updates cache fields from TQMS while preserving metadata and externalContent', () => {
			const resource = createMockResource(
				'cache-1001',
				{
					VehicleNumber: 'Province-5-25-32-JA-1001',
					VehicleType: 'Old Bus',
					metadata: { smsPhone: '9811111111', tags: ['sangh'] },
				},
				{ customFlag: true },
			);
			const tqms = createMockBillingVehicle({
				tqmsVehicleId: '101',
				vehicleNumber: 'Province-5-25-32-JA-1001',
				vehicleType: 'Bus',
				tqmsVehicleTypeId: 'type-bus-new',
				resourceContent: {
					VehicleId: '101',
					VehicleNumber: 'Province-5-25-32-JA-1001',
					VehicleType: 'Bus',
					Owners: [{ Name: 'Updated TQMS Owner', Phone: '9849999999' }],
				},
			});

			const payload = prepareFirstBillCacheSyncPayload(resource, tqms);
			assert.equal(payload.innerContent.VehicleNumber, 'Province-5-25-32-JA-1001');
			assert.equal(payload.innerContent.VehicleType, 'Bus');
			assert.equal(payload.innerContent.VehicleTypeId, 'type-bus-new');
			assert.deepEqual(payload.innerContent.Owners, tqms.resourceContent.Owners);
			assert.deepEqual(payload.innerContent.metadata, { smsPhone: '9811111111', tags: ['sangh'] });
			assert.deepEqual(payload.externalContent, { customFlag: true });
		});

		test('returns MATCHED without reconciliation when only sthaniya (SanghBranch) changed in TQMS', async () => {
			apiClient.get = async <T>(): Promise<T> => {
				throw new Error('Reconciliation should not read VehicleResource.');
			};
			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [{
						cache_id: 'cache-2221',
						VehicleId: '2221',
						VehicleNumber: 'Ga Pra-35-96-GA-2221',
						VehicleType: 'Bus',
						Owners: [{ Name: 'Ram Bahadur', Phone: '9841234567', SanghBranch: 'Lumbini Truck Yatayat Byawasayi Sangh' }],
					}],
					tqms_results: [{
						VehicleId: '2221',
						VehicleNumber: 'Ga Pra-35-96-GA-2221',
						VehicleType: 'Bus',
						Owners: [{ Name: 'Ram Bahadur', Phone: '9841234567', SanghBranch: 'Loadboard sthaniya' }],
					}],
				},
			} as T);

			const result = await reconcileVehicleLookup('Ga Pra-35-96-GA-2221', {
				receipts: [createMockReceipt('2221', 'Ga Pra-35-96-GA-2221', { operatorName: '' })],
			});

			assert.equal(result.type, 'MATCHED');
			if (result.type === 'MATCHED') {
				assert.equal(result.billingVehicle.id, 'cache-2221');
				assert.equal(result.billingVehicle.branch, 'Loadboard sthaniya');
			}
		});
	});

	describe('prepareTqmsUpdatePayload (Option 2)', () => {
		test('updates vehicle data and records reconciliation audit log', () => {
			const resource = createMockResource();
			const tqms = createMockBillingVehicle({
				ownerName: 'Updated TQMS Owner',
				phone: '9801122334',
				resourceContent: {
					VehicleId: '101',
					VehicleNumber: 'BA 01 KHA 1234',
					Owners: [{ Name: 'Updated TQMS Owner', Phone: '9801122334' }],
				},
			});

			const diffs = compareVehiclesForReconciliation(
				vehicleResourceToBillingVehicle(resource),
				tqms,
			);
			const payload = prepareTqmsUpdatePayload(
				resource,
				tqms,
				diffs,
				'admin_user',
				'TQMS renewal update',
			);

			assert.equal(payload.innerContent.VehicleNumber, 'BA 01 KHA 1234');
			assert.deepEqual(payload.innerContent.Owners, resource.innerContent.Owners);
			const audits = payload.externalContent.reconciliationAudit as Array<Record<string, unknown>>;
			assert.equal(audits.length, 1);
			assert.equal(audits[0].action, 'UPDATE_TQMS');
			assert.equal(audits[0].performedBy, 'admin_user');
			assert.equal(audits[0].reason, 'TQMS renewal update');
		});

		test('updates sthaniya (SanghBranch) on UPDATE_TQMS without removing ownershipHistory or audit history', () => {
			const existingHistory = [
				{
					previousOwners: [{ Name: 'Earlier Owner', Phone: '9800000001' }],
					transferredAt: '2025-01-01T00:00:00.000Z',
					performedBy: 'old_admin',
					reason: 'Initial transfer',
					transferType: 'TQMS_OWNERSHIP_TRANSFER',
				},
			];
			const existingAudits = [
				{
					action: 'UPDATE_TQMS',
					timestamp: '2025-02-01T00:00:00.000Z',
					performedBy: 'old_admin',
					reason: 'Prior update',
					changedFields: [],
				},
			];
			const resource = createMockResource('res-1', {}, {
				ownershipHistory: existingHistory,
				reconciliationAudit: existingAudits,
			});
			const tqms = createMockBillingVehicle({
				branch: 'Narayangarh Branch',
				resourceContent: {
					VehicleId: '101',
					VehicleNumber: 'BA 01 KHA 1234',
					VehicleType: 'Bus',
					Owners: [
						{ Name: 'Hari Thapa', Type: 'Operator', Phone: '9800000000', Address: 'Lalitpur', SanghBranch: 'Narayangarh Branch' },
						{ Name: 'Ram Bahadur', Type: 'Main Owner', Phone: '9841234567', Address: 'Kathmandu', SanghBranch: 'Narayangarh Branch' },
					],
				},
			});

			const diffs = compareVehiclesForReconciliation(
				vehicleResourceToBillingVehicle(resource),
				tqms,
			);
			const payload = prepareTqmsUpdatePayload(
				resource,
				tqms,
				diffs,
				'admin_user',
				'Sthaniya updated in TQMS',
			);

			const updatedOwners = payload.innerContent.Owners as Array<Record<string, unknown>>;
			assert.equal(updatedOwners.length, 2);
			assert.equal(updatedOwners[0].Name, 'Hari Thapa');
			assert.equal(updatedOwners[0].SanghBranch, 'Narayangarh Branch');
			assert.equal(updatedOwners[1].Name, 'Ram Bahadur');
			assert.equal(updatedOwners[1].SanghBranch, 'Narayangarh Branch');
			assert.deepEqual(payload.externalContent.ownershipHistory, existingHistory);
			assert.equal((payload.externalContent.reconciliationAudit as Array<unknown>).length, 2);
		});
	});

	describe('prepareOwnerChangePayload', () => {
		test('records a name correction without creating an ownership transfer history', () => {
			const resource = createMockResource();
			const previousOwners = structuredClone(resource.innerContent.Owners);
			const tqms = createMockBillingVehicle({
				ownerName: 'Corrected Owner Name',
				resourceContent: {
					VehicleId: '101',
					VehicleNumber: 'BA 01 KHA 1234',
					Owners: [{ Name: 'Corrected Owner Name', OwnerId: 8700 }],
				},
			});
			const diffs = compareVehiclesForReconciliation(vehicleResourceToBillingVehicle(resource), tqms);
			const payload = prepareOwnerChangePayload(
				resource,
				tqms,
				diffs,
				'NAME_CORRECTION',
				'admin',
				'TQMS अनुसार धनीको नाम सच्याइयो',
			);

			assert.deepEqual(payload.innerContent.Owners, tqms.resourceContent.Owners);
			assert.deepEqual(resource.innerContent.Owners, previousOwners);
			assert.equal(payload.externalContent.ownershipHistory, undefined);
			assert.equal(
				(payload.externalContent.reconciliationAudit as Array<Record<string, unknown>>)[0].reason,
				'TQMS अनुसार धनीको नाम सच्याइयो',
			);
		});

		test('archives the previous one-or-two owner array on confirmed ownership transfer', () => {
			const resource = createMockResource();
			const previousOwners = structuredClone(resource.innerContent.Owners);
			const tqms = createMockBillingVehicle({
				ownerName: 'New Owner',
				operatorName: 'New Operator',
				resourceContent: {
					VehicleId: '101',
					VehicleNumber: 'BA 01 KHA 1234',
					Owners: [
						{ Name: 'New Operator', OwnerId: 8701 },
						{ Name: 'New Owner', OwnerId: 8702 },
					],
				},
			});
			const diffs = compareVehiclesForReconciliation(vehicleResourceToBillingVehicle(resource), tqms);
			const payload = prepareOwnerChangePayload(
				resource,
				tqms,
				diffs,
				'OWNERSHIP_TRANSFER',
				'admin',
				'TQMS अनुसार धनी परिवर्तन पुष्टि',
			);
			const ownershipHistory = payload.externalContent.ownershipHistory as Array<Record<string, unknown>>;

			assert.deepEqual(payload.innerContent.Owners, tqms.resourceContent.Owners);
			assert.deepEqual(ownershipHistory[0].previousOwners, previousOwners);
			assert.equal(ownershipHistory[0].transferType, 'TQMS_OWNERSHIP_TRANSFER');
			assert.deepEqual(resource.innerContent.Owners, previousOwners);
		});
	});

	describe('prepareNewMemberPayload (Option 3)', () => {
		test('archives previous ownership history and records audit entry', () => {
			const resource = createMockResource();
			const tqms = createMockBillingVehicle({
				ownerName: 'Brand New Transferee',
				phone: '9841998877',
				resourceContent: {
					VehicleId: '101',
					VehicleNumber: 'BA 01 KHA 1234',
					Owners: [{ Name: 'Brand New Transferee', Phone: '9841998877', Type: 'Main Owner' }],
				},
			});

			const diffs = compareVehiclesForReconciliation(
				vehicleResourceToBillingVehicle(resource),
				tqms,
			);
			const payload = prepareNewMemberPayload(
				resource,
				tqms,
				diffs,
				'desk_officer',
				'Ownership transfer deed registered',
			);

			const history = payload.externalContent.ownershipHistory as Array<Record<string, unknown>>;
			assert.equal(history.length, 1);
			assert.equal(history[0].transferType, 'NEW_MEMBER_RECONCILIATION');
			assert.equal(history[0].performedBy, 'desk_officer');
			assert.equal(history[0].reason, 'Ownership transfer deed registered');
			assert.ok(Array.isArray(history[0].previousOwners));
		});
	});

	describe('findVehicleResource API helper', () => {
		const originalGet = apiClient.get;
		const originalPut = apiClient.put;

		afterEach(() => {
			apiClient.get = originalGet;
			apiClient.put = originalPut;
		});

		test('updateVehicleResource sends numeric resource id as an integer for backend i32 deserialization', async () => {
			let capturedPath = '';
			let capturedBody: Record<string, unknown> | undefined;
			apiClient.put = async <T>(path: string, body?: unknown): Promise<T> => {
				capturedPath = path;
				capturedBody = body as Record<string, unknown>;
				return undefined as T;
			};

			const resource = createMockResource('6490');
			await updateVehicleResource(resource, resource.innerContent, resource.externalContent);

			assert.equal(capturedPath, 'update/VehicleResource/6490');
			assert.equal(capturedBody?.id, 6490);
			assert.equal(typeof capturedBody?.id, 'number');
		});

		test('reconcileVehicleLookup sets numeric billingResource.resource.id as an integer from cache_id', async () => {
			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [{
						cache_id: '6490',
						VehicleId: '101',
						VehicleNumber: 'Ga Pra-12-12-GHA-1221',
						VehicleType: 'Bus',
						Owners: [{ Name: 'Owner' }],
					}],
					tqms_results: [{
						VehicleId: '101',
						VehicleNumber: 'Ga Pra-12-12-GHA-1223',
						VehicleType: 'Bus',
						Owners: [{ Name: 'Owner' }],
					}],
				},
			} as T);

			const result = await reconcileVehicleLookup('Ga Pra-12-12-GHA-1223', {
				receipts: [createMockReceipt('101', 'Ga Pra-12-12-GHA-1221')],
			});
			assert.equal(result.type, 'RECONCILIATION_REQUIRED');
			if (result.type === 'RECONCILIATION_REQUIRED') {
				assert.equal(result.billingResource.id, '6490');
				assert.equal(result.billingResource.resource.id, 6490);
				assert.equal(typeof result.billingResource.resource.id, 'number');
			}
		});

		test('returns null when vehicle does not exist (404)', async () => {
			apiClient.get = async () => {
				throw new Error('Request failed (404): No resources found for search query');
			};

			const result = await findVehicleResource('999', 'UNKNOWN-VEHICLE');
			assert.equal(result, null);
		});

		test('returns VehicleResourceDocument when vehicle exists', async () => {
			apiClient.get = async <T>(): Promise<T> => {
				return JSON.parse(
					JSON.stringify([
						{
							id: 'resource-101',
							resource_name: 'VehicleResource',
							inner_content: {
								VehicleId: '101',
								VehicleNumber: 'BA 01 KHA 1234',
							},
						},
					]),
				);
			};

			const result = await findVehicleResource('101', 'BA 01 KHA 1234');
			assert.ok(result);
			assert.equal(result?.id, 'resource-101');
			assert.equal(result?.innerContent.VehicleId, '101');
		});
	});

	describe('executeReconciliationDecision & recordVehicleHistory integration', () => {
		const originalPost = apiClient.post;
		const originalPut = apiClient.put;

		afterEach(() => {
			apiClient.post = originalPost;
			apiClient.put = originalPut;
			clearReconciledVehicleSnapshots();
		});

		test('buildReconciliationVehicleHistoryPayload emits strictly documented backend contract fields', () => {
			const resource = createMockResource('6490', {
				vehicleUid: 'VUID-101',
				VehicleNumber: 'BA 01 KHA 1234',
				VehicleId: '101',
			});
			const billing = vehicleResourceToBillingVehicle(resource);
			const tqms = createMockBillingVehicle({
				tqmsVehicleId: '101',
				vehicleNumber: 'BA 01 KHA 9999',
				vehicleType: 'Bus',
				ownerName: billing.ownerName,
				operatorName: billing.operatorName,
				phone: billing.phone,
				ownerAddress: billing.ownerAddress,
				resourceContent: {
					...resource.innerContent,
					VehicleNumber: 'BA 01 KHA 9999',
				},
			});
			const diffs = compareVehiclesForReconciliation(billing, tqms);
			const updated = prepareTqmsUpdatePayload(resource, tqms, diffs, 'admin@test.com', 'Number updated in TQMS', null);
			const payload = buildReconciliationVehicleHistoryPayload({
				option: 'UPDATE_TQMS',
				ownerChangeType: null,
				reason: 'Number updated in TQMS',
				performedBy: 'admin@test.com',
				billingVehicle: billing,
				tqmsVehicle: tqms,
				billingResource: resource,
				diffs,
				resultingInnerContent: updated.innerContent,
				timestamp: '2026-12-03T08:00:00.000Z',
			});

			assert.deepEqual(Object.keys(payload).sort(), [
				'changeType',
				'changedBy',
				'changedFields',
				'newDbId',
				'newVehicleId',
				'newVehicleNumber',
				'previousDbId',
				'previousVehicleId',
				'previousVehicleNumber',
				'reason',
				'snapshot',
				'timestamp',
				'vehicleUid',
			]);
			assert.equal(payload.vehicleUid, 'VUID-101');
			assert.equal(payload.previousDbId, 6490);
			assert.equal(payload.newDbId, 6490);
			assert.equal(payload.previousVehicleId, '101');
			assert.equal(payload.newVehicleId, '101');
			assert.equal(payload.previousVehicleNumber, 'BA 01 KHA 1234');
			assert.equal(payload.newVehicleNumber, 'BA 01 KHA 9999');
			assert.equal(payload.changeType, 'VEHICLE_NUMBER_CHANGE');
			assert.equal(payload.changedBy, 'admin@test.com');
			assert.equal(payload.timestamp, '2026-12-03T08:00:00.000Z');
			assert.equal(payload.reason, '[UPDATE_TQMS] Number updated in TQMS');
			assert.deepEqual(payload.changedFields, [
				{ field: 'vehicleNumber', before: 'BA 01 KHA 1234', after: 'BA 01 KHA 9999' },
			]);
			assert.equal((payload.snapshot as Record<string, unknown>).VehicleNumber, 'BA 01 KHA 9999');
		});

		test('records history for UPDATE_TQMS, KEEP_BILLING + OWNERSHIP_TRANSFER, pure KEEP_BILLING, and CREATE_NEW_MEMBER', async () => {
			const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
			apiClient.put = async <T>(path: string, body?: unknown): Promise<T> => {
				calls.push({ method: 'PUT', path, body: body as Record<string, unknown> });
				return undefined as T;
			};
			apiClient.post = async <T>(path: string, body?: unknown): Promise<T> => {
				calls.push({ method: 'POST', path, body: body as Record<string, unknown> });
				return { ok: true } as T;
			};

			const resource = createMockResource('6490');
			const billing = vehicleResourceToBillingVehicle(resource);
			const tqmsOwnerChanged = createMockBillingVehicle({
				tqmsVehicleId: '101',
				ownerName: 'New Owner',
				operatorName: 'New Operator',
				phone: '9855555555',
				ownerAddress: 'Pokhara',
				resourceContent: {
					VehicleId: '101',
					VehicleNumber: 'BA 01 KHA 1234',
					VehicleType: 'Bus',
					Owners: [
						{ Name: 'New Operator', Phone: '9855555555', Address: 'Pokhara' },
						{ Name: 'New Owner', Phone: '9841000001', Address: 'Pokhara' },
					],
				},
			});
			const diffs = compareVehiclesForReconciliation(billing, tqmsOwnerChanged);

			// 1. KEEP_BILLING + OWNERSHIP_TRANSFER -> PUT + POST history
			calls.length = 0;
			await executeReconciliationDecision({
				option: null,
				ownerChangeType: 'OWNERSHIP_TRANSFER',
				reason: 'Owner transferred',
				performedBy: 'cashier1',
				billingVehicle: billing,
				tqmsVehicle: tqmsOwnerChanged,
				billingResource: resource,
				diffs,
			}, new Map());
			assert.equal(calls.length, 2);
			assert.equal(calls[0]?.path, 'update/VehicleResource/6490');
			assert.equal(calls[1]?.path, 'vehicles/history/record');
			assert.equal(calls[1]?.body.changeType, 'UPDATE');
			assert.match(String(calls[1]?.body.reason ?? ''), /^\[OWNERSHIP_TRANSFER\]/);
			assert.equal(calls[1]?.body.newVehicleNumber, 'BA 01 KHA 1234');

			// 2. Pure KEEP_BILLING (no PUT, still records history)
			calls.length = 0;
			const numberDiffs = compareVehiclesForReconciliation(billing, createMockBillingVehicle({
				vehicleNumber: 'BA 01 KHA 8888',
				resourceContent: { ...resource.innerContent, VehicleNumber: 'BA 01 KHA 8888' },
			}));
			const kept = await executeReconciliationDecision({
				option: 'KEEP_BILLING',
				ownerChangeType: null,
				reason: '',
				performedBy: 'admin1',
				billingVehicle: billing,
				tqmsVehicle: createMockBillingVehicle({ vehicleNumber: 'BA 01 KHA 8888' }),
				billingResource: resource,
				diffs: numberDiffs,
			}, new Map());
			assert.equal(kept.vehicleNumber, 'BA 01 KHA 1234');
			assert.equal(calls.length, 1);
			assert.equal(calls[0]?.method, 'POST');
			assert.equal(calls[0]?.path, 'vehicles/history/record');
			assert.equal(calls[0]?.body.changeType, 'UPDATE');
			assert.match(String(calls[0]?.body.reason ?? ''), /^\[KEEP_BILLING\]/);
			assert.deepEqual(calls[0]?.body.changedFields, []);

			// 3. CREATE_NEW_MEMBER -> PUT + POST history
			calls.length = 0;
			await executeReconciliationDecision({
				option: 'CREATE_NEW_MEMBER',
				ownerChangeType: null,
				reason: 'New transferee member',
				performedBy: 'admin1',
				billingVehicle: billing,
				tqmsVehicle: tqmsOwnerChanged,
				billingResource: resource,
				diffs,
			}, new Map());
			assert.equal(calls.length, 2);
			assert.equal(calls[0]?.method, 'PUT');
			assert.equal(calls[1]?.path, 'vehicles/history/record');
			assert.equal(calls[1]?.body.changeType, 'IDENTITY_CHANGE');
			assert.match(String(calls[1]?.body.reason ?? ''), /^\[CREATE_NEW_MEMBER\]/);
		});

		test('retries safely without duplicating PUT or history POST when partial failures occur', async () => {
			let putCalls = 0;
			let historyCalls = 0;
			let failPut = true;
			let failHistory = true;
			const recordedTimestamps: string[] = [];

			apiClient.put = async <T>(): Promise<T> => {
				putCalls += 1;
				if (failPut) throw new Error('PUT 503');
				return undefined as T;
			};
			apiClient.post = async <T>(_path: string, body?: unknown): Promise<T> => {
				historyCalls += 1;
				const record = body as Record<string, unknown>;
				recordedTimestamps.push(String(record.timestamp ?? ''));
				if (failHistory) throw new Error('History 500');
				return { ok: true } as T;
			};

			const resource = createMockResource('6490');
			const billing = vehicleResourceToBillingVehicle(resource);
			const tqms = createMockBillingVehicle({
				vehicleNumber: 'BA 01 KHA 7777',
				ownerName: billing.ownerName,
				operatorName: billing.operatorName,
				phone: billing.phone,
				ownerAddress: billing.ownerAddress,
				resourceContent: {
					...resource.innerContent,
					VehicleNumber: 'BA 01 KHA 7777',
				},
			});
			const attemptInput = {
				option: 'UPDATE_TQMS' as const,
				ownerChangeType: null,
				reason: 'Number plate renewed',
				performedBy: 'admin1',
				billingVehicle: billing,
				tqmsVehicle: tqms,
				billingResource: resource,
				diffs: compareVehiclesForReconciliation(billing, tqms),
			};
			const checkpoints = new Map<string, ReconciliationAttemptCheckpoint>();

			// 1. PUT fails -> history POST must not run, snapshot must not be written
			await assert.rejects(() => executeReconciliationDecision(attemptInput, checkpoints), /PUT 503/);
			assert.equal(putCalls, 1);
			assert.equal(historyCalls, 0);
			assert.equal(getReconciledVehicleSnapshot('6490', '101'), null);

			// 2. Retry when PUT succeeds but history POST fails -> PUT runs, history throws, snapshot still NOT written
			failPut = false;
			await assert.rejects(
				() => executeReconciliationDecision(attemptInput, checkpoints),
				/सवारी इतिहास रेकर्ड गर्न सकिएन.*History 500/,
			);
			assert.equal(putCalls, 2);
			assert.equal(historyCalls, 1);
			assert.equal(getReconciledVehicleSnapshot('6490', '101'), null);

			// 3. Retry when history POST succeeds -> skips PUT (still 2), reuses same timestamp, records snapshot
			failHistory = false;
			const updated = await executeReconciliationDecision(attemptInput, checkpoints);
			assert.equal(putCalls, 2);
			assert.equal(historyCalls, 2);
			assert.equal(recordedTimestamps[0], recordedTimestamps[1]);
			assert.equal(updated.vehicleNumber, 'BA 01 KHA 7777');
			assert.ok(getReconciledVehicleSnapshot('6490', '101'));

			// 4. Duplicate invocation after both succeeded -> zero extra PUT or history POST calls
			await executeReconciliationDecision(attemptInput, checkpoints);
			assert.equal(putCalls, 2);
			assert.equal(historyCalls, 2);
		});
	});

	describe('Stale cache verification, tqms_sync owner rollback healing, and clean PUT payloads', () => {
		const originalGet = apiClient.get;
		const originalPost = apiClient.post;
		const originalPut = apiClient.put;

		afterEach(() => {
			apiClient.get = originalGet;
			apiClient.post = originalPost;
			apiClient.put = originalPut;
			clearReconciledVehicleSnapshots();
		});

		test('cleanVehicleInnerContent strips tqms/search computed keys alongside existing cache keys', () => {
			const cleaned = cleanVehicleInnerContent({
				VehicleId: '36088',
				VehicleNumber: 'KO-2-KHA-1126',
				cache_id: 8625,
				source: 'cache',
				is_in_billing: true,
				is_in_tqms: true,
				has_valid_bill: true,
				valid_bill_resource_id: '555',
				valid_bill_count: 2,
				vehicleCategoryId: '12',
				vehicleCategoryName: 'Truck',
				external_content: { createdTime: '2026-12-01T06:43:42Z' },
				externalContent: { createdTime: '2026-12-01T06:43:42Z' },
				Owners: [{ Name: 'arjun kumai', OwnerId: 23837 }],
			});

			assert.equal(cleaned.VehicleId, '36088');
			assert.equal(cleaned.VehicleNumber, 'KO-2-KHA-1126');
			assert.deepEqual(cleaned.Owners, [{ Name: 'arjun kumai', OwnerId: 23837 }]);
			for (const strippedKey of [
				'cache_id',
				'source',
				'is_in_billing',
				'is_in_tqms',
				'has_valid_bill',
				'valid_bill_resource_id',
				'valid_bill_count',
				'vehicleCategoryId',
				'vehicleCategoryName',
				'external_content',
				'externalContent',
			]) {
				assert.equal(Object.prototype.hasOwnProperty.call(cleaned, strippedKey), false);
			}
		});

		test('reconcileVehicleLookup returns MATCHED without prompt when tqms/search cache_results is stale but live VehicleResource already matches TQMS', async () => {
			const staleOwners = [
				{ Name: 'arjun kumai', OwnerId: 23837, Phone: '9800000001' },
				{ Name: 'Aman Bahadur Gurung', OwnerId: 197, Phone: '9800000002' },
				{ Name: 'Aaaaa Aaaa', OwnerId: 4403, Phone: '9800000003' },
			];
			const confirmedOwners = [
				{ Name: 'arjun kumai', OwnerId: 23837, Phone: '9800000001' },
				{ Name: 'Aaaaa Aaaa', OwnerId: 4403, Phone: '9800000003' },
			];

			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [{
						cache_id: 8625,
						VehicleId: 36088,
						VehicleNumber: 'KO-2-KHA-1126',
						VehicleType: 'Truck',
						Owners: staleOwners,
					}],
					tqms_results: [{
						VehicleId: '36088',
						VehicleNumber: 'KO-2-KHA-1126',
						VehicleType: 'Truck',
						Owners: confirmedOwners,
					}],
				},
			} as T);

			apiClient.get = async <T>(path: string): Promise<T> => {
				assert.equal(path, 'read/VehicleResource/8625');
				return {
					id: 8625,
					resource_name: 'VehicleResource',
					inner_content: {
						VehicleId: '36088',
						VehicleNumber: 'KO-2-KHA-1126',
						VehicleType: 'Truck',
						Owners: confirmedOwners,
					},
					external_content: { createdTime: '2026-12-01T06:43:42Z' },
				} as T;
			};

			const result = await reconcileVehicleLookup('KO-2-KHA-1126', {
				receipts: [createMockReceipt('36088', 'KO-2-KHA-1126')],
			});

			assert.equal(result.type, 'MATCHED');
			if (result.type === 'MATCHED') {
				assert.equal(result.billingVehicle.id, '8625');
				assert.equal(result.billingVehicle.ownerName, 'Aaaaa Aaaa');
			}
		});

		test('reconcileVehicleLookup returns RECONCILIATION_REQUIRED carrying live externalContent when DB still differs from TQMS', async () => {
			const oldOwners = [{ Name: 'Old Owner', OwnerId: 101, Phone: '9800000001' }];
			const newOwners = [{ Name: 'New Owner', OwnerId: 102, Phone: '9800000002' }];
			const existingAudit = [{
				action: 'UPDATE_TQMS',
				timestamp: '2026-12-02T00:00:00Z',
				performedBy: 'admin',
				reason: 'Earlier update',
				changedFields: [],
			}];
			const existingOwnershipHistory = [{
				previousOwners: [{ Name: 'Initial Owner' }],
				transferredAt: '2026-12-01T10:00:00Z',
				performedBy: 'admin',
				reason: 'Transfer',
				transferType: 'TQMS_OWNERSHIP_TRANSFER',
			}];

			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [{
						cache_id: 8625,
						VehicleId: 36088,
						VehicleNumber: 'KO-2-KHA-1126',
						VehicleType: 'Truck',
						Owners: oldOwners,
					}],
					tqms_results: [{
						VehicleId: '36088',
						VehicleNumber: 'KO-2-KHA-1126',
						VehicleType: 'Truck',
						Owners: newOwners,
					}],
				},
			} as T);

			apiClient.get = async <T>(): Promise<T> => ({
				id: 8625,
				resource_name: 'VehicleResource',
				inner_content: {
					VehicleId: '36088',
					VehicleNumber: 'KO-2-KHA-1126',
					VehicleType: 'Truck',
					Owners: oldOwners,
				},
				external_content: {
					createdTime: '2026-12-01T06:43:42Z',
					reconciliationAudit: existingAudit,
					ownershipHistory: existingOwnershipHistory,
				},
			} as T);

			const result = await reconcileVehicleLookup('KO-2-KHA-1126', {
				receipts: [createMockReceipt('36088', 'KO-2-KHA-1126')],
			});

			assert.equal(result.type, 'RECONCILIATION_REQUIRED');
			if (result.type === 'RECONCILIATION_REQUIRED') {
				assert.equal(result.billingResource.externalContent.createdTime, '2026-12-01T06:43:42Z');
				assert.deepEqual(result.billingResource.externalContent.reconciliationAudit, existingAudit);
				assert.deepEqual(result.billingResource.externalContent.ownershipHistory, existingOwnershipHistory);
			}
		});

		test('detects and silently heals tqms_sync owner rollback after plate rename (KO-2-KHA-1125 -> KO-2-KHA-1126) without re-prompting', async () => {
			const oldThreeOwners = [
				{ Name: 'arjun kumai', OwnerId: 23837, Phone: '9800000001' },
				{ Name: 'Aman Bahadur Gurung', OwnerId: 197, Phone: '9800000002' },
				{ Name: 'Aaaaa Aaaa', OwnerId: 4403, Phone: '9800000003' },
			];
			const confirmedTwoOwners = [
				{ Name: 'arjun kumai', OwnerId: 23837, Phone: '9800000001' },
				{ Name: 'Aaaaa Aaaa', OwnerId: 4403, Phone: '9800000003' },
			];
			const priorAudit = [{
				action: 'UPDATE_TQMS',
				timestamp: '2026-12-09T12:19:42.000Z',
				performedBy: 'admin',
				reason: 'TQMS अनुसार धनी परिवर्तन पुष्टि',
				changedFields: [{ field: 'owners', label: 'धनी', oldValue: '3', newValue: '2' }],
			}];
			const priorOwnershipHistory = [{
				previousOwners: oldThreeOwners,
				transferredAt: '2026-12-09T12:19:42.000Z',
				performedBy: 'admin',
				reason: 'TQMS अनुसार धनी परिवर्तन पुष्टि',
				transferType: 'TQMS_OWNERSHIP_TRANSFER',
			}];

			// Simulate user just confirmed owner change on KO-2-KHA-1125
			recordReconciledVehicleSnapshot({
				cacheId: '8625',
				tqmsVehicleId: '36088',
				previousInnerContent: {
					VehicleId: '36088',
					VehicleNumber: 'KO-2-KHA-1125',
					VehicleType: 'Truck',
					Owners: oldThreeOwners,
				},
				innerContent: {
					VehicleId: '36088',
					VehicleNumber: 'KO-2-KHA-1125',
					VehicleType: 'Truck',
					Owners: confirmedTwoOwners,
				},
				externalContent: {
					createdTime: '2026-12-01T06:43:42Z',
					reconciliationAudit: priorAudit,
					ownershipHistory: priorOwnershipHistory,
				},
			});

			// Backend tqms_sync later renamed KO-2-KHA-1125 -> KO-2-KHA-1126 while rolling back Owners & wiping external_content
			let putPath = '';
			let putBody: Record<string, unknown> | undefined;
			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [{
						cache_id: 8625,
						VehicleId: 36088,
						VehicleNumber: 'KO-2-KHA-1126',
						VehicleType: 'Truck',
						has_valid_bill: true,
						Owners: oldThreeOwners,
					}],
					tqms_results: [{
						VehicleId: '36088',
						VehicleNumber: 'KO-2-KHA-1126',
						VehicleType: 'Truck',
						Owners: confirmedTwoOwners,
					}],
				},
			} as T);
			apiClient.get = async <T>(): Promise<T> => ({
				id: 8625,
				resource_name: 'VehicleResource',
				inner_content: {
					VehicleId: '36088',
					VehicleNumber: 'KO-2-KHA-1126',
					NormalizedVehicleNumber: 'KO2KHA1126',
					VehicleType: 'Truck',
					Owners: oldThreeOwners,
				},
				external_content: {
					createdTime: '2026-12-01T06:43:42Z',
				},
			} as T);
			apiClient.put = async <T>(path: string, body?: unknown): Promise<T> => {
				putPath = path;
				putBody = body as Record<string, unknown>;
				return undefined as T;
			};

			const result = await reconcileVehicleLookup('KO-2-KHA-1126', {
				receipts: [createMockReceipt('36088', 'KO-2-KHA-1126')],
			});

			assert.equal(putPath, 'update/VehicleResource/8625');
			const healedInner = putBody?.inner_content as Record<string, unknown>;
			const healedExternal = putBody?.external_content as Record<string, unknown>;
			assert.equal(healedInner.VehicleNumber, 'KO-2-KHA-1126');
			assert.deepEqual(healedInner.Owners, confirmedTwoOwners);
			assert.equal(healedExternal.createdTime, '2026-12-01T06:43:42Z');
			assert.deepEqual(healedExternal.reconciliationAudit, priorAudit);
			assert.deepEqual(healedExternal.ownershipHistory, priorOwnershipHistory);

			assert.equal(result.type, 'MATCHED');
			if (result.type === 'MATCHED') {
				assert.equal(result.cacheUpdated, true);
				assert.equal(result.billingVehicle.vehicleNumber, 'KO-2-KHA-1126');
				assert.equal(result.billingVehicle.ownerName, 'Aaaaa Aaaa');
			}
		});

		test('does not suppress reconciliation if TQMS later changes to a different third owner after confirmation', async () => {
			const oldOwners = [{ Name: 'Owner One', OwnerId: 1, Phone: '9800000001' }];
			const confirmedOwners = [{ Name: 'Owner Two', OwnerId: 2, Phone: '9800000002' }];
			const thirdOwners = [{ Name: 'Owner Three', OwnerId: 3, Phone: '9800000003' }];

			recordReconciledVehicleSnapshot({
				cacheId: '8625',
				tqmsVehicleId: '36088',
				previousInnerContent: {
					VehicleId: '36088',
					VehicleNumber: 'KO-2-KHA-1125',
					VehicleType: 'Truck',
					Owners: oldOwners,
				},
				innerContent: {
					VehicleId: '36088',
					VehicleNumber: 'KO-2-KHA-1125',
					VehicleType: 'Truck',
					Owners: confirmedOwners,
				},
				externalContent: {},
			});

			let putCalls = 0;
			apiClient.put = async <T>(): Promise<T> => {
				putCalls += 1;
				return undefined as T;
			};
			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [{
						cache_id: 8625,
						VehicleId: 36088,
						VehicleNumber: 'KO-2-KHA-1126',
						VehicleType: 'Truck',
						Owners: confirmedOwners,
					}],
					tqms_results: [{
						VehicleId: '36088',
						VehicleNumber: 'KO-2-KHA-1126',
						VehicleType: 'Truck',
						Owners: thirdOwners,
					}],
				},
			} as T);
			apiClient.get = async <T>(): Promise<T> => ({
				id: 8625,
				resource_name: 'VehicleResource',
				inner_content: {
					VehicleId: '36088',
					VehicleNumber: 'KO-2-KHA-1126',
					VehicleType: 'Truck',
					Owners: confirmedOwners,
				},
				external_content: { createdTime: '2026-12-01T06:43:42Z' },
			} as T);

			const result = await reconcileVehicleLookup('KO-2-KHA-1126', {
				receipts: [createMockReceipt('36088', 'KO-2-KHA-1126')],
			});

			assert.equal(putCalls, 0);
			assert.equal(result.type, 'RECONCILIATION_REQUIRED');
		});

		test('executeReconciliationDecision merges live external_content and strips computed tqms/search fields before PUT', async () => {
			let putBody: Record<string, unknown> | undefined;
			const oldOwners = [{ Name: 'Old Owner', OwnerId: 101, Phone: '9800000001' }];
			const newOwners = [{ Name: 'New Owner', OwnerId: 102, Phone: '9800000002' }];
			const existingAudit = [{
				action: 'UPDATE_TQMS',
				timestamp: '2026-11-01T00:00:00.000Z',
				performedBy: 'prev_admin',
				reason: 'Old audit',
				changedFields: [],
			}];
			const existingOwnershipHistory = [{
				previousOwners: [{ Name: 'Original Owner', OwnerId: 99 }],
				transferredAt: '2026-11-01T00:00:00.000Z',
				performedBy: 'prev_admin',
				reason: 'Old transfer',
				transferType: 'TQMS_OWNERSHIP_TRANSFER',
			}];

			apiClient.get = async <T>(path: string): Promise<T> => {
				assert.equal(path, 'read/VehicleResource/8625');
				return {
					id: 8625,
					resource_name: 'VehicleResource',
					inner_content: {
						VehicleId: '36088',
						VehicleNumber: 'KO-2-KHA-1126',
						VehicleType: 'Truck',
						Owners: oldOwners,
						metadata: { smsPhone: '9811111111', tags: ['swoyam'] },
					},
					external_content: {
						createdTime: '2026-12-01T06:43:42Z',
						reconciliationAudit: existingAudit,
						ownershipHistory: existingOwnershipHistory,
					},
				} as T;
			};
			apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
				putBody = body as Record<string, unknown>;
				return undefined as T;
			};
			apiClient.post = async <T>(): Promise<T> => ({ ok: true } as T);

			// Input resource built from tqms/search cache_results lacks external_content and carries computed keys
			const searchCacheResource: VehicleResourceDocument = {
				id: '8625',
				resource: { id: 8625, resource_name: 'VehicleResource' },
				innerContent: {
					VehicleId: '36088',
					VehicleNumber: 'KO-2-KHA-1126',
					VehicleType: 'Truck',
					Owners: oldOwners,
					has_valid_bill: true,
					valid_bill_resource_id: '42',
					valid_bill_count: 1,
					vehicleCategoryId: '9',
					vehicleCategoryName: 'Heavy',
				},
				externalContent: {},
			};
			const billing = vehicleResourceToBillingVehicle(searchCacheResource);
			const tqms = createMockBillingVehicle({
				id: '8625',
				tqmsVehicleId: '36088',
				vehicleNumber: 'KO-2-KHA-1126',
				vehicleType: 'Truck',
				ownerName: 'New Owner',
				operatorName: 'New Owner',
				phone: '9800000002',
				resourceContent: {
					VehicleId: '36088',
					VehicleNumber: 'KO-2-KHA-1126',
					VehicleType: 'Truck',
					Owners: newOwners,
				},
			});

			await executeReconciliationDecision({
				option: null,
				ownerChangeType: 'OWNERSHIP_TRANSFER',
				reason: 'TQMS अनुसार धनी परिवर्तन पुष्टि',
				performedBy: 'admin@narayanisangh.com',
				billingVehicle: billing,
				tqmsVehicle: tqms,
				billingResource: searchCacheResource,
				diffs: compareVehiclesForReconciliation(billing, tqms),
			}, new Map());

			const sentInner = putBody?.inner_content as Record<string, unknown>;
			const sentExternal = putBody?.external_content as Record<string, unknown>;
			assert.deepEqual(sentInner.Owners, newOwners);
			assert.deepEqual(sentInner.metadata, { smsPhone: '9811111111', tags: ['swoyam'] });
			for (const computedKey of [
				'has_valid_bill',
				'valid_bill_resource_id',
				'valid_bill_count',
				'vehicleCategoryId',
				'vehicleCategoryName',
			]) {
				assert.equal(Object.prototype.hasOwnProperty.call(sentInner, computedKey), false);
			}
			assert.equal(sentExternal.createdTime, '2026-12-01T06:43:42Z');
			assert.equal((sentExternal.reconciliationAudit as Array<unknown>).length, 2);
			assert.equal((sentExternal.ownershipHistory as Array<unknown>).length, 2);
			assert.ok(typeof sentExternal.reconciledTqmsFingerprint === 'string' && sentExternal.reconciledTqmsFingerprint.length > 0);
		});

		test('triggers RECONCILIATION_REQUIRED against latest bill history when cache_results already matches TQMS and no reconciliation audit exists', async () => {
			clearReconciledVehicleSnapshots();
			const tqmsRecord = {
				VehicleId: '36059',
				VehicleNumber: 'KA-09-PHA-9010',
				VehicleType: 'Truck',
				Owners: [{ Name: 'New TQMS Owner', OwnerId: 501, Phone: '9800000010' }],
			};
			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [{ cache_id: 13134, ...tqmsRecord }],
					tqms_results: [tqmsRecord],
				},
			} as T);
			apiClient.get = async <T>(path: string): Promise<T> => {
				assert.equal(path, 'read/VehicleResource/13134');
				return {
					id: 13134,
					resource_name: 'VehicleResource',
					inner_content: tqmsRecord,
					external_content: { createdTime: '2026-12-01T06:43:42Z' },
				} as T;
			};

			const latestBill = createMockReceipt('36059', 'KA-09-PHA-9009');
			latestBill.id = '168';
			latestBill.currentVehicleNumber = 'KA-09-PHA-9010';
			latestBill.customerName = 'NIKESH MAINALI Owner Name Edit Gariyeko';
			latestBill.bill.createdAt = '2026-12-03T06:43:42Z';
			latestBill.bill.content.vehicle.ownerName = 'NIKESH MAINALI Owner Name Edit Gariyeko';
			latestBill.bill.content.vehicle.operatorName = '';

			const result = await reconcileVehicleLookup('KA-09-PHA-9010', {
				receipts: [latestBill],
			});

			assert.equal(result.type, 'RECONCILIATION_REQUIRED');
			if (result.type === 'RECONCILIATION_REQUIRED') {
				assert.equal(result.billingVehicle.vehicleNumber, 'KA-09-PHA-9009');
				assert.equal(result.billingVehicle.ownerName, 'NIKESH MAINALI Owner Name Edit Gariyeko');
				assert.equal(result.tqmsVehicle.vehicleNumber, 'KA-09-PHA-9010');
				assert.equal(result.tqmsVehicle.ownerName, 'New TQMS Owner');
				assert.ok(result.diffs.some((diff) => diff.key === 'vehicleNumber' && diff.isChanged));
				assert.ok(result.diffs.some((diff) => diff.key === 'ownerName' && diff.isChanged));
			}
		});

		test('does not re-prompt against latest bill history when live VehicleResource already holds post-bill audit or matching reconciledTqmsFingerprint, but prompts again if TQMS changes later', async () => {
			clearReconciledVehicleSnapshots();
			const tqmsRecord = {
				VehicleId: '36059',
				VehicleNumber: 'KA-09-PHA-9010',
				VehicleType: 'Truck',
				Owners: [{ Name: 'New TQMS Owner', OwnerId: 501, Phone: '9800000010' }],
			};
			const matchingFingerprint = buildReconciliationFingerprint(tqmsRecord);
			let externalContent: Record<string, unknown> = {
				reconciliationAudit: [{
					action: 'UPDATE_TQMS',
					timestamp: '2026-12-09T12:49:33Z',
					performedBy: 'admin@narayanisangh.com',
					reason: 'Reconciled',
					changedFields: [],
				}],
			};

			apiClient.post = async <T>(): Promise<T> => ({
				Data: {
					cache_results: [{ cache_id: 13134, ...tqmsRecord }],
					tqms_results: [tqmsRecord],
				},
			} as T);
			apiClient.get = async <T>(): Promise<T> => ({
				id: 13134,
				resource_name: 'VehicleResource',
				inner_content: tqmsRecord,
				external_content: externalContent,
			} as T);

			const latestBill = createMockReceipt('36059', 'KA-09-PHA-9009');
			latestBill.currentVehicleNumber = 'KA-09-PHA-9010';
			latestBill.bill.createdAt = '2026-12-03T06:43:42Z';
			latestBill.bill.content.vehicle.ownerName = 'NIKESH MAINALI Owner Name Edit Gariyeko';
			latestBill.bill.content.vehicle.operatorName = '';

			// 1. Legacy post-bill reconciliationAudit -> MATCHED
			const matchedViaAudit = await reconcileVehicleLookup('KA-09-PHA-9010', {
				receipts: [latestBill],
			});
			assert.equal(matchedViaAudit.type, 'MATCHED');

			// 2. Saved matching reconciledTqmsFingerprint -> MATCHED
			externalContent = { reconciledTqmsFingerprint: matchingFingerprint };
			const matchedViaFingerprint = await reconcileVehicleLookup('KA-09-PHA-9010', {
				receipts: [latestBill],
			});
			assert.equal(matchedViaFingerprint.type, 'MATCHED');

			// 3. TQMS changed later -> fingerprint differs -> RECONCILIATION_REQUIRED
			externalContent = { reconciledTqmsFingerprint: '{"stale":"fingerprint"}' };
			const reTriggered = await reconcileVehicleLookup('KA-09-PHA-9010', {
				receipts: [latestBill],
			});
			assert.equal(reTriggered.type, 'RECONCILIATION_REQUIRED');
		});
	});
});
