import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';

import { VehicleSummary } from '@/features/billing/components/vehicle-summary/VehicleSummary';
import type { BillingVehicle } from '@/features/billing/model/types';
import {
  parseTqmsVehicleDetailsResponse,
  parseTqmsVehicleDocumentsResponse,
} from '@/features/billing/schemas/tqms-vehicle-details.schema';
import { getTqmsVehicleDetails } from '@/features/vehicle/tqms/api/tqms-vehicle-details.api';
import {
  formatTqmsDateToBs,
  formatTqmsPeriodToBs,
  mergeTqmsVehicleDetailsWithDocuments,
  parseTqmsDateToGregorian,
  resolveCanonicalBsDate,
  toCanonicalBsDate,
} from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
import { billingKeys } from '@/lib/query/query-keys';
import { createQueryClient } from '@/lib/query/query-client';
import { TQMS_BASE_URL } from '@/lib/config/tqms';
import { apiClient } from '@/lib/api/client';
import {
  assertContainsText,
  assertExcludesText,
  renderComponentHtml,
} from '@/tests/helpers/ui-test-utils';

const SAMPLE_VEHICLE_DETAILS_PAYLOAD = {
  Code: 200,
  Message: 'Success',
  Data: {
    VehicleId: 36113,
    VehicleNumber: 'Province-6-08-743-PHA-1846',
    NormalizedVehicleNumber: 'Province-6-08-743-PHA-1846',
    VehicleType: 'Container 10 Wheeler 17 Ton',
    Model: '4774343',
    EngineNumber: '73474',
    ChassisNumber: '478478',
    Registration: {
      Registered: {
        Bs: null,
        Ad: '2026-11-27',
      },
      Status: 'ACTIVE',
    },
    Compliance: {
      Insurance: {
        Company: 'naya insurance',
        PolicyNumber: '676776',
        PolicyType: 'tqms insurence',
        StartBs: null,
        StartAd: '2026-11-17',
        ExpiryBs: null,
        ExpiryAd: '2026-12-15',
      },
      CheckPass: {
        ExpiryBs: null,
        ExpiryAd: '2026-11-28',
      },
      RoutePermit: {
        Route: 'tttytytyty',
        ExpiryBs: null,
        ExpiryAd: '2026-11-28',
      },
    },
    Owners: [
      {
        Name: 'sushant Khadka',
        Phone: '9878333025',
        Address: 'Sindhupalchok, Bagmati, dfgfdg',
        CitizenshipNumber: null,
        SanghBranch: 'Loadboard sthaniya',
        VerificationStatus: false,
        IsIndividual: true,
        OwnerId: 15698,
        IsSanchalak: true,
        IsSawariDhani: true,
      },
    ],
    LinkedDrivers: [],
    Metadata: {
      LastSyncedAt: '2026-11-28T14:43:48.5348377',
      SourceSystem: 'TQMS',
    },
  },
};

const SAMPLE_VEHICLE_DOCUMENTS_PAYLOAD = {
  Code: 200,
  Message: 'Success',
  Data: {
    Data: [
      {
        DocumentId: '29362',
        Type: 'BLUEBOOK',
        Issued: { Bs: null, Ad: '2026-11-17' },
        Expires: { Bs: null, Ad: '2026-12-15' },
        DownloadUrl: 'https://testapi.lodbod.com/media/images/088260e2694cdaca5aa8c2dcc32aaab8.png',
        Checksum: null,
      },
      {
        DocumentId: '33748',
        Type: 'INSURANCE_POLICY',
        Issued: { Bs: null, Ad: '2026-11-17' },
        Expires: { Bs: null, Ad: '2026-12-15' },
        DownloadUrl: 'https://testapi.lodbod.com/media/images/016d97edd279035d27dada9b9f8db953.png',
        Checksum: null,
      },
      {
        DocumentId: '31692',
        Type: 'ROUTE_PERMIT',
        Issued: { Bs: null, Ad: null },
        Expires: { Bs: null, Ad: null },
        DownloadUrl: 'https://testapi.lodbod.com/media/images/9abf8d3bf2f2eb5e411efdfeb2d9dec5.png',
        Checksum: null,
      },
      {
        DocumentId: '30534',
        Type: 'CHECK_PASS',
        Issued: { Bs: null, Ad: '2026-11-27' },
        Expires: { Bs: null, Ad: '2026-11-28' },
        DownloadUrl: 'https://testapi.lodbod.com/media/images/c13ed3acb90ff8ea51046a657f1b598b.png',
        Checksum: null,
      },
    ],
  },
};

describe('TQMS vehicle details & documents BS conversion', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('converts AD dates to BS reliably and handles already-BS, Nepali digits, and invalid dates', () => {
    assert.equal(toCanonicalBsDate('2026-11-17'), '2083-08-01');
    assert.equal(toCanonicalBsDate('2026-11-27'), '2083-08-11');
    assert.equal(toCanonicalBsDate('2026-11-28'), '2083-08-12');
    assert.equal(toCanonicalBsDate('2026-12-15'), '2083-08-29');

    assert.equal(toCanonicalBsDate('2083-08-12'), '2083-08-12');
    assert.equal(toCanonicalBsDate('२०८३/०८/१२'), '2083-08-12');
    assert.equal(toCanonicalBsDate('2026-11-28T14:43:48.534Z'), '2083-08-12');
    assert.equal(resolveCanonicalBsDate('2026-11-28', null), '2083-08-12');

    // Invalid calendar / garbage dates return empty safely
    assert.equal(toCanonicalBsDate('2026-02-30'), '');
    assert.equal(toCanonicalBsDate('not-a-date'), '');
    assert.equal(toCanonicalBsDate(null), '');

    assert.equal(formatTqmsDateToBs(null, '2026-11-28'), '२०८३/०८/१२');
    assert.equal(
      formatTqmsPeriodToBs(null, '2026-11-17', null, '2026-12-15', { style: 'slash' }),
      '२०८३/०८/०१ / २०८३/०८/२९',
    );
    assert.equal(
      formatTqmsPeriodToBs(null, null, null, '2026-11-28', { style: 'slash' }),
      '- / २०८३/०८/१२',
    );
    assert.equal(
      formatTqmsPeriodToBs(null, null, null, null, { style: 'slash' }),
      '- / -',
    );
  });

  it('merges TQMS vehicle_details and vehicle_documents and enriches all compliance dates in BS', () => {
    const parsedDetails = parseTqmsVehicleDetailsResponse(SAMPLE_VEHICLE_DETAILS_PAYLOAD);
    const parsedDocs = parseTqmsVehicleDocumentsResponse(SAMPLE_VEHICLE_DOCUMENTS_PAYLOAD);
    const merged = mergeTqmsVehicleDetailsWithDocuments(parsedDetails, parsedDocs);

    assert.equal(parsedDocs.length, 4);
    assert.equal(merged.Registration?.Registered?.Bs, '2083-08-11');

    // Insurance (Start/Expiry converted from AD)
    assert.equal(merged.Compliance?.Insurance?.StartBs, '2083-08-01');
    assert.equal(merged.Compliance?.Insurance?.ExpiryBs, '2083-08-29');
    assert.equal(
      merged.Compliance?.Insurance?.DownloadUrl,
      'https://testapi.lodbod.com/media/images/016d97edd279035d27dada9b9f8db953.png',
    );

    // CheckPass (missing Start filled from CHECK_PASS document Issued)
    assert.equal(merged.Compliance?.CheckPass?.StartBs, '2083-08-11');
    assert.equal(merged.Compliance?.CheckPass?.ExpiryBs, '2083-08-12');

    // RoutePermit (Expiry from vehicle_details retained cleanly; null dates in doc do not overwrite)
    assert.equal(merged.Compliance?.RoutePermit?.ExpiryBs, '2083-08-12');
    assert.equal(
      merged.Compliance?.RoutePermit?.DownloadUrl,
      'https://testapi.lodbod.com/media/images/9abf8d3bf2f2eb5e411efdfeb2d9dec5.png',
    );

    // Bluebook (absent from vehicle_details, populated completely from BLUEBOOK document)
    assert.equal(merged.Compliance?.Bluebook?.StartBs, '2083-08-01');
    assert.equal(merged.Compliance?.Bluebook?.ExpiryBs, '2083-08-29');
    assert.equal(
      merged.Compliance?.Bluebook?.DownloadUrl,
      'https://testapi.lodbod.com/media/images/088260e2694cdaca5aa8c2dcc32aaab8.png',
    );
  });

  it('picks latest document when multiple documents of the same type exist and handles documents API failures', async () => {
    const mergedMulti = mergeTqmsVehicleDetailsWithDocuments(
      parseTqmsVehicleDetailsResponse(SAMPLE_VEHICLE_DETAILS_PAYLOAD),
      [
        {
          DocumentId: 'old',
          Type: 'BLUEBOOK',
          Issued: { Bs: null, Ad: '2025-11-17' },
          Expires: { Bs: null, Ad: '2026-01-15' },
          DownloadUrl: 'https://example.com/old.png',
        },
        {
          DocumentId: 'new',
          Type: 'BLUEBOOK',
          Issued: { Bs: null, Ad: '2026-11-17' },
          Expires: { Bs: null, Ad: '2026-12-15' },
          DownloadUrl: 'https://example.com/new.png',
        },
      ],
    );
    assert.equal(mergedMulti.Compliance?.Bluebook?.ExpiryBs, '2083-08-29');
    assert.equal(mergedMulti.Compliance?.Bluebook?.DownloadUrl, 'https://example.com/new.png');

    mock.method(apiClient, 'get', async (url: string) => {
      if (url.startsWith('tqms/vehicle_details/')) {
        return SAMPLE_VEHICLE_DETAILS_PAYLOAD;
      }
      if (url.startsWith('tqms/vehicle_documents/')) {
        throw new Error('404 Not Found');
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const fallbackDetails = await getTqmsVehicleDetails('Province-6-08-743-PHA-1846');
    assert.equal(fallbackDetails.Compliance?.Insurance?.StartBs, '2083-08-01');
    assert.equal(fallbackDetails.Compliance?.CheckPass?.ExpiryBs, '2083-08-12');
    assert.deepEqual(fallbackDetails.Documents, []);
  });

  it('renders VehicleSummary with only BS dates (and Bluebook period + link) and never raw AD dates', () => {
    const merged = mergeTqmsVehicleDetailsWithDocuments(
      parseTqmsVehicleDetailsResponse(SAMPLE_VEHICLE_DETAILS_PAYLOAD),
      parseTqmsVehicleDocumentsResponse(SAMPLE_VEHICLE_DOCUMENTS_PAYLOAD),
    );
    const queryClient = createQueryClient();
    queryClient.setQueryData(billingKeys.tqmsVehicleDetails('Province-6-08-743-PHA-1846'), merged);

    const vehicle: BillingVehicle = {
      id: '36113',
      tqmsVehicleId: '36113',
      tqmsVehicleTypeId: 'container-10w',
      vehicleNumber: 'Province-6-08-743-PHA-1846',
      vehicleType: 'Container 10 Wheeler 17 Ton',
      ownerName: 'sushant Khadka',
      phone: '9878333025',
      smsPhone: '9878333025',
      ownerAddress: 'Sindhupalchok, Bagmati, dfgfdg',
      branch: 'Loadboard sthaniya',
      fiscalYear: '2083/84',
      billingDate: '2026-11-28',
      periodStart: '2026-11-28',
      periodEnd: '2026-12-28',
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
        { client: queryClient },
        createElement(VehicleSummary, { vehicle }),
      ),
    );

    assertContainsText(html, 'naya insurance');
    assertContainsText(html, '२०८३/०८/०१ - २०८३/०८/२९');
    assertContainsText(html, 'tttytytyty');
    assertContainsText(html, '२०८३/०८/१२');
    assertContainsText(html, '२०८३/०८/११ - २०८३/०८/१२');
    assertContainsText(html, 'https://testapi.lodbod.com/media/images/088260e2694cdaca5aa8c2dcc32aaab8.png');
    assertExcludesText(html, '2026-');

    const detailsWithoutBluebookUrl = mergeTqmsVehicleDetailsWithDocuments(
      parseTqmsVehicleDetailsResponse(SAMPLE_VEHICLE_DETAILS_PAYLOAD),
      parseTqmsVehicleDocumentsResponse({ Code: 200, Data: [] }),
    );
    const fallbackQueryClient = createQueryClient();
    fallbackQueryClient.setQueryData(
      billingKeys.tqmsVehicleDetails('Province-6-08-743-PHA-1846'),
      detailsWithoutBluebookUrl,
    );
    const fallbackHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: fallbackQueryClient },
        createElement(VehicleSummary, { vehicle }),
      ),
    );
    if (TQMS_BASE_URL) {
      assertContainsText(fallbackHtml, '/admin/vehicle/view/36113#bluebookdetails');
    }
    const fs = require('node:fs') as typeof import('node:fs');
    const path = require('node:path') as typeof import('node:path');
    const vehicleSummarySource = fs.readFileSync(
      path.join(process.cwd(), 'features', 'billing', 'components', 'vehicle-summary', 'VehicleSummary.tsx'),
      'utf8',
    );
    assert.ok(
      vehicleSummarySource.includes('href={bluebook?.DownloadUrl || (vehicleDetailsUrl ? `${vehicleDetailsUrl}#bluebookdetails` : undefined)}'),
    );
  });

  it('supports inconsistent M/D/YYYY and D/M/YYYY AD dates alongside YYYY-MM-DD in vehicle_documents and VehicleSummary', () => {
    assert.equal(toCanonicalBsDate('2/18/2026 '), toCanonicalBsDate('2026-02-18'));
    assert.equal(toCanonicalBsDate('3/11/2026 '), toCanonicalBsDate('2026-03-11'));
    assert.equal(toCanonicalBsDate('18/02/2026'), toCanonicalBsDate('2026-02-18'));
    assert.equal(toCanonicalBsDate('2/30/2026'), '');
    assert.equal(toCanonicalBsDate('13/32/2026'), '');

    const parsedCheckPassStart = parseTqmsDateToGregorian('2/18/2026 ');
    assert.equal(parsedCheckPassStart?.getFullYear(), 2026);
    assert.equal(parsedCheckPassStart?.getMonth(), 1);
    assert.equal(parsedCheckPassStart?.getDate(), 18);

    const parsedDetails = parseTqmsVehicleDetailsResponse({
      Code: 200,
      Message: 'Success',
      Data: {
        VehicleId: 99100,
        VehicleNumber: 'State-5-E-GG-5200',
      },
    });
    const parsedDocs = parseTqmsVehicleDocumentsResponse({
      Code: 200,
      Message: 'Success',
      Data: {
        Data: [
          {
            DocumentId: '25338',
            Type: 'BLUEBOOK',
            Issued: { Bs: null, Ad: '2026-02-17' },
            Expires: { Bs: null, Ad: '2026-03-12' },
            DownloadUrl: '',
            Checksum: null,
          },
          {
            DocumentId: '29534',
            Type: 'INSURANCE_POLICY',
            Issued: { Bs: null, Ad: '2026-02-15' },
            Expires: { Bs: null, Ad: '2027-03-26' },
            DownloadUrl: '/Uploads/Image/PgqyxQwLxXtD9kHQXxrRwBNbPWTnVGxK.jpeg',
            Checksum: null,
          },
          {
            DocumentId: '28926',
            Type: 'ROUTE_PERMIT',
            Issued: { Bs: null, Ad: null },
            Expires: { Bs: null, Ad: null },
            DownloadUrl: null,
            Checksum: null,
          },
          {
            DocumentId: '25577',
            Type: 'CHECK_PASS',
            Issued: { Bs: null, Ad: '2/18/2026 ' },
            Expires: { Bs: null, Ad: '3/11/2026 ' },
            DownloadUrl: '',
            Checksum: null,
          },
        ],
      },
    });

    const merged = mergeTqmsVehicleDetailsWithDocuments(parsedDetails, parsedDocs);
    const expectedCheckPassStartBs = toCanonicalBsDate('2026-02-18');
    const expectedCheckPassExpiryBs = toCanonicalBsDate('2026-03-11');
    const expectedCheckPassRange = formatTqmsPeriodToBs(null, '2026-02-18', null, '2026-03-11', {
      style: 'range',
      separator: ' - ',
    });
    const expectedBluebookRange = formatTqmsPeriodToBs(null, '2026-02-17', null, '2026-03-12', {
      style: 'range',
      separator: ' - ',
    });
    const expectedInsuranceRange = formatTqmsPeriodToBs(null, '2026-02-15', null, '2027-03-26', {
      style: 'range',
      separator: ' - ',
    });

    assert.equal(merged.Compliance?.CheckPass?.StartBs, expectedCheckPassStartBs);
    assert.equal(merged.Compliance?.CheckPass?.ExpiryBs, expectedCheckPassExpiryBs);

    const queryClient = createQueryClient();
    queryClient.setQueryData(billingKeys.tqmsVehicleDetails('State-5-E-GG-5200'), merged);

    const vehicle: BillingVehicle = {
      id: '99100',
      tqmsVehicleId: '99100',
      tqmsVehicleTypeId: 'truck',
      vehicleNumber: 'State-5-E-GG-5200',
      vehicleType: 'Truck',
      ownerName: 'Owner',
      phone: '9800000000',
      smsPhone: '9800000000',
      ownerAddress: 'Butwal',
      branch: 'Main Branch',
      fiscalYear: '2083/84',
      billingDate: '2026-11-29',
      periodStart: '2026-11-29',
      periodEnd: '2026-12-28',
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
        { client: queryClient },
        createElement(VehicleSummary, { vehicle }),
      ),
    );

    assertContainsText(html, expectedCheckPassRange);
    assertContainsText(html, expectedBluebookRange);
    assertContainsText(html, expectedInsuranceRange);
  });
});
