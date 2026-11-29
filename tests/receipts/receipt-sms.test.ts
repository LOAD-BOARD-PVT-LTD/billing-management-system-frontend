import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sendPaidReceiptSms, type PaidReceiptSmsInput } from '@/features/receipts/api/receipt-sms.api';
import { apiClient } from '@/lib/api/client';

describe('Paid receipt SMS', () => {
	const originalGet = apiClient.get;
	const originalPost = apiClient.post;

	afterEach(() => {
		apiClient.get = originalGet;
		apiClient.post = originalPost;
	});

	it('sends the PAID template to the current VehicleResource SMS phone', async () => {
		let readPath = '';
		let sentPath = '';
		let sentBody: unknown;
		apiClient.get = async <T>(path: string): Promise<T> => {
			readPath = path;
			return [{
				id: 'resource-1',
				resource_name: 'VehicleResource',
				inner_content: {
					VehicleId: 'V1',
					VehicleNumber: 'Ba 1 Ja 5555',
					Owners: [{ Name: 'Owner', Phone: '9800000000' }],
					metadata: { smsPhone: '9811111111' },
				},
			}] as T;
		};
		apiClient.post = async <T>(path: string, body?: unknown): Promise<T> => {
			sentPath = path;
			sentBody = body;
			return { success: true, queued: true } as T;
		};

		const receipt: PaidReceiptSmsInput = {
			billingType: 'MEMBERSHIP',
			status: 'PAID',
			vehicleId: 'V1',
			vehicleNumber: 'Ba 1 Ja 5555',
		};

		const phone = await sendPaidReceiptSms(receipt);

		assert.equal(phone, '9811111111');
		assert.equal(readPath, 'search/VehicleResource/VehicleId/V1/all');
		assert.equal(sentPath, 'sms/send');
		assert.deepEqual(sentBody, { templateId: 'PAID', to: '9811111111' });
	});

	it('does not send for unpaid receipts', async () => {
		let requestCount = 0;
		apiClient.get = async <T>(): Promise<T> => {
			requestCount += 1;
			return [] as T;
		};
		apiClient.post = async <T>(): Promise<T> => {
			requestCount += 1;
			return undefined as T;
		};

		await assert.rejects(
			sendPaidReceiptSms({
				billingType: 'MEMBERSHIP',
				status: 'PENDING',
				vehicleId: 'V1',
				vehicleNumber: 'Ba 1 Ja 5555',
			}),
			/भुक्तानी भएको रसिद/,
		);
		assert.equal(requestCount, 0);
	});

	it('uses the sms: metadata tag when smsPhone is not set', async () => {
		let sentBody: unknown;
		apiClient.get = async <T>(): Promise<T> => ([{
			id: 'resource-1',
			resource_name: 'VehicleResource',
			inner_content: {
				VehicleId: 'V1',
				VehicleNumber: 'Ba 1 Ja 5555',
				metadata: { tags: ['sangh', 'sms:9822222222'] },
			},
		}] as T);
		apiClient.post = async <T>(_path: string, body?: unknown): Promise<T> => {
			sentBody = body;
			return { success: true, queued: true } as T;
		};

		await sendPaidReceiptSms({
			billingType: 'MEMBERSHIP',
			status: 'PAID',
			vehicleId: 'V1',
			vehicleNumber: 'Ba 1 Ja 5555',
		});

		assert.deepEqual(sentBody, { templateId: 'PAID', to: '9822222222' });
	});
});
