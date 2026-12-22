import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReceiptRepairPayload,
  fetchReceipts,
  parseBillResource,
  recordReceiptPrint,
  cancelReceipt,
  correctReceipt,
  type ReceiptBillItem,
  type ReceiptCorrection,
} from '@/features/receipts/api/bill-resource.api';
import { hasRepairChanges } from '@/features/receipts/components/ReceiptActions';
import {
  formatBranchReceiptNumber,
  getReceiptBillIdSortValue,
  formatReceiptNumberWithFiscalYear,
} from '@/lib/receipts/receipt-number-display';
import { apiClient } from '@/lib/api/client';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type { SavedBill } from '@/features/billing/model/bill.types';

describe('4. Bill API, Receipts, and Numbering', () => {
  const originalGet = apiClient.get;
  const originalPut = apiClient.put;

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.put = originalPut;
  });

  describe('Branch Receipt Numbering (formatBranchReceiptNumber)', () => {
    test('formats valid branch code and receipt ID', () => {
      assert.equal(formatBranchReceiptNumber('KTM', '101'), 'KTM.101');
      assert.equal(formatBranchReceiptNumber('POK', String(505)), 'POK.505');
    });

    test('strips trailing dots from branch code', () => {
      assert.equal(formatBranchReceiptNumber('KTM...', '101'), 'KTM.101');
    });

    test('throws when branch code is missing or empty', () => {
      assert.throws(
        () => formatBranchReceiptNumber('', '101'),
        /Receipt number cannot be created without a branch code/,
      );
      assert.throws(
        () => formatBranchReceiptNumber('   ', '101'),
        /Receipt number cannot be created without a branch code/,
      );
      assert.throws(
        () => formatBranchReceiptNumber(null, '101'),
        /Receipt number cannot be created without a branch code/,
      );
    });

    test('throws when receipt ID is missing or empty', () => {
      assert.throws(
        () => formatBranchReceiptNumber('KTM', ''),
        /Receipt number cannot be created without a bill resource ID/,
      );
      assert.throws(
        () => formatBranchReceiptNumber('KTM', null),
        /Receipt number cannot be created without a bill resource ID/,
      );
    });

    test('formats receipt number with fiscal year suffix in Nepali digits', () => {
      assert.equal(formatReceiptNumberWithFiscalYear('KTM.101', '2081/82'), 'KTM.101 (२०८१/८२)');
      assert.equal(formatReceiptNumberWithFiscalYear('KTM.101', ''), 'KTM.101');
      assert.equal(formatReceiptNumberWithFiscalYear('', '2081/82'), '');
    });

    test('extracts numeric bill IDs for ascending and descending sorting', () => {
      assert.equal(getReceiptBillIdSortValue('130', 'KTM.130')?.toString(), '130');
      assert.equal(getReceiptBillIdSortValue('101', 'KTM.१।१०१')?.toString(), '101');
      assert.equal(getReceiptBillIdSortValue('', 'KTM.28')?.toString(), '28');
      assert.equal(getReceiptBillIdSortValue('', 'legacy-bill'), null);

      const ascending = ['2', '11', '99'].sort((left, right) =>
        (getReceiptBillIdSortValue(left, null) ?? BigInt(0)) < (getReceiptBillIdSortValue(right, null) ?? BigInt(0))
          ? -1
          : 1,
      );
      const descending = [...ascending].reverse();
      assert.deepEqual(ascending, ['2', '11', '99']);
      assert.deepEqual(descending, ['99', '11', '2']);
    });
  });

  describe('Receipt Parsing (parseBillResource)', () => {
    const validRawResource = {
      id: 'BILL-100',
      resource_name: 'BillResource',
      createdAt: '2026-05-15T10:00:00.000Z',
      inner_content: {
        billingType: 'MEMBERSHIP',
        vehicle: {
          id: 'V1',
          vehicleNumber: 'Ba 1 Ja 5555',
          vehicleType: 'Taxi',
          ownerName: 'Hari Prasad',
          phone: '9841000000',
          address: 'Kathmandu',
        },
        branch: {
          id: 'BR-1',
          name: 'Kathmandu Branch',
          BranchCode: 'KTM',
        },
        fiscalYear: 'FY-8182',
        billingDate: '2081-02-15',
        periodStart: '2081-02-01',
        periodEnd: '2081-02-30',
        items: [
          { feeHeadId: 'FH-1', title: 'Route Fee', billingEntityId: 'E1', amount: 1200, billingMonths: 2 },
        ],
        subtotal: 1200,
        discount: 100,
        total: 1100,
        paymentMethod: 'नगद',
      },
    };

    test('parses valid raw resource with numeric or string ID', () => {
      const record = parseBillResource(validRawResource);
      assert.equal(record.id, 'BILL-100');
      assert.equal(record.receiptNumber, 'KTM.BILL-100');
      assert.equal(record.vehicleNumber, 'Ba 1 Ja 5555');
      assert.equal(record.totalAmount, 1100);
      assert.equal(record.status, 'PAID');
      assert.equal(record.bill.content.items[0].billingMonths, 2);
    });

    test('preserves periodId, feeHeadId, billingPeriodType, fiscalYear, and remarks on parsed bill items', () => {
      const record = parseBillResource({
        ...validRawResource,
        inner_content: {
          ...validRawResource.inner_content,
          items: [
            {
              fee_head_id: 'FH-ANNUAL',
              title: 'सदस्यता नविकरण शूल्क',
              billing_entity_id: 'E1',
              billing_entity: 'Sangh',
              amount: 0,
              period_id: '2083/84',
              billing_period_type: 'YEAR',
              fiscal_year: '२०८३/२०८४',
              remarks: 'वार्षिक सदस्यता',
            },
            {
              feeHeadId: 'FH-HITKOSH',
              title: 'स दू हितकोष सहयोग',
              billingEntityId: 'E1',
              amount: 2000,
              periodId: '2083-10',
              billingPeriodType: 'MONTH',
              fiscalYear: '2083/84',
              remarks: 'मासिक किस्ता',
            },
          ],
        },
      });

      const [first, second] = record.bill.content.items as ReceiptBillItem[];
      assert.equal(first.feeHeadId, 'FH-ANNUAL');
      assert.equal(first.periodId, '2083/84');
      assert.equal(first.billingPeriodType, 'YEAR');
      assert.equal(first.fiscalYear, '2083/84');
      assert.equal(first.remarks, 'वार्षिक सदस्यता');
      assert.equal(first.note, 'वार्षिक सदस्यता');

      assert.equal(second.feeHeadId, 'FH-HITKOSH');
      assert.equal(second.periodId, '2083-10');
      assert.equal(second.billingPeriodType, 'MONTH');
      assert.equal(second.fiscalYear, '2083/84');
      assert.equal(second.remarks, 'मासिक किस्ता');
    });

    test('preserves the vehicle route on the receipt', () => {
      const record = parseBillResource({
        ...validRawResource,
        inner_content: {
          ...validRawResource.inner_content,
          vehicle: {
            ...validRawResource.inner_content.vehicle,
            route: 'Bagmati Province (P3), Kathmandu',
          },
        },
      });

      assert.equal(record.bill.content.vehicle.route, 'Bagmati Province (P3), Kathmandu');
    });

    test('preserves billing vehicleResourceId and cacheId from vehicle or top-level inner_content', () => {
      const fromVehicle = parseBillResource({
        ...validRawResource,
        inner_content: {
          ...validRawResource.inner_content,
          vehicle: {
            ...validRawResource.inner_content.vehicle,
            vehicleResourceId: 6490,
            cacheId: 6491,
          },
        },
      });
      assert.equal(fromVehicle.bill.content.vehicleResourceId, '6490');
      assert.equal(fromVehicle.bill.content.vehicle.vehicleResourceId, '6490');
      assert.equal(fromVehicle.bill.content.cacheId, '6491');
      assert.equal(fromVehicle.bill.content.vehicle.cacheId, '6491');

      const fromTopLevel = parseBillResource({
        ...validRawResource,
        inner_content: {
          ...validRawResource.inner_content,
          vehicle_resource_id: 'vr-700',
          cached_id: 'cache-701',
        },
      });
      assert.equal(fromTopLevel.bill.content.vehicleResourceId, 'vr-700');
      assert.equal(fromTopLevel.bill.content.vehicle.vehicleResourceId, 'vr-700');
      assert.equal(fromTopLevel.bill.content.cacheId, 'cache-701');
      assert.equal(fromTopLevel.bill.content.vehicle.cacheId, 'cache-701');
    });

    test('uses the billing SMS override as the receipt contact while preserving the TQMS owner phone', () => {
      const record = parseBillResource({
        ...validRawResource,
        inner_content: {
          ...validRawResource.inner_content,
          vehicle: {
            ...validRawResource.inner_content.vehicle,
            smsPhone: '9800000000',
          },
        },
      });

      assert.equal(record.customerPhone, '9800000000');
      assert.equal(record.bill.content.vehicle.phone, '9841000000');
      assert.equal(record.bill.content.vehicle.smsPhone, '9800000000');
    });

    test('throws if resource ID is missing', () => {
      const missingId = { ...validRawResource, id: undefined, resourceId: undefined };
      assert.throws(
        () => parseBillResource(missingId),
        /BillResource response is missing its resource ID/,
      );
    });

    test('throws if resource name is not BillResource', () => {
      const invalidName = { ...validRawResource, resource_name: 'OtherResource' };
      assert.throws(
        () => parseBillResource(invalidName),
        /Could not read receipt: expected BillResource, received OtherResource/,
      );
    });

    test('throws if inner_content is missing', () => {
      const noContent = { id: 'B1', resource_name: 'BillResource', inner_content: null };
      assert.throws(
        () => parseBillResource(noContent),
        /BillResource.inner_content is missing/,
      );
    });

    test('resolves fallback billing dates: billing_date, paymentDate, paidAt, createdAt', () => {
      const createWithDateKey = (dateKey: string, dateVal: string) => ({
        id: 'B2',
        resource_name: 'BillResource',
        inner_content: {
          vehicle: { vehicleNumber: '123' },
          branch: { id: 'B1', name: 'Branch', BranchCode: 'BR' },
          fiscalYear: 'FY1',
          items: [{ title: 'Fee', amount: 100 }],
          [dateKey]: dateVal,
        },
      });

      assert.equal(parseBillResource(createWithDateKey('billing_date', '2081-03-01')).billingDate, '2081-03-01');
      assert.equal(parseBillResource(createWithDateKey('paymentDate', '2081-03-02')).billingDate, '2081-03-02');
      assert.equal(parseBillResource(createWithDateKey('paidAt', '2081-03-03T00:00:00')).billingDate, '2081-03-03');
    });

    test('fails clearly if no usable billing date exists in content or timestamps', () => {
      const noDatePayload = {
        id: 'B99',
        resource_name: 'BillResource',
        inner_content: {
          vehicle: { vehicleNumber: '123' },
          branch: { id: 'B1', name: 'Branch', BranchCode: 'BR' },
          fiscalYear: 'FY1',
          items: [{ title: 'Fee', amount: 100 }],
        },
      };

      assert.throws(
        () => parseBillResource(noDatePayload),
        /billing date is missing from the bill and resource timestamps/,
      );
    });

    test('calculates printedCopyCount and tracks last printed date from auditHistory', () => {
      const payloadWithAudit = {
        ...validRawResource,
        inner_content: {
          ...validRawResource.inner_content,
          auditHistory: [
            { action: 'PRINTED', copyCount: 1, at: '2026-05-15T11:00:00Z' },
            { action: 'PRINTED', copyCount: 2, at: '2026-05-15T12:00:00Z' },
          ],
        },
      };

      const record = parseBillResource(payloadWithAudit);
      assert.equal(record.printedCopyCount, 3);
      assert.equal(record.lastPrintedAt, '2026-05-15T12:00:00Z');
    });
  });

  describe('Receipt Print Tracking (recordReceiptPrint)', () => {
    test('enforces copyCount between 1 and 5', async () => {
      await assert.rejects(
        () => recordReceiptPrint('B1', {}, null, 0),
        /प्रतिलिपि संख्या १ देखि ५ सम्म हुनुपर्छ।/,
      );
      await assert.rejects(
        () => recordReceiptPrint('B1', {}, null, 6),
        /प्रतिलिपि संख्या १ देखि ५ सम्म हुनुपर्छ।/,
      );
      await assert.rejects(
        () => recordReceiptPrint('B1', {}, null, 1.5),
        /प्रतिलिपि संख्या १ देखि ५ सम्म हुनुपर्छ।/,
      );
    });

    test('records print action with copyCount in auditHistory', async () => {
      let putPayloadInner: { auditHistory?: Array<{ action: string; copyCount: number }> } | undefined;
      apiClient.put = async <T>(_path: string, body?: unknown): Promise<T> => {
        const parsed = body as { inner_content?: typeof putPayloadInner };
        putPayloadInner = parsed?.inner_content;
        return undefined as unknown as T;
      };

      const content = {
        vehicle: { vehicleNumber: '123' },
        auditHistory: [{ action: 'OTHER' }],
      };

      const updated = await recordReceiptPrint('B1', content, null, 2);
      const audit = (updated as { auditHistory: Array<{ action: string; copyCount: number }> }).auditHistory;
      assert.equal(audit.length, 2);
      assert.equal(audit[1].action, 'PRINTED');
      assert.equal(audit[1].copyCount, 2);
      assert.ok(putPayloadInner);
      assert.equal(putPayloadInner?.auditHistory?.[1].copyCount, 2);
    });
  });

  describe('Receipt Cancellation (cancelReceipt)', () => {
    test('requires a non-empty cancellation reason', async () => {
      const receipt = {
        id: 'B1',
        bill: { content: {} as SavedBill['content'] } as SavedBill,
      } as ReceiptRecord;
      await assert.rejects(
        () => cancelReceipt(receipt, '   '),
        /रसिद रद्द गर्ने कारण लेख्नुहोस्।/,
      );
    });

    test('updates receipt status to CANCELLED and adds audit history entry', async () => {
      let putInner: { status: string; auditHistory: Array<{ action: string; reason: string }> } | undefined;
      apiClient.put = async <T>(_url: string, body?: unknown): Promise<T> => {
        const parsed = body as { inner_content: typeof putInner };
        putInner = parsed?.inner_content;
        return undefined as unknown as T;
      };

      const dummyBill: SavedBill = {
        id: 'B1',
        receiptNumber: 'BR.1',
        createdAt: '2026-10-31T00:00:00Z',
        content: {
          billingType: 'MEMBERSHIP',
          vehicle: { id: '1', vehicleNumber: '123', vehicleType: '', ownerName: '', phone: '', address: '' },
          branch: { id: '1', name: 'BR', BranchCode: 'BR', address: '', phone: '', contactPerson: '' },
          fiscalYear: 'FY1',
          fiscalYearName: '2081/82',
          billingDate: '2081-01-01',
          periodStart: '',
          periodEnd: '',
          billingMonths: 0,
          items: [],
          subtotal: 0,
          discount: 0,
          total: 0,
          paymentMethod: 'नगद',
          note: '',
        },
      };

      const receipt: ReceiptRecord = {
        id: 'B1',
        billingType: 'MEMBERSHIP',
        customerPhone: '',
        customerPanNumber: '',
        receiptNumber: 'BR.1',
        fiscalYear: '2081/82',
        vehicleNumber: '123',
        finalDigits: '123',
        customerName: 'Owner',
        organizationName: 'Org',
        billingDate: '2081-01-01',
        paymentDate: '2081-01-01',
        validUntil: '',
        paymentMethod: 'नगद',
        status: 'PAID',
        totalAmount: 100,
        branchName: 'BR',
        userName: 'user',
        bill: dummyBill,
        resourceContent: {
          status: 'PAID',
          vehicle: { vehicleNumber: '123' },
          auditHistory: [],
        },
        externalContent: null,
        printedCopyCount: 0,
      };

      await cancelReceipt(receipt, 'Double entry mistake');
      assert.ok(putInner);
      assert.equal(putInner?.status, 'CANCELLED');
      const lastAudit = putInner?.auditHistory.at(-1);
      assert.equal(lastAudit?.action, 'CANCELLED');
      assert.equal(lastAudit?.reason, 'Double entry mistake');
    });
  });

  describe('Receipt Correction (correctReceipt)', () => {
    const dummyBill: SavedBill = {
      id: 'B10',
      receiptNumber: 'BR.10',
      createdAt: '2026-10-31T00:00:00Z',
      content: {
        billingType: 'MEMBERSHIP',
        vehicle: { id: 'V1', vehicleNumber: 'Ba 1 Ja 9999', vehicleType: 'Taxi', ownerName: 'Deepak Thapa', phone: '980', address: 'Ktm' },
        branch: { id: '1', name: 'BR', BranchCode: 'BR', address: '', phone: '', contactPerson: '' },
        fiscalYear: 'FY1',
        fiscalYearName: '2081/82',
        billingDate: '2081-04-01',
        periodStart: '2081-04-01',
        periodEnd: '2081-04-30',
        billingMonths: 1,
        items: [{ title: 'Dues', amount: 500, feeHeadId: '1', billingEntityId: '1', billingEntity: 'E', ruleId: null }],
        subtotal: 500,
        discount: 50,
        total: 450,
        paymentMethod: 'नगद',
        note: '',
      },
    };

    const baseReceipt: ReceiptRecord = {
      id: 'B10',
      billingType: 'MEMBERSHIP',
      customerPhone: '980',
      customerPanNumber: '',
      receiptNumber: 'BR.10',
      fiscalYear: '2081/82',
      vehicleNumber: 'Ba 1 Ja 9999',
      finalDigits: '9999',
      customerName: 'Deepak Thapa',
      organizationName: 'Org',
      billingDate: '2081-04-01',
      paymentDate: '2081-04-01',
      validUntil: '2081-04-30',
      paymentMethod: 'नगद',
      status: 'PAID',
      totalAmount: 450,
      branchName: 'BR',
      userName: 'user',
      bill: dummyBill,
      resourceContent: {
        vehicle: { vehicleNumber: 'Ba 1 Ja 9999', ownerName: 'Deepak Thapa' },
        discount: 50,
        auditHistory: [],
      },
      externalContent: null,
      printedCopyCount: 0,
    };

    test('validates required repair fields, dates, items, and requires at least one change', async () => {
      const baseCorrection: ReceiptCorrection = {
        billingDate: '2081-04-01',
        periodStart: '2081-04-01',
        periodEnd: '2081-04-30',
        paymentMethod: 'नगद',
        items: [{ title: 'Dues', amount: 500, feeHeadId: '1', billingEntityId: '1', billingEntity: 'E', ruleId: null }],
        note: '',
      };

      await assert.rejects(
        () => correctReceipt(baseReceipt, baseCorrection, ''),
        /सुधार गर्ने कारण अनिवार्य छ।/,
      );

      await assert.rejects(
        () => correctReceipt(baseReceipt, baseCorrection, '   '),
        /सुधार गर्ने कारण अनिवार्य छ।/,
      );

      await assert.rejects(
        () => correctReceipt(baseReceipt, baseCorrection, 'भुक्तानी मिति गलत थियो'),
        /सुधार गर्न कम्तीमा एउटा विवरण परिवर्तन गर्नुहोस्।/,
      );

      await assert.rejects(
        () => correctReceipt(baseReceipt, { ...baseCorrection, billingDate: '' }, 'भुक्तानी मिति गलत थियो'),
        /भुक्तानी विधि र आवश्यक मितिहरू आवश्यक छन्।/,
      );

      await assert.rejects(
        () => correctReceipt(baseReceipt, { ...baseCorrection, periodEnd: '' }, 'अवधि सच्याएको'),
        /भुक्तानी विधि र आवश्यक मितिहरू आवश्यक छन्।/,
      );

      await assert.rejects(
        () => correctReceipt(baseReceipt, { ...baseCorrection, periodStart: '2081-05-01', periodEnd: '2081-04-01' }, 'अवधि सच्याएको'),
        /सेवा सुरु मिति समाप्ति मितिभन्दा पछि हुन मिल्दैन।/,
      );

      await assert.rejects(
        () => correctReceipt(baseReceipt, { ...baseCorrection, items: [] }, 'शीर्षक सच्याएको'),
        /कम्तीमा एउटा शुल्क शीर्षक आवश्यक छ।/,
      );

      await assert.rejects(
        () => correctReceipt(baseReceipt, { ...baseCorrection, items: [{ ...baseCorrection.items[0], amount: -10 }] }, 'रकम सच्याएको'),
        /शुल्क शीर्षक र मान्य रकम आवश्यक छन्।/,
      );
    });

    test('includes note when changed and requires compulsory reason in buildReceiptRepairPayload and hasRepairChanges', () => {
      const original: ReceiptCorrection = {
        billingDate: '2081-04-01',
        periodStart: '2081-04-01',
        periodEnd: '2081-04-30',
        paymentMethod: 'नगद',
        items: [{ title: 'Dues', amount: 500, feeHeadId: '1', billingEntityId: '1', billingEntity: 'E', ruleId: null }],
        note: '',
      };

      assert.equal(hasRepairChanges(original, original), false);
      assert.equal(hasRepairChanges({ ...original, note: '   ' }, original), false);
      assert.equal(hasRepairChanges({ ...original, note: 'बा.प्र०१।००६ख १९०२ बाट नं परिवर्तन भएको ।' }, original), true);

      const notePayload = buildReceiptRepairPayload(
        baseReceipt,
        { ...original, note: '  टिप्पणी थपियो  ' },
        '  कैफियत सच्याइएको  ',
      );
      assert.deepEqual(notePayload, {
        note: 'टिप्पणी थपियो',
        reason: 'कैफियत सच्याइएको',
      });

      const receiptWithNote: ReceiptRecord = {
        ...baseReceipt,
        bill: {
          ...baseReceipt.bill,
          content: { ...baseReceipt.bill.content, note: 'पुरानो टिप्पणी' },
        },
      };
      assert.throws(
        () => buildReceiptRepairPayload(
          receiptWithNote,
          { ...original, note: undefined },
          'कारण',
        ),
        /सुधार गर्न कम्तीमा एउटा विवरण परिवर्तन गर्नुहोस्।/,
      );
      assert.deepEqual(
        buildReceiptRepairPayload(receiptWithNote, { ...original, note: '' }, 'टिप्पणी हटाइयो'),
        { note: '', reason: 'टिप्पणी हटाइयो' },
      );
    });

    test('sends changed fields, note, reason, and edited शुल्क शीर्षक amounts to PUT bills/repair/{id}', async () => {
      let calledPath = '';
      let sentBody: Record<string, unknown> | undefined;

      apiClient.put = async <T>(url: string, body?: unknown): Promise<T> => {
        calledPath = url;
        sentBody = body as Record<string, unknown>;
        return {
          success: true,
          billId: 10,
          archivedBillId: 99,
          changedFields: ['paymentMethod', 'billingDate', 'periodEnd', 'items', 'note'],
          bill: [],
          archivedBill: [],
        } as unknown as T;
      };

      const correction: ReceiptCorrection = {
        billingDate: '2026-12-13',
        periodStart: '2026-11-01',
        periodEnd: '2027-02-10',
        paymentMethod: 'eSewa',
        items: [
          {
            title: 'Updated Fee',
            amount: 2000,
            feeHeadId: '1',
            billingEntityId: '1',
            billingEntity: 'E',
            ruleId: null,
            periodId: '2083-10',
            billingPeriodType: 'MONTH',
            fiscalYear: '2083/84',
            remarks: 'संशोधित',
          } as ReceiptBillItem,
        ],
        note: 'नयाँ टिप्पणी',
      };

      const response = await correctReceipt(baseReceipt, correction, 'रकम तथा टिप्पणी सुधार');
      assert.equal(calledPath, 'bills/repair/B10');
      assert.deepEqual(sentBody, {
        paymentMethod: 'eSewa',
        billingDate: '2026-12-13',
        periodEnd: '2027-02-10',
        note: 'नयाँ टिप्पणी',
        reason: 'रकम तथा टिप्पणी सुधार',
        items: [
          {
            title: 'Updated Fee',
            amount: 2000,
            feeHeadId: '1',
            billingEntityId: '1',
            billingEntity: 'E',
            periodId: '2083-10',
            billingPeriodType: 'MONTH',
            fiscalYear: '2083/84',
            remarks: 'संशोधित',
          },
        ],
      });
      assert.equal(response.success, true);
      assert.equal(response.archivedBillId, 99);
      assert.deepEqual(response.changedFields, ['paymentMethod', 'billingDate', 'periodEnd', 'items', 'note']);
    });

    test('repairs GENERAL receipts without requiring periodEnd when only paymentMethod or item amount changed', async () => {
      let sentBody: Record<string, unknown> | undefined;
      apiClient.put = async <T>(_url: string, body?: unknown): Promise<T> => {
        sentBody = body as Record<string, unknown>;
        return {
          success: true,
          billId: 11,
          archivedBillId: 100,
        } as unknown as T;
      };

      const generalReceipt: ReceiptRecord = {
        ...baseReceipt,
        id: '11',
        billingType: 'GENERAL',
        validUntil: '',
        bill: {
          ...baseReceipt.bill,
          id: '11',
          content: {
            ...baseReceipt.bill.content,
            billingType: 'GENERAL',
            billingDate: '2026-12-10',
            periodStart: '',
            periodEnd: '',
            items: [{ feeHeadId: '', title: 'General Service', billingEntityId: '1', billingEntity: 'E', ruleId: null, amount: 500 }],
          },
        },
      };

      const response = await correctReceipt(generalReceipt, {
        billingDate: '2026-12-10',
        periodEnd: '',
        paymentMethod: 'नगद',
        items: [{ feeHeadId: '', title: 'General Service', billingEntityId: '1', billingEntity: 'E', ruleId: null, amount: 1250 }],
      }, 'रकम सुधार');

      assert.deepEqual(sentBody, {
        reason: 'रकम सुधार',
        items: [
          {
            title: 'General Service',
            amount: 1250,
            billingEntityId: '1',
            billingEntity: 'E',
          },
        ],
      });
      assert.deepEqual(response.changedFields, ['items']);
    });

    test('supports editing and clearing टिप्पणी (note) as a note-only receipt repair', async () => {
      let sentBody: Record<string, unknown> | undefined;
      apiClient.put = async <T>(_url: string, body?: unknown): Promise<T> => {
        sentBody = body as Record<string, unknown>;
        return {
          success: true,
          billId: 'B10',
        } as unknown as T;
      };

      const addNoteResponse = await correctReceipt(
        baseReceipt,
        {
          billingDate: '2081-04-01',
          periodStart: '2081-04-01',
          periodEnd: '2081-04-30',
          paymentMethod: 'नगद',
          items: [{ title: 'Dues', amount: 500, feeHeadId: '1', billingEntityId: '1', billingEntity: 'E', ruleId: null }],
          note: '  नयाँ टिप्पणी  ',
        },
        'टिप्पणी थपिएको',
      );
      assert.deepEqual(sentBody, {
        note: 'नयाँ टिप्पणी',
        reason: 'टिप्पणी थपिएको',
      });
      assert.deepEqual(addNoteResponse.changedFields, ['note']);

      const receiptWithNote: ReceiptRecord = {
        ...baseReceipt,
        bill: {
          ...baseReceipt.bill,
          content: {
            ...baseReceipt.bill.content,
            note: 'पुरानो टिप्पणी',
          },
        },
      };
      const clearNoteResponse = await correctReceipt(
        receiptWithNote,
        {
          billingDate: '2081-04-01',
          periodStart: '2081-04-01',
          periodEnd: '2081-04-30',
          paymentMethod: 'नगद',
          items: [{ title: 'Dues', amount: 500, feeHeadId: '1', billingEntityId: '1', billingEntity: 'E', ruleId: null }],
          note: '   ',
        },
        'टिप्पणी हटाइएको',
      );
      assert.deepEqual(sentBody, {
        note: '',
        reason: 'टिप्पणी हटाइएको',
      });
      assert.deepEqual(clearNoteResponse.changedFields, ['note']);
    });

    test('detects repaired receipts from auditHistory, bills/list metadata, and local overlay', () => {
      const { normalizeBillsListPayload } = require('@/features/receipts/api/bills-list.api') as typeof import('@/features/receipts/api/bills-list.api');
      const { applyRepairedReceiptOverlay } = require('@/features/receipts/utils/repaired-receipts-store') as typeof import('@/features/receipts/utils/repaired-receipts-store');

      const repairedFromResource = parseBillResource({
        id: 22,
        resource_name: 'BillResource',
        createdAt: '2026-12-10T10:00:00Z',
        inner_content: {
          billingType: 'MEMBERSHIP',
          vehicle: { id: '201', vehicleNumber: 'BA-1-JA-2020', vehicleType: 'Taxi', ownerName: 'Ram', phone: '9800000000', address: 'Ktm' },
          branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN', address: '', phone: '', contactPerson: '' },
          fiscalYear: '2083/84',
          billingDate: '2026-12-10',
          periodStart: '2026-12-10',
          periodEnd: '2027-01-10',
          items: [{ feeHeadId: '1', title: 'Fee', billingEntityId: '1', billingEntity: 'E', ruleId: null, amount: 500 }],
          subtotal: 500,
          discount: 0,
          total: 500,
          paymentMethod: 'नगद',
          status: 'PAID',
          auditHistory: [{ action: 'REPAIRED', reason: 'रकम गलत थियो', at: '2026-12-11T05:00:00Z' }],
        },
      });
      assert.equal(repairedFromResource.isRepaired, true);
      assert.deepEqual(repairedFromResource.lastCorrection, {
        reason: 'रकम गलत थियो',
        at: '2026-12-11T05:00:00Z',
      });

      const listPage = normalizeBillsListPayload({
        rows: [
          {
            id: '31',
            receiptNumber: 'MAIN.31',
            billingType: 'MEMBERSHIP',
            vehicleNumber: 'NA-1-KHA-3131',
            customerName: 'Sita',
            fiscalYear: '2083/84',
            branchName: 'Main Branch',
            billingDate: '2026-12-10',
            validUntil: '2027-01-10',
            paymentMethod: 'नगद',
            status: 'PAID',
            totalAmount: 1000,
            isRepaired: true,
            repairReason: 'मिति सच्याएको',
            repairedAt: '2026-12-12T06:00:00Z',
          },
          {
            id: '32',
            receiptNumber: 'MAIN.32',
            billingType: 'MEMBERSHIP',
            vehicleNumber: 'NA-1-KHA-3232',
            customerName: 'Hari',
            fiscalYear: '2083/84',
            branchName: 'Main Branch',
            billingDate: '2026-12-10',
            validUntil: '2027-01-10',
            paymentMethod: 'नगद',
            status: 'PAID',
            totalAmount: 1200,
          },
        ],
        total: 2,
        page: 1,
        pageSize: 50,
      });
      assert.ok(listPage);
      assert.equal(listPage.rows[0]?.isRepaired, true);
      assert.deepEqual(listPage.rows[0]?.lastCorrection, {
        reason: 'मिति सच्याएको',
        at: '2026-12-12T06:00:00Z',
      });
      assert.equal(listPage.rows[1]?.isRepaired, undefined);

      const overlaid = applyRepairedReceiptOverlay(listPage.rows, {
        '32': { reason: 'भुक्तानी विधि सच्याएको', at: '2026-12-13T07:00:00Z' },
      });
      assert.equal(overlaid[0]?.lastCorrection?.reason, 'मिति सच्याएको');
      assert.equal(overlaid[1]?.isRepaired, true);
      assert.deepEqual(overlaid[1]?.lastCorrection, {
        reason: 'भुक्तानी विधि सच्याएको',
        at: '2026-12-13T07:00:00Z',
      });
    });
  });

  describe('String fiscalYear & Legacy UUID resolution', () => {
    test('parseBillResource parses BillResource with string fiscalYear and omitted fiscalYearId', () => {
      const record = parseBillResource({
        id: 18,
        resource_name: 'BillResource',
        createdAt: '2026-01-15T10:00:00Z',
        inner_content: {
          billingType: 'MEMBERSHIP',
          vehicle: {
            id: '201',
            vehicleNumber: 'Ba 1 Ja 1818',
            vehicleType: 'Taxi',
            ownerName: 'Sita Sharma',
            phone: '9841000018',
            address: 'Kathmandu',
          },
          branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
          fiscalYear: '2082/83',
          billingDate: '2082-10-01',
          items: [{ feeHeadId: '3', title: 'वार्षिक शुल्क', billingEntityId: '1', billingEntity: 'Main', ruleId: '5', amount: 500 }],
          subtotal: 500,
          discount: 0,
          total: 500,
          paymentMethod: 'नगद',
        },
      });

      assert.equal(record.id, '18');
      assert.equal(record.fiscalYear, '2082/83');
      assert.equal(record.bill.content.fiscalYear, '2082/83');
      assert.equal(record.bill.content.fiscalYearName, '2082/83');

      const nepaliDigitsRecord = parseBillResource({
        id: 19,
        resource_name: 'BillResource',
        createdAt: '2026-01-15T10:00:00Z',
        inner_content: {
          vehicle: { vehicleNumber: 'Ba 1 Ja 1919' },
          branch: { id: '1', name: 'Main Branch', BranchCode: 'MAIN' },
          fiscalYear: '२०८२/८३',
          billingDate: '2082-10-01',
          items: [{ title: 'Fee', amount: 100 }],
        },
      });
      assert.equal(nepaliDigitsRecord.fiscalYear, '2082/83');
      assert.equal(nepaliDigitsRecord.bill.content.fiscalYear, '2082/83');
      assert.equal(nepaliDigitsRecord.bill.content.fiscalYearName, '2082/83');
    });

    test('fetchReceipts resolves string fiscalYear and legacy UUID fiscalYearId via SettingResource or billingDate', async () => {
      const bills = [
        {
          id: 18,
          resource_name: 'BillResource',
          createdAt: '2026-01-15T10:00:00Z',
          inner_content: {
            vehicle: { id: '201', vehicleNumber: 'Ba 1 Ja 1818', ownerName: 'Owner 18' },
            branch: { id: '1', name: 'Main', BranchCode: 'MAIN' },
            fiscalYear: '2082/83',
            billingDate: '2082-10-01',
            items: [{ title: 'Fee', amount: 100 }],
          },
        },
        {
          id: 19,
          resource_name: 'BillResource',
          createdAt: '2026-02-10T10:00:00Z',
          inner_content: {
            vehicle: { id: '202', vehicleNumber: 'Ba 1 Ja 1919', ownerName: 'Owner 19' },
            branch: { id: '1', name: 'Main', BranchCode: 'MAIN' },
            fiscalYearId: '15f21721-50e8-41af-9596-9d8cdb8d6a16',
            billingDate: '2026-02-10',
            items: [{ title: 'Fee', amount: 200 }],
          },
        },
      ];

      apiClient.get = async <T>(path: string): Promise<T> => {
        if (path.includes('BillResource')) return bills as T;
        if (path.includes('SettingResource')) {
          return [{
            id: 1,
            resource_name: 'SettingResource',
            inner_content: {
              schemaVersion: 1,
              integrations: { tqms: { SanghBranch: 'Loadboard sthaniya' } },
              fiscalYear: { selector: { yearsBack: 4, yearsForward: 1, archivedYears: [] } },
            },
          }] as T;
        }
        throw new Error(`Unexpected GET ${path}`);
      };

      const receipts = await fetchReceipts();
      assert.equal(receipts.length, 2);
      assert.equal(receipts[0].fiscalYear, '2082/83');
      assert.equal(receipts[0].bill.content.fiscalYear, '2082/83');
      assert.equal(receipts[0].bill.content.fiscalYearName, '2082/83');

      // UUID falls back to billingDate (2026-02-10 -> Magh 2082 -> 2082/83)
      assert.equal(receipts[1].fiscalYear, '2082/83');
      assert.equal(receipts[1].bill.content.fiscalYear, '2082/83');
      assert.equal(receipts[1].bill.content.fiscalYearName, '2082/83');
    });
  });
});
