import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeReceiptExpiryBs,
  resolvePaidSmsTemplateId,
  sendPaidReceiptSms,
  type PaidReceiptSmsInput,
} from '@/features/receipts/api/receipt-sms.api';
import { apiClient } from '@/lib/api/client';
import { clearApiRequestContext, setApiRequestContext } from '@/lib/api/request-context';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Paid receipt SMS (/api/v1/sms/send)', () => {
  const originalGet = apiClient.get;
  const originalPost = apiClient.post;

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.post = originalPost;
    clearApiRequestContext();
  });

  it('sends the full /api/v1/sms/send template payload and parses shoot_id, contacts, message, and raw_response', async () => {
    let readPath = '';
    let sentPath = '';
    let sentBody: unknown;

    apiClient.get = async <T>(path: string): Promise<T> => {
      readPath = path;
      return [{
        id: 'resource-1',
        resource_name: 'VehicleResource',
        sanghBranch: 'Loadboard sthaniya',
        inner_content: {
          VehicleId: 'V1',
          VehicleNumber: 'Ga Pra-23-45-GA-3320',
          Owners: [{ Name: 'Owner', Phone: '9800000000', SanghBranch: 'Loadboard sthaniya' }],
          metadata: { smsPhone: '9808572753' },
        },
      }] as T;
    };

    const apiResponse = {
      shoot_id: 'loadboardpvtltd6b124921972a4',
      contacts: '9779808572753',
      message:
        'Test gariyeko template तपाईंको सवारी नम्बर Ga Pra-23-45-GA-3320 को रकम रु 500 प्राप्त भएको छ।\nधन्यवाद। Loadboard sthaniya\nम्याद सकिने मिति: 2083-03-31',
      raw_response: 'SMS-SHOOT-ID/loadboardpvtltd6b124921972a4',
    };

    apiClient.post = async <T>(path: string, body?: unknown): Promise<T> => {
      sentPath = path;
      sentBody = body;
      return apiResponse as T;
    };

    const receipt: PaidReceiptSmsInput = {
      billingType: 'MEMBERSHIP',
      status: 'PAID',
      vehicleId: 'V1',
      vehicleNumber: 'Ga Pra-23-45-GA-3320',
      amount: 500,
      expiryBs: '2083-03-31',
      sanghBranch: 'Loadboard sthaniya',
      templateId: 'tpl-paid-1',
    };

    const result = await sendPaidReceiptSms(receipt);

    assert.equal(readPath, 'search/VehicleResource/VehicleId/V1/20');
    assert.equal(sentPath, 'sms/send');
    assert.deepEqual(sentBody, {
      receiver: '9808572753',
      smsType: 'PAID',
      templateId: 'tpl-paid-1',
      vehicleNumber: 'Ga Pra-23-45-GA-3320',
      sanghBranch: 'Loadboard sthaniya',
      amount: 500,
      expiryBs: '2083-03-31',
    });
    assert.deepEqual(result, {
      receiver: '9808572753',
      contacts: '9779808572753',
      shootId: 'loadboardpvtltd6b124921972a4',
      message: apiResponse.message,
      rawResponse: 'SMS-SHOOT-ID/loadboardpvtltd6b124921972a4',
      templateId: 'tpl-paid-1',
      sanghBranch: 'Loadboard sthaniya',
      amount: 500,
      expiryBs: '2083-03-31',
    });
  });

  it('uses active SMS phone priority: metadata.smsPhone > sms: tag > TQMS owner > fallbackPhone', async () => {
    const sentBodies: unknown[] = [];
    apiClient.post = async <T>(_path: string, body?: unknown): Promise<T> => {
      sentBodies.push(body);
      return { shoot_id: 'shoot-1', contacts: '9779822222222', message: 'Sent', raw_response: 'SMS-SHOOT-ID/shoot-1' } as T;
    };

    apiClient.get = async <T>(): Promise<T> => ([{
      id: 'resource-1',
      resource_name: 'VehicleResource',
      inner_content: {
        VehicleId: 'V1',
        VehicleNumber: 'Ba 1 Ja 5555',
        metadata: { tags: ['sangh', 'sms:9822222222'] },
      },
    }] as T);

    await sendPaidReceiptSms({
      billingType: 'MEMBERSHIP',
      status: 'PAID',
      vehicleId: 'V1',
      vehicleNumber: 'Ba 1 Ja 5555',
      amount: 1000,
      expiryBs: '2083-03-31',
      sanghBranch: 'Loadboard sthaniya',
    });

    apiClient.get = async <T>(): Promise<T> => ([{
      id: 'resource-2',
      resource_name: 'VehicleResource',
      inner_content: {
        VehicleId: 'V2',
        VehicleNumber: 'Ba 1 Ja 6666',
      },
    }] as T);

    await sendPaidReceiptSms({
      billingType: 'MEMBERSHIP',
      status: 'PAID',
      vehicleId: 'V2',
      vehicleNumber: 'Ba 1 Ja 6666',
      amount: 750,
      fallbackPhone: '9833333333',
      sanghBranch: 'Loadboard sthaniya',
    });

    assert.equal((sentBodies[0] as { receiver: string }).receiver, '9822222222');
    assert.equal((sentBodies[0] as { templateId: string }).templateId, 'PAID');
    assert.equal((sentBodies[1] as { receiver: string }).receiver, '9833333333');
  });

  it('resolves tenant-sangh (sanghBranch) from explicit input > request context tenantId > VehicleResource', async () => {
    const sentPayloads: Array<{ sanghBranch: string }> = [];
    apiClient.post = async <T>(_path: string, body?: unknown): Promise<T> => {
      sentPayloads.push(body as { sanghBranch: string });
      return { shoot_id: 's1', contacts: '9779800000000', message: 'ok', raw_response: 'SMS-SHOOT-ID/s1' } as T;
    };

    setApiRequestContext({ tenantId: 'Context Sangh Branch', branchId: 'Main Office Hetauda' });
    apiClient.get = async <T>(): Promise<T> => ([{
      id: 'res-1',
      resource_name: 'VehicleResource',
      sanghBranch: 'Resource Sangh Branch',
      inner_content: {
        VehicleId: 'V1',
        VehicleNumber: 'Na 1 Kha 1111',
        Owners: [{ Name: 'Owner', Phone: '9800000000', SanghBranch: 'Owner Sangh Branch' }],
      },
    }] as T);

    await sendPaidReceiptSms({
      billingType: 'MEMBERSHIP',
      status: 'PAID',
      vehicleId: 'V1',
      vehicleNumber: 'Na 1 Kha 1111',
      amount: 500,
    });
    assert.equal(sentPayloads[0]?.sanghBranch, 'Context Sangh Branch');

    clearApiRequestContext();
    await sendPaidReceiptSms({
      billingType: 'MEMBERSHIP',
      status: 'PAID',
      vehicleId: 'V1',
      vehicleNumber: 'Na 1 Kha 1111',
      amount: 500,
    });
    assert.equal(sentPayloads[1]?.sanghBranch, 'Resource Sangh Branch');
  });

  it('normalizes BS and AD expiry dates into YYYY-MM-DD BS format for expiryBs', () => {
    assert.equal(normalizeReceiptExpiryBs('2083-03-31'), '2083-03-31');
    assert.equal(normalizeReceiptExpiryBs('2083/03/31'), '2083-03-31');
    assert.equal(normalizeReceiptExpiryBs('२०८३-०३-३१'), '2083-03-31');
    assert.equal(normalizeReceiptExpiryBs('2026-07-15'), '2083-03-31');
    assert.equal(normalizeReceiptExpiryBs(''), '');
  });

  it('resolves active PAID templateId from SMS templates list with fallback to PAID', () => {
    assert.equal(resolvePaidSmsTemplateId(undefined), 'PAID');
    assert.equal(
      resolvePaidSmsTemplateId([
        { id: 'rem-1', name: 'Reminder', smsType: 'REMINDER', content: '...', active: true, raw: {} },
        { id: 'paid-inactive', name: 'Old Paid', smsType: 'PAID', content: '...', active: false, raw: {} },
        { id: 'paid-live', name: 'Test gariyeko', smsType: 'PAID', content: '...', active: true, raw: {} },
      ]),
      'paid-live',
    );
  });

  it('rejects unpaid, non-membership, missing phone, and failed/empty API responses', async () => {
    let requestCount = 0;
    apiClient.get = async <T>(): Promise<T> => {
      requestCount += 1;
      return [{
        id: 'resource-1',
        resource_name: 'VehicleResource',
        inner_content: {
          VehicleId: 'V1',
          VehicleNumber: 'Ba 1 Ja 5555',
          Owners: [{ Name: 'Owner', Phone: '9808572753', SanghBranch: 'Loadboard sthaniya' }],
        },
      }] as T;
    };
    apiClient.post = async <T>(): Promise<T> => {
      requestCount += 1;
      return { success: false, message: 'Template not found' } as T;
    };

    await assert.rejects(
      sendPaidReceiptSms({
        billingType: 'MEMBERSHIP',
        status: 'PENDING',
        vehicleId: 'V1',
        vehicleNumber: 'Ba 1 Ja 5555',
        amount: 500,
      }),
      /भुक्तानी भएको रसिद/,
    );
    await assert.rejects(
      sendPaidReceiptSms({
        billingType: 'GENERAL',
        status: 'PAID',
        vehicleId: 'V1',
        vehicleNumber: 'Ba 1 Ja 5555',
        amount: 500,
      }),
      /सवारी साधनको रसिदमा मात्र/,
    );
    assert.equal(requestCount, 0);

    await assert.rejects(
      sendPaidReceiptSms({
        billingType: 'MEMBERSHIP',
        status: 'PAID',
        vehicleId: 'V1',
        vehicleNumber: 'Ba 1 Ja 5555',
        amount: 500,
      }),
      /Template not found/,
    );

    apiClient.post = async <T>(): Promise<T> => ({} as T);
    await assert.rejects(
      sendPaidReceiptSms({
        billingType: 'MEMBERSHIP',
        status: 'PAID',
        vehicleId: 'V1',
        vehicleNumber: 'Ba 1 Ja 5555',
        amount: 500,
      }),
      /SMS पठाउन असफल भयो/,
    );
  });

  it('ReceiptList wires useTenantContext, resolvePaidSmsTemplateId, amount, and expiryBs into sendPaidReceiptSms', () => {
    const receiptListSource = readWorkspaceFile('features', 'receipts', 'components', 'ReceiptList.tsx');
    assert.ok(receiptListSource.includes('useTenantContext'));
    assert.ok(receiptListSource.includes('resolvePaidSmsTemplateId'));
    assert.ok(receiptListSource.includes('amount: fullReceipt.totalAmount'));
    assert.ok(receiptListSource.includes('expiryBs: fullReceipt.validUntil || fullReceipt.bill.content.periodEnd'));
    assert.ok(receiptListSource.includes('sanghBranch: sanghBranch || tenantId || undefined'));
  });
});
