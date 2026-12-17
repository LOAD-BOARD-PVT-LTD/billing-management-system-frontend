import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { normalizeBootstrapPayload } from '@/features/bootstrap/api/bootstrap.api';
import {
	findVehicleResource,
	updateVehicleManagementTags,
	updateVehicleSmsPhone,
} from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import {
	commitVehicleReconciliation,
	evaluateVehicleReconciliation,
	mapEvaluatedVehicleToBillingVehicle,
	mapEvaluateResponseToLookupResult,
	ReconciliationConflictError,
} from '@/features/reconciliation';
import { linkVehicleIdentityV2, markVehicleDistinctV2 } from '@/features/vehicle/identity';
import { apiClient } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';

function createVehicle(overrides: Partial<BillingVehicle> = {}): BillingVehicle {
	return {
		id: '13134',
		vehicleResourceId: '13134',
		cacheId: '13134',
		tqmsVehicleId: '36059',
		tqmsVehicleTypeId: '7',
		vehicleCategoryId: '7',
		vehicleCategoryName: 'Bus EV',
		vehicleNumber: 'KA-09-PHA-9010',
		vehicleType: '20 chakkey truck malbahak',
		ownerName: 'Basanti Devi Khatri',
		operatorName: 'NIKESH MAINALI Owner Name Edit Gariyeko',
		phone: '9870932167',
		smsPhone: '9870932167',
		ownerAddress: 'Gandaki Province',
		branch: 'Loadboard sthaniya',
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
		resourceContent: {
			VehicleId: 36059,
			VehicleNumber: 'KA-09-PHA-9010',
			VehicleTypeId: 7,
			Owners: [
				{
					OwnerId: 14448,
					Name: 'NIKESH MAINALI Owner Name Edit Gariyeko',
					Phone: '9870932167',
					Address: 'Gandaki Province (P4)',
					SanghBranch: 'Loadboard sthaniya',
					Type: 'Bank & Finance(Bluebook)',
				},
				{
					OwnerId: 15750,
					Name: 'Basanti Devi Khatri',
					Phone: '9808755661',
					Address: 'Lumbini Province (P5)',
					SanghBranch: 'Loadboard sthaniya',
					Type: 'Bank & Finance(Bluebook)',
				},
			],
		},
		...overrides,
	};
}

describe('V2 Vehicle Reconciliation & Phase 0 Optimizations', () => {
	const originalGet = apiClient.get;
	const originalPost = apiClient.post;
	const originalPut = apiClient.put;
	const originalPatch = apiClient.patch;

	afterEach(() => {
		apiClient.get = originalGet;
		apiClient.post = originalPost;
		apiClient.put = originalPut;
		apiClient.patch = originalPatch;
	});

	test('normalizeBootstrapPayload parses capabilities.vehicleReconciliationV2 cleanly with safe false default', () => {
		const enabledPayload = normalizeBootstrapPayload({
			permissions: { allow: { BillResource: ['CREATE'] }, deny: {} },
			capabilities: { vehicleReconciliationV2: true },
		});
		assert.equal(enabledPayload?.capabilities?.vehicleReconciliationV2, true);

		const legacyPayload = normalizeBootstrapPayload({
			permissions: { allow: { BillResource: ['CREATE'] }, deny: {} },
		});
		assert.equal(legacyPayload?.capabilities?.vehicleReconciliationV2, false);
	});

	test('mapEvaluatedVehicleToBillingVehicle preserves multi-owner संचालक/धनी separation and category/type IDs', () => {
		const fallback = createVehicle();
		const mapped = mapEvaluatedVehicleToBillingVehicle(
			{
				id: '13134',
				vehicleUid: 'VHIST-1796268108055173',
				vehicleResourceId: '13134',
				version: 3,
				tqmsVehicleId: '36059',
				vehicleNumber: 'KA-09-PHA-9010',
				vehicleType: '20 chakkey truck malbahak',
				tqmsVehicleTypeId: null,
				ownerName: 'NIKESH MAINALI Owner Name Edit Gariyeko, Basanti Devi Khatri',
				operatorName: null,
				phone: '9870932167, 9808755661',
				smsPhone: null,
				managementTags: ['swoyam'],
				resourceContent: fallback.resourceContent,
			},
			fallback,
		);

		assert.ok(mapped);
		assert.equal(mapped.operatorName, 'NIKESH MAINALI Owner Name Edit Gariyeko');
		assert.equal(mapped.ownerName, 'Basanti Devi Khatri');
		assert.equal(mapped.tqmsVehicleTypeId, '7');
		assert.equal(mapped.vehicleCategoryId, '7');
		assert.equal(mapped.vehicleCategoryName, 'Bus EV');
		assert.equal(mapped.vehicleUid, 'VHIST-1796268108055173');
		assert.equal(mapped.vehicleResourceVersion, 3);
		assert.deepEqual(mapped.managementTags, ['swoyam']);
	});

	test('evaluateVehicleReconciliation stringifies tqmsVehicleId and maps NEW_VEHICLE / RECONCILIATION_REQUIRED cleanly', async () => {
		const capturedBodies: unknown[] = [];
		const fallback = createVehicle();
		apiClient.post = (async (_path, body) => {
			capturedBodies.push(body);
			return {
				success: true,
				status: 'RECONCILIATION_REQUIRED',
				vehicleUid: 'VUID-36059',
				vehicleResourceId: '13134',
				version: 4,
				hasBillingHistory: true,
				tqmsFingerprint: 'sha256:abc',
				confirmedFingerprint: 'sha256:def',
				isDeferredForCurrentTqms: false,
				blacklist: { isBlacklisted: false, reason: null, matchedVia: null },
				permissions: {
					canReconcile: true,
					canConfirmNumberChange: false,
					canChangeOwner: true,
					missingPermissions: ['VehicleResource:CONFIRM_NUMBER_CHANGE'],
				},
				requiresVehicleDecision: true,
				requiresOwnerDecision: false,
				diffs: [
					{ key: 'vehicleType', label: 'सवारी प्रकार', billingValue: 'Bus', tqmsValue: 'Truck', isChanged: true },
				],
				billingVehicle: {
					id: '13134',
					vehicleResourceId: '13134',
					tqmsVehicleId: '36059',
					vehicleNumber: 'KA-09-PHA-9010',
					vehicleType: 'Bus',
					resourceContent: fallback.resourceContent,
				},
				tqmsVehicle: {
					tqmsVehicleId: '36059',
					vehicleNumber: 'KA-09-PHA-9010',
					vehicleType: 'Truck',
					tqmsVehicleTypeId: 7,
					resourceContent: { ...fallback.resourceContent, VehicleType: 'Truck' },
				},
				similarCandidates: [],
				receipts: [],
				routePermit: null,
			};
		}) as typeof apiClient.post;

		const evalResp = await evaluateVehicleReconciliation({
			vehicleNumber: 'KA-09-PHA-9010',
			tqmsVehicleId: 36059 as unknown as string,
			tqmsSnapshot: fallback.resourceContent,
			fallbackTqmsVehicle: fallback,
		});

		assert.equal(typeof (capturedBodies[0] as Record<string, unknown>).tqmsVehicleId, 'string');
		assert.equal((capturedBodies[0] as Record<string, unknown>).tqmsVehicleId, '36059');

		const lookup = mapEvaluateResponseToLookupResult(evalResp, fallback);
		assert.equal(lookup.type, 'RECONCILIATION_REQUIRED');
		assert.equal(lookup.v2?.version, 4);
		assert.equal(lookup.v2?.tqmsFingerprint, 'sha256:abc');
		assert.equal(lookup.v2?.canConfirmNumberChange, false);
		assert.equal(lookup.diffs[0]?.key, 'vehicleType');
	});

	test('commitVehicleReconciliation sends Idempotency-Key header and surfaces 409 Conflict with latestEvaluation', async () => {
		const seenHeaders: Array<Record<string, string>> = [];
		const fallback = createVehicle();
		apiClient.post = (async (_path, _body, init) => {
			seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
			throw new ApiError(
				'Request failed (409)',
				409,
				JSON.stringify({
					code: 'VERSION_CONFLICT',
					currentVersion: 5,
					latestEvaluation: {
						status: 'RECONCILIATION_REQUIRED',
						vehicleResourceId: '13134',
						version: 5,
						tqmsFingerprint: 'sha256:xyz',
						diffs: [],
						billingVehicle: { id: '13134', vehicleResourceId: '13134', vehicleNumber: 'KA-09-PHA-9010', resourceContent: fallback.resourceContent },
						tqmsVehicle: { tqmsVehicleId: '36059', vehicleNumber: 'KA-09-PHA-9010', resourceContent: fallback.resourceContent },
					},
				}),
			);
		}) as typeof apiClient.post;

		await assert.rejects(
			() => commitVehicleReconciliation({
				vehicleResourceId: '13134',
				expectedVersion: 4,
				tqmsFingerprint: 'sha256:abc',
				decision: 'UPDATE_TQMS',
				ownerChangeType: null,
				reason: 'Updated',
				tqmsSnapshot: fallback.resourceContent,
				idempotencyKey: 'idem-123',
				fallbackVehicle: fallback,
			}),
			(err: unknown) => {
				assert.ok(err instanceof ReconciliationConflictError);
				assert.equal(err.currentVersion, 5);
				assert.equal(err.latestEvaluation?.version, 5);
				return true;
			},
		);
		assert.equal(seenHeaders[0]?.['Idempotency-Key'], 'idem-123');
	});

	test('findVehicleResource skips full-table stream scan when allowFullScan is false', async () => {
		const calledPaths: string[] = [];
		apiClient.get = (async (path) => {
			calledPaths.push(path);
			throw new ApiError('Request failed (404): No resources found for search query', 404);
		}) as typeof apiClient.get;

		const missing = await findVehicleResource('99999', 'UNKNOWN-9999', { allowFullScan: false });
		assert.equal(missing, null);
		assert.equal(calledPaths.some((p) => p.includes('streams/read/VehicleResource') || p.includes('read/VehicleResource/all')), false);
	});

	test('updateVehicleSmsPhone and updateVehicleManagementTags use PATCH in V2 and fall back cleanly on 405', async () => {
		const calls: Array<{ method: string; path: string; body: unknown }> = [];
		const vehicle = createVehicle({ vehicleResourceVersion: 2 });

		apiClient.patch = (async (path, body) => {
			calls.push({ method: 'PATCH', path, body });
			const currentVer = Number((body as Record<string, unknown>)?.expectedVersion ?? 1);
			return { success: true, version: currentVer + 1 };
		}) as typeof apiClient.patch;

		const smsRes = await updateVehicleSmsPhone(vehicle, { phone: '9841000000' }, { usePatchApi: true });
		assert.equal(smsRes.version, 3);
		const tagRes = await updateVehicleManagementTags(
			{ ...vehicle, vehicleResourceVersion: smsRes.version ?? 2 },
			['sangh'],
			{ usePatchApi: true },
		);
		assert.equal(tagRes.version, 4);

		assert.equal(calls[0]?.method, 'PATCH');
		assert.equal(calls[0]?.path, 'vehicles/13134/sms-phone');
		assert.deepEqual(calls[0]?.body, { phone: '9841000000', expectedVersion: 2 });
		assert.equal(calls[1]?.method, 'PATCH');
		assert.equal(calls[1]?.path, 'vehicles/13134/tags');
		assert.deepEqual(calls[1]?.body, { managementTag: 'sangh', expectedVersion: 3 });

		// Fallback to PUT when endpoint returns 405/501
		apiClient.patch = (async () => {
			throw new ApiError('Request failed (405)', 405);
		}) as typeof apiClient.patch;
		apiClient.get = (async () => ({
			id: '13134',
			resource_name: 'VehicleResource',
			inner_content: vehicle.resourceContent,
			external_content: {},
		})) as typeof apiClient.get;
		apiClient.put = (async (path, body) => {
			calls.push({ method: 'PUT', path, body });
			return {};
		}) as typeof apiClient.put;

		await updateVehicleSmsPhone(vehicle, { phone: '9841999999' }, { usePatchApi: true });
		assert.equal(calls[2]?.method, 'PUT');
		assert.equal(calls[2]?.path, 'update/VehicleResource/13134');
	});

	test('linkVehicleIdentityV2 and markVehicleDistinctV2 call V2 identity endpoints with string IDs', async () => {
		const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
		apiClient.post = (async (path, body) => {
			posts.push({ path, body: body as Record<string, unknown> });
			return {
				success: true,
				vehicleResourceId: '13134',
				previousVehicleId: '36050',
				newVehicleId: '36059',
				previousVehicleNumber: 'KA-09-PHA-9009',
				newVehicleNumber: 'KA-09-PHA-9010',
				changeType: 'IDENTITY_CHANGE',
				isBlacklisted: false,
			};
		}) as typeof apiClient.post;

		const vehicle = createVehicle();
		const linked = await linkVehicleIdentityV2({
			useV2: true,
			existingVehicleResourceId: '13134',
			tqmsVehicle: vehicle,
			performedBy: 'admin',
			reason: 'Same physical bus',
		});
		await markVehicleDistinctV2({
			useV2: true,
			sourceVehicleResourceId: '13134',
			tqmsVehicleId: '36059',
			vehicleNumber: 'KA-09-PHA-9010',
		});

		assert.equal(posts[0]?.path, 'vehicles/identity/link');
		assert.equal(posts[0]?.body.existingVehicleResourceId, '13134');
		assert.equal(posts[0]?.body.tqmsVehicleId, '36059');
		assert.equal(posts[1]?.path, 'vehicles/identity/mark-distinct');
		assert.equal(linked.changeType, 'IDENTITY_CHANGE');
	});
});
