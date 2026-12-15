import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	extractEditableVehicleTags,
	formatVehicleTagLabel,
	isSystemVehicleTag,
	readVehicleManagementTags,
	readVehicleTags,
	toggleSingleManagementTag,
	updateVehicleManagementTags,
	updateVehicleTags,
	type VehicleManagementTag,
} from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import { removeMemberVehicleBlacklist } from '@/features/vehicle/blacklist/api/vehicle-blacklist.api';
import { apiClient } from '@/lib/api/client';

describe('VehicleResource management tags', () => {
	const originalGet = apiClient.get;
	const originalPut = apiClient.put;

	afterEach(() => {
		apiClient.get = originalGet;
		apiClient.put = originalPut;
	});

	const vehicle = {
		tqmsVehicleId: 'V1',
		vehicleNumber: 'Ba 1 Ja 1234',
	} as BillingVehicle;

	it('reads only the supported management tags from VehicleResource metadata', async () => {
		apiClient.get = async <T>(): Promise<T> => ([{
			id: 'resource-1',
			resource_name: 'VehicleResource',
			inner_content: {
				VehicleId: 'V1',
				VehicleNumber: 'Ba 1 Ja 1234',
				metadata: { tags: ['custom', 'sangh', 'blacklisted'] },
			},
		}] as T);

		assert.deepEqual(await readVehicleManagementTags(vehicle), ['sangh']);
	});

	it('updates management tags while preserving unrelated metadata and tags', async () => {
		let updatedBody: Record<string, unknown> | undefined;
		apiClient.get = async <T>(): Promise<T> => ([{
			id: 'resource-1',
			resource_name: 'VehicleResource',
			metadata: { source: 'root' },
			inner_content: {
				VehicleId: 'V1',
				VehicleNumber: 'Ba 1 Ja 1234',
				metadata: {
					tags: ['custom', 'sangh'],
					isBlacklisted: true,
					blacklistedReason: 'review',
				},
			},
			external_content: { metadata: { retained: true } },
		}] as T);
		apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
			updatedBody = body as Record<string, unknown>;
			return undefined as T;
		};

		const tags: VehicleManagementTag[] = ['swoyam'];
		await updateVehicleManagementTags(vehicle, tags);

		const innerContent = updatedBody?.inner_content as Record<string, unknown>;
		const metadata = innerContent.metadata as Record<string, unknown>;
		assert.deepEqual(metadata.tags, ['custom', 'swoyam']);
		assert.equal(metadata.isBlacklisted, true);
		assert.equal(metadata.blacklistedReason, 'review');
		assert.equal(metadata.source, 'root');
		assert.equal(metadata.retained, true);
		assert.deepEqual((updatedBody?.external_content as Record<string, unknown>).metadata, { retained: true });
	});

	it('extracts, reads, adds, and removes management & custom tags while preserving system tags', async () => {
		assert.equal(isSystemVehicleTag('blacklisted'), true);
		assert.equal(isSystemVehicleTag('displaced'), true);
		assert.equal(isSystemVehicleTag('sms:9800000000'), true);
		assert.equal(isSystemVehicleTag('VIP'), false);
		assert.equal(formatVehicleTagLabel('swoyam'), 'स्वयम्');
		assert.equal(formatVehicleTagLabel('VIP'), 'VIP');

		assert.deepEqual(
			extractEditableVehicleTags(['VIP', 'swoyam', 'vip', 'blacklisted', 'sms:980', 'displaced', 'Priority']),
			{
				managementTags: ['swoyam'],
				customTags: ['VIP', 'Priority'],
				allTags: ['swoyam', 'VIP', 'Priority'],
			},
		);

		let updatedBody: Record<string, unknown> | undefined;
		apiClient.get = async <T>(): Promise<T> => ([{
			id: 'resource-1',
			resource_name: 'VehicleResource',
			inner_content: {
				VehicleId: 'V1',
				VehicleNumber: 'Ba 1 Ja 1234',
				metadata: {
					tags: ['blacklisted', 'displaced', 'sms:9841000000', 'swoyam', 'OldCustom'],
					isBlacklisted: true,
					isDisplaced: true,
					smsPhone: '9841000000',
				},
			},
		}] as T);
		apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
			updatedBody = body as Record<string, unknown>;
			return undefined as T;
		};

		const loaded = await readVehicleTags('V1', 'Ba 1 Ja 1234');
		assert.deepEqual(loaded, {
			managementTags: ['swoyam'],
			customTags: ['OldCustom'],
			allTags: ['swoyam', 'OldCustom'],
		});

		const saved = await updateVehicleTags('V1', 'Ba 1 Ja 1234', {
			managementTags: ['sangh'],
			customTags: ['Route-A', 'blacklisted', 'Route-A'],
		});
		assert.deepEqual(saved, {
			managementTags: ['sangh'],
			customTags: ['Route-A'],
			allTags: ['sangh', 'Route-A'],
		});

		const innerContent = updatedBody?.inner_content as Record<string, unknown>;
		const metadata = innerContent.metadata as Record<string, unknown>;
		assert.deepEqual(metadata.tags, ['blacklisted', 'displaced', 'sms:9841000000', 'sangh', 'Route-A']);
		assert.equal(metadata.isBlacklisted, true);
		assert.equal(metadata.isDisplaced, true);
		assert.equal(metadata.smsPhone, '9841000000');
	});

	it('removes member blacklist status while preserving management and custom tags', async () => {
		let updatedBody: Record<string, unknown> | undefined;
		apiClient.get = async <T>(): Promise<T> => ([{
			id: 'resource-1',
			resource_name: 'VehicleResource',
			inner_content: {
				VehicleId: 'V1',
				VehicleNumber: 'Ba 1 Ja 1234',
				isBlacklisted: true,
				metadata: {
					tags: ['blacklisted', 'swoyam', 'VIP'],
					blacklistedReason: 'Due check',
					blacklistedAt: '2026-01-01T00:00:00Z',
				},
			},
		}] as T);
		apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
			updatedBody = body as Record<string, unknown>;
			return undefined as T;
		};

		await removeMemberVehicleBlacklist({
			vehicleId: 'V1',
			vehicleNumber: 'Ba 1 Ja 1234',
			blacklistRemovalReason: 'Membership dues settled',
			performedBy: 'admin@example.com',
		});

		const innerContent = updatedBody?.inner_content as Record<string, unknown>;
		const metadata = innerContent.metadata as Record<string, unknown>;
		assert.equal(innerContent.isBlacklisted, false);
		assert.deepEqual(metadata.tags, ['swoyam', 'VIP']);
		assert.equal(metadata.blacklistedReason, null);
		assert.equal(metadata.blacklistedAt, null);
		assert.equal(metadata.blacklistRemovalReason, 'Membership dues settled');
		assert.equal(metadata.performedBy, 'admin@example.com');
	});

	it('requires a removal reason before updating the vehicle resource', async () => {
		let requestCount = 0;
		apiClient.get = async <T>(): Promise<T> => {
			requestCount += 1;
			return undefined as T;
		};

		await assert.rejects(
			removeMemberVehicleBlacklist({
				vehicleId: 'V1',
				vehicleNumber: 'Ba 1 Ja 1234',
				blacklistRemovalReason: '  ',
				performedBy: 'admin@example.com',
			}),
			/reason for removing/i,
		);
		assert.equal(requestCount, 0);
	});

	it('enforces single-select management tags in extract, toggle, and save helpers', async () => {
		assert.deepEqual(
			extractEditableVehicleTags(['VIP', 'swoyam', 'sangh', 'Priority']),
			{
				managementTags: ['swoyam'],
				customTags: ['VIP', 'Priority'],
				allTags: ['swoyam', 'VIP', 'Priority'],
			},
		);

		assert.deepEqual(toggleSingleManagementTag([], 'swoyam'), ['swoyam']);
		assert.deepEqual(toggleSingleManagementTag(['swoyam'], 'sangh'), ['sangh']);
		assert.deepEqual(toggleSingleManagementTag(['sangh'], 'sangh'), []);

		let updatedBody: Record<string, unknown> | undefined;
		apiClient.get = async <T>(): Promise<T> => ([{
			id: 'vehicle-resource-1',
			resource_name: 'VehicleResource',
			inner_content: {
				VehicleId: 'V1',
				VehicleNumber: 'Ba 1 Ja 1234',
				metadata: { tags: ['blacklisted', 'swoyam', 'VIP'] },
			},
		}] as T);
		apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
			updatedBody = body as Record<string, unknown>;
			return undefined as T;
		};

		const saved = await updateVehicleTags('V1', 'Ba 1 Ja 1234', {
			managementTags: ['swoyam', 'sangh'],
			customTags: ['VIP'],
		});
		assert.deepEqual(saved.managementTags, ['swoyam']);
		const innerContent = updatedBody?.inner_content as Record<string, unknown>;
		const metadata = innerContent.metadata as Record<string, unknown>;
		assert.deepEqual(metadata.tags, ['blacklisted', 'swoyam', 'VIP']);
	});
});
