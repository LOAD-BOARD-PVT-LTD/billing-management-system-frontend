import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import {
  TqmsSyncLiveConsoleView,
  TqmsSyncPipelineView,
  TqmsSyncSummaryView,
} from '@/features/settings/components/TqmsSyncViews';
import {
  applyTqmsStreamEvent,
  computeLiveSyncViewModel,
  createInitialLiveSyncTelemetry,
  parseTqmsDataSyncResult,
} from '@/features/settings/utils/tqms-data-sync';
import { syncTqmsVehicleTypes } from '@/features/vehicle/mappings/tqms-vehicle-type/api/tqms-vehicle-type.api';
import { assertContainsText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';
import { t } from '@/utils/translations';

test('TQMS sync response reads metrics and skipped vehicle details from nested data', () => {
  const result = parseTqmsDataSyncResult({
    data: {
      status: 'COMPLETED',
      found: 18,
      synced: 16,
      skipped: [
        {
          vehicleId: 42,
          ownerName: 'Vehicle owner',
          phone: '9840000000',
          reason: 'Missing registration status',
        },
        { vehicleId: 43, reason: 'Invalid owner' },
      ],
      lastSuccessfulAt: '2026-10-31T12:00:00Z',
      registryRows: 16,
      documentRows: 11,
    },
  });

  assert.equal(result.status, 'COMPLETED');
  assert.equal(result.foundCount, 18);
  assert.equal(result.syncedCount, 16);
  assert.equal(result.skippedCount, 2);
  assert.equal(result.registryRows, 16);
  assert.equal(result.documentRows, 11);
  assert.equal(result.lastSuccessfulAt, '2026-10-31T12:00:00Z');
  assert.equal(result.skippedRecords[0].vehicleId, '42');
  assert.equal(result.skippedRecords[0].owner, 'Vehicle owner');
  assert.equal(result.skippedRecords[0].reason, 'Missing registration status');
});

test('TQMS sync response preserves explicit zero counts and tolerates missing details', () => {
  const result = parseTqmsDataSyncResult({
    result: { status: 'UP_TO_DATE', foundCount: '0', syncedCount: 0, skippedCount: 0 },
  });

  assert.equal(result.status, 'UP_TO_DATE');
  assert.equal(result.foundCount, 0);
  assert.equal(result.syncedCount, 0);
  assert.equal(result.skippedCount, 0);
  assert.deepEqual(result.skippedRecords, []);
});

test('TQMS sync labels resolve from the billing Nepali translation namespace', () => {
  const keys = [
    'Title',
    'Description',
    'Refresh',
    'Running',
    'Success',
    'Failed',
    'NotStarted',
    'Completed',
    'UnknownStatus',
    'VehiclesLoadFailed',
    'AlreadyRunning',
    'SkippedCount',
    'SkippedDetails',
    'SkippedReason',
    'ExportSkippedExcel',
    'ExportSkippedFailed',
    'SkippedHelp',
    'Found',
    'UpToDate',
    'VehicleId',
    'Owner',
    'Phone',
    'VehicleType',
    'SanghBranch',
    'Address',
    'CitizenshipNo',
    'RegistrationStatus',
    'Status',
    'LastSuccessful',
    'RegistryRows',
    'DocumentRows',
    'BranchFilter',
    'LastError',
  ];

  for (const suffix of keys) {
    const key = `billing.tqmsSnapshotSync${suffix}`;
    assert.notEqual(t(key), key, `${key} should resolve to a translation`);
  }
});

test('applyTqmsStreamEvent tracks real batch progress, skipped records, active vehicle, and caps log entries', () => {
  let telemetry = createInitialLiveSyncTelemetry({ batchSize: 100, concurrency: 8, nowMs: 1_000 });
  telemetry = applyTqmsStreamEvent(telemetry, {
    eventName: 'start',
    payload: { message: 'TQMS scan started', branchFilter: 'Loadboard sthaniya' },
    receivedAt: '2026-12-24T10:00:01.000Z',
  });
  telemetry = applyTqmsStreamEvent(telemetry, {
    eventName: 'batch',
    payload: {
      batchIndex: 2,
      totalBatches: 5,
      foundCount: 500,
      syncedCount: 195,
      skipped: [{ vehicleId: '77', ownerName: 'Test Owner', reason: 'Missing phone' }],
      vehicleNumber: 'NA-6-KHA-1234',
    },
    receivedAt: '2026-12-24T10:00:04.000Z',
  });

  assert.equal(telemetry.serverEventCount, 2);
  assert.equal(telemetry.branchFilter, 'Loadboard sthaniya');
  assert.equal(telemetry.currentBatch, 2);
  assert.equal(telemetry.totalBatches, 5);
  assert.equal(telemetry.foundCount, 500);
  assert.equal(telemetry.syncedCount, 195);
  assert.equal(telemetry.skippedCount, 1);
  assert.equal(telemetry.activeVehicle, 'NA-6-KHA-1234');
  assert.equal(telemetry.serverStage, 'sync');
  assert.equal(telemetry.skippedRecords.length, 1);

  for (let i = 0; i < 95; i += 1) {
    telemetry = applyTqmsStreamEvent(telemetry, {
      eventName: 'progress',
      payload: { message: `Event ${i}` },
      receivedAt: '2026-12-24T10:00:05.000Z',
    });
  }
  assert.equal(telemetry.logs.length, 80);
});

test('computeLiveSyncViewModel enforces monotonic server-backed progress, terminal phases, and 8 worker slots', () => {
  const base = createInitialLiveSyncTelemetry({ batchSize: 100, concurrency: 8, nowMs: 0 });
  const early = computeLiveSyncViewModel({
    phase: 'syncing',
    telemetry: { ...base, elapsedMs: 1_000 },
    result: null,
    fallbackVehicleCount: null,
  });
  assert.equal(early.activeStageId, 'connect');
  assert.ok(early.percent >= 5 && early.percent <= 20);
  assert.equal(early.workerSlots.length, 8);

  const serverBacked = computeLiveSyncViewModel({
    phase: 'syncing',
    telemetry: {
      ...base,
      elapsedMs: 2_000,
      foundCount: 100,
      syncedCount: 75,
      skippedCount: 5,
      serverStage: 'documents',
    },
    result: null,
    fallbackVehicleCount: null,
  });
  assert.equal(serverBacked.activeStageId, 'documents');
  assert.ok(serverBacked.percent >= 75 && serverBacked.percent <= 96);

  const completed = computeLiveSyncViewModel({
    phase: 'completed',
    telemetry: { ...base, elapsedMs: 10_000, syncedCount: 100 },
    result: parseTqmsDataSyncResult({ status: 'COMPLETED', foundCount: 100, syncedCount: 100, skippedCount: 0 }),
    fallbackVehicleCount: 100,
  });
  assert.equal(completed.percent, 100);
  assert.ok(completed.stages.every((stage) => stage.status === 'completed'));
  assert.ok(completed.workerSlots.every((slot) => slot.state === 'done'));

  const failed = computeLiveSyncViewModel({
    phase: 'failed',
    telemetry: { ...base, elapsedMs: 6_000, serverStage: 'sync' },
    result: parseTqmsDataSyncResult({ status: 'FAILED', lastError: 'TQMS timeout' }),
    fallbackVehicleCount: null,
  });
  assert.ok(failed.percent < 100);
  assert.equal(failed.stages.find((stage) => stage.id === 'sync')?.status, 'error');
  assert.equal(failed.workerSlots[0]?.state, 'error');
});

test('syncTqmsVehicleTypes streams SSE chunks in real time and falls back on 404', async () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;

  const storage = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
    clear: () => storage.clear(),
    key: () => null,
    get length() { return storage.size; },
  };
  // @ts-expect-error Mocking browser window for node:test
  globalThis.window = { dispatchEvent: () => true };

  try {
    const encoder = new TextEncoder();
    const seenEvents: string[] = [];
    const transports: string[] = [];

    globalThis.fetch = async () => new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('event: start\ndata: {"message":"started"}\n\n'));
          controller.enqueue(encoder.encode('event: batch\ndata: {"batchIndex":1,"totalBatches":2,"syncedCount":50}\n\n'));
          controller.enqueue(encoder.encode('event: done\ndata: {"status":"COMPLETED","foundCount":100,"syncedCount":100,"skippedCount":0}\n\n'));
          controller.close();
        },
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
    );

    const streamedSummary = await syncTqmsVehicleTypes({
      onTransportChange: (mode) => transports.push(mode),
      onEvent: (event) => seenEvents.push(event.eventName),
    });
    assert.deepEqual(transports, ['stream']);
    assert.deepEqual(seenEvents, ['start', 'batch', 'done']);
    assert.equal(parseTqmsDataSyncResult(streamedSummary).status, 'COMPLETED');
    assert.equal(parseTqmsDataSyncResult(streamedSummary).syncedCount, 100);

    const fallbackTransports: string[] = [];
    const requestedUrls: string[] = [];
    globalThis.fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('stream_sync')) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(
        JSON.stringify({ status: 'COMPLETED', foundCount: 12, syncedCount: 12, skippedCount: 0 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const fallbackResult = await syncTqmsVehicleTypes({
      onTransportChange: (mode) => fallbackTransports.push(mode),
    });
    assert.deepEqual(fallbackTransports, ['stream', 'fallback']);
    assert.ok(requestedUrls.some((url) => url.includes('tqms/stream_sync/100/8')));
    assert.ok(requestedUrls.some((url) => url.includes('tqms/sync')));
    assert.equal(parseTqmsDataSyncResult(fallbackResult).syncedCount, 12);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
    globalThis.window = originalWindow;
  }
});

test('TQMS sync enhanced views render pipeline stages, live console logs, and summary table cleanly', () => {
  let telemetry = createInitialLiveSyncTelemetry({ batchSize: 100, concurrency: 8, nowMs: 0 });
  telemetry = applyTqmsStreamEvent(telemetry, {
    eventName: 'batch',
    payload: {
      batchIndex: 1,
      totalBatches: 3,
      foundCount: 30,
      syncedCount: 28,
      skipped: [{ vehicleId: '99', ownerName: 'Skip Owner', reason: 'Invalid status' }],
      message: 'ब्याच प्रशोधन हुँदैछ',
    },
    receivedAt: '2026-12-24T10:00:05.000Z',
  });
  const result = parseTqmsDataSyncResult({
    status: 'COMPLETED',
    foundCount: 30,
    syncedCount: 28,
    skippedCount: 1,
    branchFilter: 'Loadboard sthaniya',
    skipped: [{ vehicleId: '99', ownerName: 'Skip Owner', reason: 'Invalid status' }],
  });
  const viewModel = computeLiveSyncViewModel({
    phase: 'completed',
    telemetry,
    result,
    fallbackVehicleCount: 30,
  });

  const pipelineHtml = renderComponentHtml(
    createElement(TqmsSyncPipelineView, {
      viewModel,
      telemetry,
      selectedStageId: 'sync',
      onSelectStage: () => {},
    }),
  );
  assertContainsText(pipelineHtml, 'TQMS जडान');
  assertContainsText(pipelineHtml, 'ब्याच समन्वय');
  assertContainsText(pipelineHtml, 'W8');

  const consoleHtml = renderComponentHtml(
    createElement(TqmsSyncLiveConsoleView, { viewModel, telemetry }),
  );
  assertContainsText(consoleHtml, 'लाइभ गतिविधि');
  assertContainsText(consoleHtml, 'ब्याच प्रशोधन हुँदैछ');

  const summaryHtml = renderComponentHtml(
    createElement(TqmsSyncSummaryView, {
      viewModel,
      telemetry,
      result,
      skippedHeadings: ['Vehicle ID', 'Owner', 'Phone', 'Type', 'Branch', 'Address', 'Citizenship', 'Status', 'Reason'],
      skippedCount: 1,
      skippedHelpText: 'Skipped help',
      exportLabel: 'Excel निर्यात',
      branchFilterLabel: 'Branch Filter',
      lastErrorLabel: 'Last Error',
      onExportSkipped: () => {},
    }),
  );
  assertContainsText(summaryHtml, 'Skip Owner');
  assertContainsText(summaryHtml, 'Invalid status');
  assertContainsText(summaryHtml, 'Excel निर्यात');
});

test('applyTqmsStreamEvent and parseTqmsDataSyncResult parse real live stream_sync started and batch vehicles[] payloads', () => {
  let telemetry = createInitialLiveSyncTelemetry({ batchSize: 100, concurrency: 8, nowMs: 1_000 });
  telemetry = applyTqmsStreamEvent(telemetry, {
    eventName: 'started',
    payload: { event: 'started', totalItems: 6550, totalPages: 66, batchSize: 100, concurrency: 8 },
    receivedAt: '2026-12-24T11:01:13.000Z',
  });
  telemetry = applyTqmsStreamEvent(telemetry, {
    eventName: 'batch',
    payload: {
      event: 'batch',
      batchNumber: 1,
      pagesCompleted: 1,
      totalPages: 66,
      batchCount: 107,
      created: 2,
      updated: 3,
      skipped: 102,
      failed: 0,
      duplicatesFiltered: 1,
      totals: { fetched: 100, created: 2, updated: 3, skipped: 102, failed: 0, duplicatesFiltered: 1 },
      vehicles: [
        {
          id: 7254,
          sync_status: 'skipped',
          vehicle: {
            VehicleId: 2951,
            VehicleNumber: 'BA-0-KHA-0',
            VehicleType: 'truck 6 wheller 21 ton',
            Registration: { Status: 'ACTIVE' },
            Owners: [{ Name: 'samjan', Phone: '9815000500', Address: 'Jhapa', CitizenshipNumber: null }],
            sanghBranch: 'One Truck Sthaniya',
          },
        },
      ],
    },
    receivedAt: '2026-12-24T11:01:14.000Z',
  });

  assert.equal(telemetry.foundCount, 6550);
  assert.equal(telemetry.totalBatches, 66);
  assert.equal(telemetry.currentBatch, 1);
  assert.equal(telemetry.createdCount, 2);
  assert.equal(telemetry.updatedCount, 3);
  assert.equal(telemetry.syncedCount, 5);
  assert.equal(telemetry.skippedCount, 102);
  assert.equal(telemetry.duplicatesFiltered, 1);
  assert.equal(telemetry.activeVehicle, 'BA-0-KHA-0');
  assert.equal(telemetry.skippedRecords.length, 1);
  assert.equal(telemetry.skippedRecords[0]?.vehicleId, '2951');
  assert.equal(telemetry.skippedRecords[0]?.owner, 'samjan');
  assert.equal(telemetry.skippedRecords[0]?.phone, '9815000500');
  assert.equal(telemetry.skippedRecords[0]?.branch, 'One Truck Sthaniya');
  assert.equal(telemetry.skippedRecords[0]?.registrationStatus, 'ACTIVE');
});
