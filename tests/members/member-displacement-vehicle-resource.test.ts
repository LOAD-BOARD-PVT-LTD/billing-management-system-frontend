import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	removeMemberDisplaced,
	tagMemberDisplaced,
} from '@/features/members/api/member-resource.api';
import { isSystemVehicleTag } from '@/features/billing/api/vehicle-resource.api';
import { normalizeMembersProjectedListPayload } from '@/features/members/api/members-projected.api';
import { fetchMemberVehicleDetails, parseMemberVehicleResource } from '@/features/members/api/member-vehicle.api';
import { apiClient } from '@/lib/api/client';

describe('Member displacement uses PATCH /api/v1/vehicles/{id}/displacement', () => {
	const originalGet = apiClient.get;
	const originalPut = apiClient.put;
	const originalPatch = apiClient.patch;

	afterEach(() => {
		apiClient.get = originalGet;
		apiClient.put = originalPut;
		apiClient.patch = originalPatch;
	});

	const vehicle = {
		vehicleId: 'V1',
		vehicleNumber: 'Ba 1 Ja 1234',
	};

	it('tags displacement via PATCH /vehicles/{id}/displacement after resolving resource id when omitted', async () => {
		let readPath = '';
		let patchedPath = '';
		let patchedBody: Record<string, unknown> | undefined;
		apiClient.get = async <T>(path: string): Promise<T> => {
			readPath = path;
			return [{
				id: 'vehicle-resource-1',
				resource_name: 'VehicleResource',
				inner_content: {
					VehicleId: 'V1',
					VehicleNumber: 'Ba 1 Ja 1234',
					version: 4,
					metadata: { tags: ['swoyam', 'sangh'] },
				},
			}] as T;
		};
		apiClient.patch = async <T>(path: string, body?: unknown): Promise<T> => {
			patchedPath = path;
			patchedBody = body as Record<string, unknown>;
			return { success: true, version: 5 } as T;
		};

		await tagMemberDisplaced({
			...vehicle,
			reason: 'Route moved',
			taggedAt: '2026-11-16T10:00:00.000Z',
			performedBy: 'admin@example.com',
		});

		assert.equal(readPath, 'search/VehicleResource/VehicleId/V1/20');
		assert.equal(patchedPath, 'vehicles/vehicle-resource-1/displacement');
		assert.deepEqual(patchedBody, {
			isDisplaced: true,
			reason: 'Route moved',
			expectedVersion: 4,
		});
	});

	it('allows displacing without a reason, omits empty reason from PATCH payload, and reserves Nepali tag names', async () => {
		let patchedPath = '';
		let patchedBody: Record<string, unknown> | undefined;
		apiClient.patch = async <T>(path: string, body?: unknown): Promise<T> => {
			patchedPath = path;
			patchedBody = body as Record<string, unknown>;
			return { success: true, version: 5 } as T;
		};

		await tagMemberDisplaced({
			...vehicle,
			vehicleResourceId: 'vehicle-resource-1',
			reason: '   \n\t ',
			taggedAt: '2026-11-16T10:00:00.000Z',
			performedBy: 'admin@example.com',
		});

		assert.equal(patchedPath, 'vehicles/vehicle-resource-1/displacement');
		assert.deepEqual(patchedBody, { isDisplaced: true });
		assert.equal(isSystemVehicleTag('विस्थापित'), true);
		assert.equal(isSystemVehicleTag('कालोसूची'), true);
	});

	it('removes displacement directly via PATCH when vehicleResourceId is supplied', async () => {
		let getCalls = 0;
		let patchedPath = '';
		let patchedBody: Record<string, unknown> | undefined;
		apiClient.get = async <T>(): Promise<T> => {
			getCalls += 1;
			return [] as T;
		};
		apiClient.patch = async <T>(path: string, body?: unknown): Promise<T> => {
			patchedPath = path;
			patchedBody = body as Record<string, unknown>;
			return { success: true, version: 6 } as T;
		};

		await removeMemberDisplaced({
			...vehicle,
			vehicleResourceId: 'vehicle-resource-1',
		});

		assert.equal(getCalls, 0);
		assert.equal(patchedPath, 'vehicles/vehicle-resource-1/displacement');
		assert.deepEqual(patchedBody, { isDisplaced: false });
	});

	it('falls back vehicleResourceId to row.id and parses enriched member fields in members-projected.api', () => {
		const normalized = normalizeMembersProjectedListPayload({
			total: 1,
			page: 1,
			pageSize: 25,
			rows: [
				{
					id: 4201,
					memberNumber: 'BRG-4201',
					vehicleId: 'V4201',
					vehicleNumber: 'NA-6-KHA-4201',
					ownerName: 'Ram Bahadur',
					sanchalakName: 'Shyam Sanchalak',
					paperOwnerName: 'Hari Paper Owner',
					citizenshipNumber: '12-34-56-789',
					ownerCount: 2,
					branchName: 'Birgunj',
					fiscalYear: '2083/84',
					fiscalYearName: 'आ.व. २०८३/८४',
					billNumber: 'BRG-0099',
					billingDate: '2026-08-01',
					periodStart: '2026-07-17',
					expiryDate: '2027-07-16',
					billIssuer: 'Cashier Sita',
					status: 'DISPLACED',
					isDisplaced: true,
					isActive: true,
					displacedReason: 'Sold outside district',
					displacedAt: '2026-11-20T09:00:00Z',
					displacedBy: 'admin@sangh.org',
					blacklistedReason: 'Audit hold',
					blacklistedAt: '2026-11-21T09:00:00Z',
					blacklistedBy: 'super@sangh.org',
					blacklistSource: 'billing-member',
					blacklistRemovalReason: 'Cleared earlier',
				},
			],
		});

		assert.ok(normalized);
		const row = normalized.rows[0];
		assert.equal(row.vehicleResourceId, '4201');
		assert.equal(row.cacheId, '4201');
		assert.equal(row.ownerCount, 2);
		assert.equal(row.sanchalakName, 'Shyam Sanchalak');
		assert.equal(row.paperOwnerName, 'Hari Paper Owner');
		assert.equal(row.citizenshipNumber, '12-34-56-789');
		assert.equal(row.branchName, 'Birgunj');
		assert.equal(row.fiscalYearName, 'आ.व. २०८३/८४');
		assert.equal(row.billNumber, 'BRG-0099');
		assert.equal(row.billingDate, '2026-08-01');
		assert.equal(row.periodStart, '2026-07-17');
		assert.equal(row.billIssuer, 'Cashier Sita');
		assert.equal(row.displacedReason, 'Sold outside district');
		assert.equal(row.displacedAt, '2026-11-20T09:00:00Z');
		assert.equal(row.displacedBy, 'admin@sangh.org');
		assert.equal(row.blacklistedReason, 'Audit hold');
		assert.equal(row.blacklistedAt, '2026-11-21T09:00:00Z');
		assert.equal(row.blacklistedBy, 'super@sangh.org');
		assert.equal(row.blacklistSource, 'billing-member');
		assert.equal(row.blacklistRemovalReason, 'Cleared earlier');
	});

	it('reads displaced status from the latest VehicleResource snapshot', async () => {
		apiClient.get = async <T>(): Promise<T> => ([{
			id: 'vehicle-resource-1',
			resource_name: 'VehicleResource',
			createdTime: '2026-11-15T10:00:00.000Z',
			inner_content: {
				VehicleId: 'V1',
				VehicleNumber: 'Ba 1 Ja 1234',
				Owners: [],
				metadata: {
					tags: ['displaced'],
					isDisplaced: true,
					displacedReason: 'Old reason',
				},
			},
		}, {
			id: 'vehicle-resource-2',
			resource_name: 'VehicleResource',
			createdTime: '2026-11-16T10:00:00.000Z',
			inner_content: {
				VehicleId: 'V1',
				VehicleNumber: 'Ba 1 Ja 1234',
				Owners: [],
				metadata: { tags: [], isDisplaced: false },
			},
		}] as T);

		const vehicles = await fetchMemberVehicleDetails();

		assert.equal(vehicles.length, 1);
		assert.equal(vehicles[0].isDisplaced, false);
		assert.equal(vehicles[0].displacedReason, '');
	});

	it('reads previous vehicle number and ID from reconciliation audit history', () => {
		const vehicle = parseMemberVehicleResource({
			id: 'vehicle-resource-1',
			inner_content: {
				VehicleId: 'V2',
				VehicleNumber: 'BA 1 CHA 2222',
			},
			external_content: {
				reconciliationAudit: [{
					changedFields: [
						{ field: 'vehicleNumber', oldValue: 'BA 1 CHA 1111', newValue: 'BA 1 CHA 2222' },
						{ field: 'tqmsVehicleId', oldValue: 'V1', newValue: 'V2' },
					],
				}],
			},
		});

		assert.deepEqual(vehicle.previousVehicleNumbers, ['BA 1 CHA 1111']);
		assert.deepEqual(vehicle.previousVehicleIds, ['V1']);
	});

	it('toggles displaced tag directly in MembersPage without reason requirement or confirmation dialogs', () => {
		const membersPageSource = fs.readFileSync(
			path.join(process.cwd(), 'features', 'members', 'components', 'MembersPage.tsx'),
			'utf8',
		);
		const membersDialogsSource = fs.readFileSync(
			path.join(process.cwd(), 'features', 'members', 'components', 'MembersDialogs.tsx'),
			'utf8',
		);

		assert.equal(membersPageSource.includes('विस्थापितको कारण आवश्यक छ'), false);
		assert.equal(membersPageSource.includes('tagTarget'), false);
		assert.equal(membersPageSource.includes('removeTarget'), false);
		assert.ok(membersPageSource.includes('onTagDisplaced={(record) => { void handleTagDisplaced(record); }}'));
		assert.ok(membersPageSource.includes('onRemoveDisplaced={(record) => { void handleRemoveDisplaced(record); }}'));
		assert.equal(membersDialogsSource.includes('विस्थापित ट्याग लगाउनुहोस्'), false);
		assert.equal(membersDialogsSource.includes('विस्थापित ट्याग हटाउनुहोस्'), false);
	});

	it('sends PATCH /vehicles/{id}/displacement with required reason on tag and isDisplaced=false on remove', async () => {
		const patchedCalls: Array<{ path: string; body: Record<string, unknown> }> = [];
		apiClient.patch = async <T>(path: string, body?: unknown): Promise<T> => {
			patchedCalls.push({ path, body: body as Record<string, unknown> });
			return { success: true } as T;
		};

		await tagMemberDisplaced({
			vehicleId: '36094',
			vehicleNumber: 'Province-4-35-96-GA-2221',
			vehicleResourceId: '6537',
			reason: 'Route transferred',
			taggedAt: '2026-12-21T05:00:00.000Z',
			performedBy: 'admin@narayanisangh.com',
		});

		await removeMemberDisplaced({
			vehicleId: '36094',
			vehicleNumber: 'Province-4-35-96-GA-2221',
			vehicleResourceId: '6537',
		});

		assert.deepEqual(patchedCalls, [
			{
				path: 'vehicles/6537/displacement',
				body: { isDisplaced: true, reason: 'Route transferred' },
			},
			{
				path: 'vehicles/6537/displacement',
				body: { isDisplaced: false },
			},
		]);
	});

	it('populates vehicleResourceId and cacheId from projected member row.id when explicit keys are absent', () => {
		const page = normalizeMembersProjectedListPayload({
			total: 1,
			page: 1,
			pageSize: 50,
			rows: [{
				id: 11677,
				vehicleId: '561',
				vehicleNumber: 'NA-6-KHA-5702',
				ownerName: 'Test Owner',
				status: 'DISPLACED',
				isDisplaced: true,
			}],
		}, { tab: 'displaced' });

		assert.ok(page);
		assert.equal(page.rows[0]?.vehicleResourceId, '11677');
		assert.equal(page.rows[0]?.cacheId, '11677');
	});
});
