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

describe('Member displacement is stored in VehicleResource metadata', () => {
	const originalGet = apiClient.get;
	const originalPut = apiClient.put;

	afterEach(() => {
		apiClient.get = originalGet;
		apiClient.put = originalPut;
	});

	const vehicle = {
		vehicleId: 'V1',
		vehicleNumber: 'Ba 1 Ja 1234',
	};

	it('tags displacement in VehicleResource metadata without writing a MemberResource', async () => {
		let readPath = '';
		let updatedPath = '';
		let updatedBody: Record<string, unknown> | undefined;
		apiClient.get = async <T>(path: string): Promise<T> => {
			readPath = path;
			return [{
				id: 'vehicle-resource-1',
				resource_name: 'VehicleResource',
				inner_content: {
					VehicleId: 'V1',
					VehicleNumber: 'Ba 1 Ja 1234',
					metadata: { tags: ['swoyam', 'sangh'] },
				},
			}] as T;
		};
		apiClient.put = async <T>(path: string, body?: unknown): Promise<T> => {
			updatedPath = path;
			updatedBody = body as Record<string, unknown>;
			return undefined as T;
		};

		await tagMemberDisplaced({
			...vehicle,
			reason: 'Route moved',
			taggedAt: '2026-11-16T10:00:00.000Z',
			performedBy: 'admin@example.com',
		});

		assert.equal(readPath, 'search/VehicleResource/VehicleId/V1/20');
		assert.equal(updatedPath, 'update/VehicleResource/vehicle-resource-1');
		const innerContent = updatedBody?.inner_content as Record<string, unknown>;
		const metadata = innerContent.metadata as Record<string, unknown>;
		assert.deepEqual(metadata.tags, ['swoyam', 'sangh', 'displaced']);
		assert.equal(metadata.isDisplaced, true);
		assert.equal(metadata.displacedReason, 'Route moved');
		assert.equal(metadata.displacedAt, '2026-11-16T10:00:00.000Z');
		assert.equal(metadata.displacedBy, 'admin@example.com');
	});

	it('allows displacing a vehicle without a reason and reserves Nepali displacement tag names', async () => {
		let updatedBody: Record<string, unknown> | undefined;
		apiClient.get = async <T>(): Promise<T> => ([{
			id: 'vehicle-resource-1',
			resource_name: 'VehicleResource',
			inner_content: {
				VehicleId: 'V1',
				VehicleNumber: 'Ba 1 Ja 1234',
				metadata: {
					tags: ['swoyam'],
				},
			},
		}] as T);
		apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
			updatedBody = body as Record<string, unknown>;
			return undefined as T;
		};

		await tagMemberDisplaced({
			...vehicle,
			reason: '   \n\t ',
			taggedAt: '2026-11-16T10:00:00.000Z',
			performedBy: 'admin@example.com',
		});

		const innerContent = updatedBody?.inner_content as Record<string, unknown>;
		const metadata = innerContent.metadata as Record<string, unknown>;
		assert.deepEqual(metadata.tags, ['swoyam', 'displaced']);
		assert.equal(metadata.isDisplaced, true);
		assert.equal(metadata.displacedReason, '');
		assert.equal(isSystemVehicleTag('विस्थापित'), true);
		assert.equal(isSystemVehicleTag('कालोसूची'), true);
	});

	it('removes only the displaced metadata and tag from VehicleResource', async () => {
		let updatedBody: Record<string, unknown> | undefined;
		apiClient.get = async <T>(): Promise<T> => ([{
			id: 'vehicle-resource-1',
			resource_name: 'VehicleResource',
			inner_content: {
				VehicleId: 'V1',
				VehicleNumber: 'Ba 1 Ja 1234',
				metadata: {
					tags: ['custom', 'displaced'],
					isDisplaced: true,
					displacedReason: 'Route moved',
					displacedAt: '2026-11-16T10:00:00.000Z',
					displacedBy: 'admin@example.com',
				},
			},
		}] as T);
		apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
			updatedBody = body as Record<string, unknown>;
			return undefined as T;
		};

		await removeMemberDisplaced(vehicle);

		const innerContent = updatedBody?.inner_content as Record<string, unknown>;
		const metadata = innerContent.metadata as Record<string, unknown>;
		assert.deepEqual(metadata.tags, ['custom']);
		assert.equal(metadata.isDisplaced, false);
		assert.equal('displacedReason' in metadata, false);
		assert.equal('displacedAt' in metadata, false);
		assert.equal('displacedBy' in metadata, false);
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

	it('synchronizes metadata, operationalMetadata, inner_content.isDisplaced, and inner_content.tags on tag and remove', async () => {
		const updatedBodies: Record<string, unknown>[] = [];
		let currentResource: Record<string, unknown> = {
			id: '6537',
			resource_name: 'VehicleResource',
			inner_content: {
				VehicleId: '36094',
				VehicleNumber: 'Province-4-35-96-GA-2221',
				status: 'DISPLACED',
				isDisplaced: false,
				tags: ['swoyam'],
				metadata: {
					tags: ['swoyam'],
					isDisplaced: false,
					isBlacklisted: false,
				},
				operationalMetadata: {
					isDisplaced: false,
					displacedReason: null,
					displacedAt: null,
					displacedBy: null,
					isBlacklisted: false,
				},
			},
		};
		const readPaths: string[] = [];
		apiClient.get = async <T>(path: string): Promise<T> => {
			readPaths.push(path);
			return currentResource as T;
		};
		apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
			const record = body as Record<string, unknown>;
			updatedBodies.push(record);
			currentResource = record;
			return undefined as T;
		};

		await tagMemberDisplaced({
			vehicleId: '36094',
			vehicleNumber: 'Province-4-35-96-GA-2221',
			vehicleResourceId: '6537',
			reason: '',
			taggedAt: '2026-12-21T05:00:00.000Z',
			performedBy: 'admin@narayanisangh.com',
		});

		const tagInner = updatedBodies[0].inner_content as Record<string, unknown>;
		const tagMetadata = tagInner.metadata as Record<string, unknown>;
		const tagOperational = tagInner.operationalMetadata as Record<string, unknown>;
		assert.equal(readPaths[0], 'read/VehicleResource/6537');
		assert.equal(tagInner.isDisplaced, true);
		assert.deepEqual(tagInner.tags, ['swoyam', 'displaced']);
		assert.deepEqual(tagMetadata.tags, ['swoyam', 'displaced']);
		assert.equal(tagMetadata.isDisplaced, true);
		assert.equal(tagOperational.isDisplaced, true);
		assert.equal(tagOperational.displacedReason, '');
		assert.equal(tagOperational.displacedAt, '2026-12-21T05:00:00.000Z');
		assert.equal(tagOperational.displacedBy, 'admin@narayanisangh.com');

		await removeMemberDisplaced({
			vehicleId: '36094',
			vehicleNumber: 'Province-4-35-96-GA-2221',
			vehicleResourceId: '6537',
		});

		const removeInner = updatedBodies[1].inner_content as Record<string, unknown>;
		const removeMetadata = removeInner.metadata as Record<string, unknown>;
		const removeOperational = removeInner.operationalMetadata as Record<string, unknown>;
		assert.equal(readPaths[1], 'read/VehicleResource/6537');
		assert.equal(removeInner.isDisplaced, false);
		assert.deepEqual(removeInner.tags, ['swoyam']);
		assert.equal('status' in removeInner, false);
		assert.deepEqual(removeMetadata.tags, ['swoyam']);
		assert.equal(removeMetadata.isDisplaced, false);
		assert.equal('displacedReason' in removeMetadata, false);
		assert.equal('displacedAt' in removeMetadata, false);
		assert.equal('displacedBy' in removeMetadata, false);
		assert.equal(removeOperational.isDisplaced, false);
		assert.equal(removeOperational.displacedReason, null);
		assert.equal(removeOperational.displacedAt, null);
		assert.equal(removeOperational.displacedBy, null);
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
