type JsonRecord = Record<string, unknown>;

export type TqmsSkippedRecord = {
  vehicleId: string;
  owner: string;
  phone: string;
  vehicleType: string;
  branch: string;
  address: string;
  citizenshipNumber: string;
  registrationStatus: string;
  reason: string;
};

export type TqmsDataSyncResult = {
  status: string;
  lastSuccessfulAt: string;
  foundCount: number | null;
  syncedCount: number | null;
  createdCount: number | null;
  updatedCount: number | null;
  failedCount: number | null;
  duplicatesFiltered: number | null;
  skippedCount: number | null;
  registryRows: number | null;
  documentRows: number | null;
  branchFilter: string;
  lastError: string;
  skippedRecords: TqmsSkippedRecord[];
};

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function keyName(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/gu, '');
}

function recordsInResponse(payload: unknown): JsonRecord[] {
  const queue: unknown[] = [payload];
  const records: JsonRecord[] = [];
  while (queue.length) {
    const current = queue.shift();
    const record = asRecord(current);
    if (!record) continue;
    records.push(record);
    for (const [key, value] of Object.entries(record)) {
      if (['data', 'result', 'summary', 'syncresult', 'details', 'totals'].includes(keyName(key))) {
        if (Array.isArray(value)) queue.push(...value);
        else queue.push(value);
      }
    }
  }
  return records;
}

function findValue(records: JsonRecord[], names: string[]): unknown {
  const keys = new Set(names.map(keyName));
  for (const record of records) {
    const entry = Object.entries(record).find(([key, value]) => keys.has(keyName(key)) && value !== undefined && value !== null);
    if (entry) return entry[1];
  }
  return undefined;
}

function readText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function readCount(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parseSkippedRecord(value: unknown): TqmsSkippedRecord | null {
  const outer = asRecord(value);
  if (!outer) return null;
  const nestedVehicle = asRecord(outer.vehicle);
  const registration = asRecord(nestedVehicle?.Registration ?? nestedVehicle?.registration ?? outer.Registration ?? outer.registration);
  const owners = Array.isArray(nestedVehicle?.Owners)
    ? nestedVehicle.Owners
    : Array.isArray(nestedVehicle?.owners)
      ? nestedVehicle.owners
      : Array.isArray(outer.Owners)
        ? outer.Owners
        : [];
  const primaryOwner = asRecord(owners[0]);
  const syncStatus = readText(findValue([outer], ['syncStatus', 'sync_status'])).toLowerCase();
  const explicitReason = readText(findValue([outer], ['reason', 'error', 'message']));
  const defaultReason = syncStatus === 'skipped'
    ? 'पहिले नै अद्यावधिक वा शाखा नमिल्ने'
    : syncStatus === 'failed'
      ? 'सिंक असफल भयो'
      : '';

  const vehicleSource = nestedVehicle ?? outer;
  const skipped: TqmsSkippedRecord = {
    vehicleId: readText(findValue([vehicleSource, outer], ['VehicleId', 'vehicleId', 'vehicle_id', 'id'])),
    owner: readText(findValue([outer], ['owner', 'ownerName', 'vehicleOwner', 'sawariDhaniName']))
      || readText(findValue([primaryOwner ?? {}], ['Name', 'name'])),
    phone: readText(findValue([outer], ['phone', 'phoneNumber', 'contactNumber']))
      || readText(findValue([primaryOwner ?? {}], ['Phone', 'phone'])),
    vehicleType: readText(findValue([vehicleSource, outer], ['VehicleType', 'vehicleType', 'type'])),
    branch: readText(findValue([vehicleSource, outer], ['sanghBranch', 'SanghBranch', 'branch', 'branchName']))
      || readText(findValue([primaryOwner ?? {}], ['SanghBranch', 'sanghBranch'])),
    address: readText(findValue([outer], ['address']))
      || readText(findValue([primaryOwner ?? {}], ['Address', 'address'])),
    citizenshipNumber: readText(findValue([outer], ['citizenshipNumber', 'citizenshipNo', 'identityNumber']))
      || readText(findValue([primaryOwner ?? {}], ['CitizenshipNumber', 'citizenshipNumber'])),
    registrationStatus: readText(findValue([outer, registration ?? {}], ['registrationStatus', 'Status', 'status'])),
    reason: explicitReason || defaultReason,
  };
  return Object.values(skipped).some(Boolean) ? skipped : null;
}

function extractStreamVehicles(records: JsonRecord[]): TqmsSkippedRecord[] {
  const skipped: TqmsSkippedRecord[] = [];
  for (const record of records) {
    const vehicles = record.vehicles;
    if (!Array.isArray(vehicles)) continue;
    for (const entry of vehicles) {
      const item = asRecord(entry);
      if (!item) continue;
      const syncStatus = readText(findValue([item], ['syncStatus', 'sync_status'])).toLowerCase();
      if (syncStatus !== 'skipped' && syncStatus !== 'failed') continue;
      const parsed = parseSkippedRecord(item);
      if (parsed) skipped.push(parsed);
    }
  }
  return skipped;
}

export function parseTqmsDataSyncResult(payload: unknown): TqmsDataSyncResult {
  const records = recordsInResponse(payload);
  const skippedPayload = findValue(records, ['skippedRecords', 'skippedVehicles', 'skippedItems', 'skipped']);
  const explicitSkippedRecords = Array.isArray(skippedPayload)
    ? skippedPayload.map(parseSkippedRecord).filter((record): record is TqmsSkippedRecord => record !== null)
    : [];
  const streamSkippedRecords = explicitSkippedRecords.length > 0 ? [] : extractStreamVehicles(records);
  const skippedRecords = explicitSkippedRecords.length > 0 ? explicitSkippedRecords : streamSkippedRecords;

  const createdCount = readCount(findValue(records, ['createdCount', 'created']));
  const updatedCount = readCount(findValue(records, ['updatedCount', 'updated']));
  const failedCount = readCount(findValue(records, ['failedCount', 'failed']));
  const duplicatesFiltered = readCount(findValue(records, ['duplicatesFiltered', 'duplicates_filtered']));
  const explicitSyncedCount = readCount(findValue(records, ['syncedCount', 'totalSynced', 'synced', 'successCount']));
  const derivedSyncedCount = explicitSyncedCount !== null
    ? explicitSyncedCount
    : (createdCount !== null || updatedCount !== null)
      ? (createdCount ?? 0) + (updatedCount ?? 0)
      : null;

  const parsedSkippedCount = readCount(findValue(records, ['skippedCount', 'totalSkipped', 'skipped']));
  const foundCount = readCount(findValue(records, ['foundCount', 'totalFound', 'found', 'totalRecords', 'totalItems', 'fetched']));

  return {
    status: readText(findValue(records, ['status', 'syncStatus'])),
    lastSuccessfulAt: readText(findValue(records, ['lastSuccessfulAt', 'lastSuccessAt', 'completedAt', 'syncedAt'])),
    foundCount,
    syncedCount: derivedSyncedCount,
    createdCount,
    updatedCount,
    failedCount,
    duplicatesFiltered,
    skippedCount: parsedSkippedCount ?? (Array.isArray(skippedPayload) || streamSkippedRecords.length > 0 ? skippedRecords.length : null),
    registryRows: readCount(findValue(records, ['registryRows', 'registryRowCount', 'vehicleRows'])),
    documentRows: readCount(findValue(records, ['documentRows', 'documentRowCount', 'complianceRows'])),
    branchFilter: readText(findValue(records, ['branchFilter', 'branchName'])),
    lastError: readText(findValue(records, ['lastError', 'errorMessage', 'syncError'])),
    skippedRecords,
  };
}

export type TqmsSyncStageId = 'connect' | 'discover' | 'sync' | 'documents' | 'finalize';
export type TqmsSyncPhase = 'idle' | 'syncing' | 'completed' | 'failed' | 'cancelled' | 'already_running';
export type TqmsSyncStageStatus = 'pending' | 'active' | 'completed' | 'error';

export interface TqmsSyncStageDefinition {
  id: TqmsSyncStageId;
  order: number;
  label: string;
  shortLabel: string;
  description: string;
  activeDescription: string;
  completedDescription: string;
  technicalDetail: string;
  startPercent: number;
  endPercent: number;
}

export const TQMS_SYNC_STAGES: readonly TqmsSyncStageDefinition[] = [
  {
    id: 'connect',
    order: 1,
    label: 'TQMS जडान',
    shortLabel: 'जडान',
    description: 'TQMS सर्भरसँग सुरक्षित लाइभ जडान र प्रमाणीकरण हुन्छ।',
    activeDescription: 'TQMS सर्भरसँग सुरक्षित स्ट्रिम जडान र प्रमाणीकरण गरिँदैछ।',
    completedDescription: 'TQMS सर्भरसँग सुरक्षित स्ट्रिम जडान र प्रमाणीकरण पूरा भयो।',
    technicalDetail: 'सुरक्षित लाइभ च्यानल · ८ समानान्तर वर्कर',
    startPercent: 0,
    endPercent: 15,
  },
  {
    id: 'discover',
    order: 2,
    label: 'सवारी खोज',
    shortLabel: 'खोज',
    description: 'संघ शाखा अनुसार सक्रिय सवारी र धनी अभिलेखहरूको सूची तयार हुन्छ।',
    activeDescription: 'संघ शाखा अनुसार सक्रिय सवारी र धनी अभिलेखहरूको सूची तानिँदैछ।',
    completedDescription: 'सक्रिय सवारी र धनी अभिलेखहरूको सूची तयार भयो।',
    technicalDetail: 'शाखा फिल्टर जाँच · बहु-संघ धनी पहिचान · ब्याच योजना',
    startPercent: 15,
    endPercent: 35,
  },
  {
    id: 'sync',
    order: 3,
    label: 'ब्याच समन्वय',
    shortLabel: 'सिंक',
    description: 'समानान्तर वर्करहरूमार्फत सवारी विवरण र शाखा अभिलेख अद्यावधिक हुन्छ।',
    activeDescription: 'समानान्तर वर्करहरूमार्फत सवारी विवरण र शाखा अभिलेख अद्यावधिक गरिँदैछ।',
    completedDescription: 'सबै ब्याचका सवारी विवरणहरू प्रशोधन भइसकेका छन्।',
    technicalDetail: '८ समानान्तर वर्कर · शाखा मिलान · ब्याच आकार १००',
    startPercent: 35,
    endPercent: 78,
  },
  {
    id: 'documents',
    order: 4,
    label: 'कागजात अद्यावधिक',
    shortLabel: 'कागजात',
    description: 'बीमा, ब्लुबुक, जाँचपास र रुट परमिटका मिति तथा विवरणहरू मिलान हुन्छन्।',
    activeDescription: 'बीमा, ब्लुबुक, जाँचपास र रुट परमिटका मिति तथा विवरणहरू मिलान गरिँदैछ।',
    completedDescription: 'कागजात मिलान र छोडिएका रेकर्डहरूको पहिचान पूरा भयो।',
    technicalDetail: 'कागजात अभिलेख निर्माण · परिवर्तन नदेखिएका/छोडिएका पहिचान',
    startPercent: 78,
    endPercent: 92,
  },
  {
    id: 'finalize',
    order: 5,
    label: 'क्यास प्रमाणीकरण',
    shortLabel: 'समापन',
    description: 'सारांश गणना पूरा गरी प्रणालीको सवारी सूची र क्यास ताजा गरिन्छ।',
    activeDescription: 'सारांश गणना पूरा गरी प्रणालीको सवारी सूची र क्यास ताजा गरिँदैछ।',
    completedDescription: 'प्रणालीको सवारी सूची र क्यास सफलतापूर्वक ताजा गरियो।',
    technicalDetail: 'सवारी सूची स्वचालित ताजा · अन्तिम सारांश निर्माण',
    startPercent: 92,
    endPercent: 100,
  },
] as const;

export type TqmsSyncLogTone = 'info' | 'progress' | 'success' | 'warning' | 'error';

export interface TqmsSyncActivityLogEntry {
  id: string;
  timestamp: string;
  stage: TqmsSyncStageId;
  tone: TqmsSyncLogTone;
  title: string;
  detail?: string;
  badge?: string;
  isServerEvent?: boolean;
}

export interface TqmsLiveSyncTelemetry {
  startedAtMs: number;
  elapsedMs: number;
  transport: 'stream' | 'fallback';
  batchSize: number;
  concurrency: number;
  serverEventCount: number;
  currentBatch: number | null;
  totalBatches: number | null;
  foundCount: number | null;
  syncedCount: number | null;
  createdCount: number | null;
  updatedCount: number | null;
  failedCount: number | null;
  duplicatesFiltered: number | null;
  skippedCount: number | null;
  registryRows: number | null;
  documentRows: number | null;
  explicitPercent: number | null;
  activeVehicle: string;
  branchFilter: string;
  serverMessage: string;
  serverStage: TqmsSyncStageId | null;
  skippedRecords: TqmsSkippedRecord[];
  logs: TqmsSyncActivityLogEntry[];
}

export interface TqmsSyncStageViewModel extends TqmsSyncStageDefinition {
  status: TqmsSyncStageStatus;
  progress: number;
}

export interface TqmsSyncWorkerSlot {
  id: number;
  label: string;
  state: 'idle' | 'active' | 'done' | 'error';
  taskLabel: string;
}

export interface TqmsLiveSyncViewModel {
  phase: TqmsSyncPhase;
  percent: number;
  activeStageId: TqmsSyncStageId;
  activeStage: TqmsSyncStageDefinition;
  stages: TqmsSyncStageViewModel[];
  headline: string;
  detail: string;
  elapsedFormatted: string;
  rateLabel: string;
  batchLabel: string;
  workerSlots: TqmsSyncWorkerSlot[];
}

const MAX_LOG_ENTRIES = 80;

export function createInitialLiveSyncTelemetry(options?: {
  batchSize?: number;
  concurrency?: number;
  nowMs?: number;
}): TqmsLiveSyncTelemetry {
  return {
    startedAtMs: options?.nowMs ?? Date.now(),
    elapsedMs: 0,
    transport: 'stream',
    batchSize: options?.batchSize ?? 100,
    concurrency: options?.concurrency ?? 8,
    serverEventCount: 0,
    currentBatch: null,
    totalBatches: null,
    foundCount: null,
    syncedCount: null,
    createdCount: null,
    updatedCount: null,
    failedCount: null,
    duplicatesFiltered: null,
    skippedCount: null,
    registryRows: null,
    documentRows: null,
    explicitPercent: null,
    activeVehicle: '',
    branchFilter: '',
    serverMessage: '',
    serverStage: null,
    skippedRecords: [],
    logs: [],
  };
}

function appendCappedLog(
  logs: TqmsSyncActivityLogEntry[],
  entry: TqmsSyncActivityLogEntry,
): TqmsSyncActivityLogEntry[] {
  const next = [...logs, entry];
  return next.length > MAX_LOG_ENTRIES ? next.slice(next.length - MAX_LOG_ENTRIES) : next;
}

export function appendMilestoneLog(
  telemetry: TqmsLiveSyncTelemetry,
  entry: TqmsSyncActivityLogEntry,
): TqmsLiveSyncTelemetry {
  if (telemetry.logs.some((item) => item.id === entry.id)) {
    return telemetry;
  }
  return {
    ...telemetry,
    logs: appendCappedLog(telemetry.logs, entry),
  };
}

function inferStageFromEvent(eventName: string, message: string, hasBatch: boolean): TqmsSyncStageId | null {
  const combined = `${eventName} ${message}`.toLowerCase();
  if (/\b(done|complete|completed|finished|summary|final)\b/u.test(combined)) return 'finalize';
  if (/\b(doc|document|compliance|insurance|bluebook|permit|checkpass)\b/u.test(combined)) return 'documents';
  if (hasBatch || /\b(batch|sync|syncing|upsert|worker|vehicle|saving|processing)\b/u.test(combined)) return 'sync';
  if (/\b(discover|fetch|found|list|scan|query|branch)\b/u.test(combined)) return 'discover';
  if (/\b(start|started|connect|connected|auth|init|stream)\b/u.test(combined)) return 'connect';
  return null;
}

function readPercent(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

const MAX_SKIPPED_RECORDS = 1000;

function mergeSkippedRecords(
  existing: TqmsSkippedRecord[],
  incoming: TqmsSkippedRecord[],
): TqmsSkippedRecord[] {
  if (incoming.length === 0 || existing.length >= MAX_SKIPPED_RECORDS) return existing;
  const seen = new Set(existing.map((item) => `${item.vehicleId}::${item.branch}::${item.reason}`));
  const merged = [...existing];
  for (const record of incoming) {
    if (merged.length >= MAX_SKIPPED_RECORDS) break;
    const key = `${record.vehicleId}::${record.branch}::${record.reason}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(record);
  }
  return merged;
}

export function applyTqmsStreamEvent(
  telemetry: TqmsLiveSyncTelemetry,
  event: { eventName: string; payload: unknown; receivedAt: string },
): TqmsLiveSyncTelemetry {
  const parsed = parseTqmsDataSyncResult(event.payload);
  const records = recordsInResponse(event.payload);
  const rawMessage = typeof event.payload === 'string'
    ? event.payload.trim()
    : readText(findValue(records, ['message', 'msg', 'detail', 'description', 'statusText']));
  const currentBatch = readCount(findValue(records, ['batchIndex', 'batchNumber', 'pagesCompleted', 'currentBatch', 'batch', 'page']));
  const totalBatches = readCount(findValue(records, ['totalBatches', 'batchCount', 'totalPages']));
  const explicitPercent = readPercent(findValue(records, ['percent', 'percentage', 'progress', 'progressPercent']));
  const sampleVehicleFromList = (() => {
    for (const record of records) {
      if (!Array.isArray(record.vehicles) || record.vehicles.length === 0) continue;
      const firstEntry = asRecord(record.vehicles[0]);
      const vehicleObj = asRecord(firstEntry?.vehicle) ?? firstEntry;
      const plate = readText(findValue([vehicleObj ?? {}], ['VehicleNumber', 'vehicleNumber', 'plateNumber', 'plate']));
      if (plate) return plate;
    }
    return '';
  })();
  const activeVehicle = readText(findValue(records, ['vehicleNumber', 'plateNumber', 'plate', 'vehicle_number']))
    || sampleVehicleFromList
    || (readText(findValue(records, ['vehicleId', 'vehicle_id']))
      ? `ID ${readText(findValue(records, ['vehicleId', 'vehicle_id']))}`
      : '');
  const eventStageRaw = readText(findValue(records, ['stage', 'step', 'phase']));
  const inferredStage = inferStageFromEvent(
    event.eventName,
    `${eventStageRaw} ${rawMessage}`,
    currentBatch !== null,
  );
  const eventTone: TqmsSyncLogTone = /error|fail/iu.test(event.eventName) || /error|fail/iu.test(parsed.status)
    ? 'error'
    : /warn|skip/iu.test(event.eventName)
      ? 'warning'
      : /done|complete|summary/iu.test(event.eventName)
        ? 'success'
        : currentBatch !== null || parsed.syncedCount !== null || parsed.foundCount !== null
          ? 'progress'
          : 'info';

  const nextSkippedRecords = mergeSkippedRecords(telemetry.skippedRecords, parsed.skippedRecords);
  const nextFoundCount = parsed.foundCount !== null
    ? Math.max(telemetry.foundCount ?? 0, parsed.foundCount)
    : telemetry.foundCount;
  const nextCreatedCount = parsed.createdCount !== null
    ? Math.max(telemetry.createdCount ?? 0, parsed.createdCount)
    : telemetry.createdCount;
  const nextUpdatedCount = parsed.updatedCount !== null
    ? Math.max(telemetry.updatedCount ?? 0, parsed.updatedCount)
    : telemetry.updatedCount;
  const nextFailedCount = parsed.failedCount !== null
    ? Math.max(telemetry.failedCount ?? 0, parsed.failedCount)
    : telemetry.failedCount;
  const nextDuplicatesFiltered = parsed.duplicatesFiltered !== null
    ? Math.max(telemetry.duplicatesFiltered ?? 0, parsed.duplicatesFiltered)
    : telemetry.duplicatesFiltered;
  const nextSyncedCount = parsed.syncedCount !== null
    ? Math.max(telemetry.syncedCount ?? 0, parsed.syncedCount)
    : (nextCreatedCount !== null || nextUpdatedCount !== null)
      ? (nextCreatedCount ?? 0) + (nextUpdatedCount ?? 0)
      : telemetry.syncedCount;
  const nextSkippedCount = parsed.skippedCount !== null
    ? Math.max(telemetry.skippedCount ?? 0, parsed.skippedCount)
    : (nextSkippedRecords.length > 0 ? nextSkippedRecords.length : telemetry.skippedCount);
  const nextRegistryRows = parsed.registryRows !== null ? parsed.registryRows : telemetry.registryRows;
  const nextDocumentRows = parsed.documentRows !== null ? parsed.documentRows : telemetry.documentRows;

  const badgeParts: string[] = [];
  if (currentBatch !== null) {
    badgeParts.push(totalBatches !== null ? `ब्याच ${currentBatch}/${totalBatches}` : `ब्याच ${currentBatch}`);
  }
  if (activeVehicle) badgeParts.push(activeVehicle);

  const stageForLog = inferredStage ?? telemetry.serverStage ?? 'connect';
  const title = rawMessage
    || (event.eventName === 'metadata'
      ? 'सिंक मेटाडेटा प्राप्त भयो'
      : event.eventName === 'start' || event.eventName === 'started'
        ? 'TQMS सिंक स्ट्रिम सुरु भयो'
        : event.eventName === 'done' || event.eventName === 'complete' || event.eventName === 'summary'
          ? 'TQMS सिंक सारांश प्राप्त भयो'
          : currentBatch !== null
            ? `ब्याच #${currentBatch} प्रशोधन भयो`
            : activeVehicle
              ? `${activeVehicle} प्रशोधन हुँदैछ`
              : `सर्भर इभेन्ट: ${event.eventName}`);

  const detailParts: string[] = [];
  if (nextFoundCount !== null) detailParts.push(`भेटिएको: ${nextFoundCount}`);
  if (nextCreatedCount !== null && nextCreatedCount > 0) detailParts.push(`नयाँ: ${nextCreatedCount}`);
  if (nextUpdatedCount !== null && nextUpdatedCount > 0) detailParts.push(`अद्यावधिक: ${nextUpdatedCount}`);
  if (nextSyncedCount !== null && nextCreatedCount === null && nextUpdatedCount === null) {
    detailParts.push(`सिंक: ${nextSyncedCount}`);
  }
  if (nextSkippedCount !== null && nextSkippedCount > 0) detailParts.push(`छोडिएको: ${nextSkippedCount}`);
  if (nextFailedCount !== null && nextFailedCount > 0) detailParts.push(`असफल: ${nextFailedCount}`);

  const nextLogs = appendCappedLog(telemetry.logs, {
    id: `srv-${telemetry.serverEventCount + 1}-${event.receivedAt}`,
    timestamp: event.receivedAt,
    stage: stageForLog,
    tone: eventTone,
    title,
    detail: detailParts.length > 0 ? detailParts.join(' · ') : undefined,
    badge: badgeParts.length > 0 ? badgeParts.join(' · ') : undefined,
    isServerEvent: true,
  });

  const stageRank: Record<TqmsSyncStageId, number> = {
    connect: 1,
    discover: 2,
    sync: 3,
    documents: 4,
    finalize: 5,
  };
  const nextStage = inferredStage && (!telemetry.serverStage || stageRank[inferredStage] >= stageRank[telemetry.serverStage])
    ? inferredStage
    : telemetry.serverStage;

  return {
    ...telemetry,
    serverEventCount: telemetry.serverEventCount + 1,
    currentBatch: currentBatch ?? telemetry.currentBatch,
    totalBatches: totalBatches ?? telemetry.totalBatches,
    foundCount: nextFoundCount,
    syncedCount: nextSyncedCount,
    createdCount: nextCreatedCount,
    updatedCount: nextUpdatedCount,
    failedCount: nextFailedCount,
    duplicatesFiltered: nextDuplicatesFiltered,
    skippedCount: nextSkippedCount,
    registryRows: nextRegistryRows,
    documentRows: nextDocumentRows,
    explicitPercent: explicitPercent ?? telemetry.explicitPercent,
    activeVehicle: activeVehicle || telemetry.activeVehicle,
    branchFilter: parsed.branchFilter || telemetry.branchFilter,
    serverMessage: rawMessage || telemetry.serverMessage,
    serverStage: nextStage,
    skippedRecords: nextSkippedRecords,
    logs: nextLogs,
  };
}

export function formatSyncElapsed(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function resolvePercentFromCurve(elapsedMs: number): number {
  const seconds = Math.max(0, elapsedMs / 1000);
  if (seconds <= 1.2) return Math.min(15, Math.round(6 + (seconds / 1.2) * 9));
  if (seconds <= 3.5) return Math.min(35, Math.round(15 + ((seconds - 1.2) / 2.3) * 20));
  if (seconds <= 12) return Math.min(78, Math.round(35 + ((seconds - 3.5) / 8.5) * 43));
  // Asymptotically approach 92% without ever claiming 100% until server EOF
  return Math.min(92, Math.round(78 + 14 * (1 - Math.exp(-(seconds - 12) / 14))));
}

function stageIndexOf(stageId: TqmsSyncStageId): number {
  return TQMS_SYNC_STAGES.findIndex((stage) => stage.id === stageId);
}

export function computeLiveSyncViewModel(params: {
  phase: TqmsSyncPhase;
  telemetry: TqmsLiveSyncTelemetry;
  result: TqmsDataSyncResult | null;
  fallbackVehicleCount: number | null;
}): TqmsLiveSyncViewModel {
  const { phase, telemetry, result, fallbackVehicleCount } = params;
  const elapsedFormatted = formatSyncElapsed(telemetry.elapsedMs);

  const found = telemetry.foundCount ?? result?.foundCount ?? null;
  const synced = telemetry.syncedCount ?? result?.syncedCount ?? null;
  const skipped = telemetry.skippedCount ?? result?.skippedCount ?? null;
  const processed = (synced ?? 0) + (skipped ?? 0);

  let percent = 0;
  if (phase === 'completed') {
    percent = 100;
  } else if (phase === 'idle') {
    percent = 0;
  } else if (phase === 'syncing') {
    const curvePercent = resolvePercentFromCurve(telemetry.elapsedMs);
    let dataPercent: number | null = null;
    if (telemetry.explicitPercent !== null) {
      dataPercent = Math.min(98, Math.max(5, telemetry.explicitPercent));
    } else if (found !== null && found > 0 && processed > 0) {
      dataPercent = Math.min(96, Math.round(18 + (Math.min(processed, found) / found) * 76));
    } else if (telemetry.currentBatch !== null && telemetry.totalBatches !== null && telemetry.totalBatches > 0) {
      dataPercent = Math.min(95, Math.round(20 + (Math.min(telemetry.currentBatch, telemetry.totalBatches) / telemetry.totalBatches) * 72));
    }
    percent = dataPercent !== null ? Math.max(dataPercent, Math.min(curvePercent, dataPercent + 4)) : curvePercent;
  } else {
    // failed / cancelled / already_running: preserve reached progress
    const curvePercent = resolvePercentFromCurve(telemetry.elapsedMs);
    if (telemetry.explicitPercent !== null) {
      percent = Math.min(95, Math.max(8, telemetry.explicitPercent));
    } else if (found !== null && found > 0 && processed > 0) {
      percent = Math.min(95, Math.round(18 + (Math.min(processed, found) / found) * 76));
    } else {
      percent = telemetry.elapsedMs > 0 ? Math.max(8, curvePercent) : 12;
    }
  }

  let activeStageId: TqmsSyncStageId = 'connect';
  if (phase === 'completed') {
    activeStageId = 'finalize';
  } else if (phase === 'idle') {
    activeStageId = 'connect';
  } else if (telemetry.serverStage) {
    activeStageId = telemetry.serverStage;
  } else {
    const matched = TQMS_SYNC_STAGES.find((stage) => percent >= stage.startPercent && percent < stage.endPercent);
    activeStageId = matched?.id ?? (percent >= 92 ? 'finalize' : 'connect');
  }

  const activeIdx = stageIndexOf(activeStageId);
  const stages: TqmsSyncStageViewModel[] = TQMS_SYNC_STAGES.map((stage, index) => {
    if (phase === 'idle') {
      return { ...stage, status: 'pending', progress: 0 };
    }
    if (phase === 'completed') {
      return { ...stage, status: 'completed', progress: 100 };
    }
    if (index < activeIdx) {
      return { ...stage, status: 'completed', progress: 100 };
    }
    if (index === activeIdx) {
      const span = Math.max(1, stage.endPercent - stage.startPercent);
      const localProgress = Math.max(8, Math.min(99, Math.round(((percent - stage.startPercent) / span) * 100)));
      return {
        ...stage,
        status: phase === 'failed' ? 'error' : 'active',
        progress: localProgress,
      };
    }
    return { ...stage, status: 'pending', progress: 0 };
  });

  const activeStage = TQMS_SYNC_STAGES[Math.max(0, activeIdx)] ?? TQMS_SYNC_STAGES[0];
  const elapsedSeconds = Math.max(1, telemetry.elapsedMs / 1000);
  const rateBasis = processed > 0 ? processed : (phase === 'completed' ? (result?.registryRows ?? fallbackVehicleCount ?? 0) : 0);
  const rateLabel = rateBasis > 0 && telemetry.elapsedMs >= 500
    ? `${(rateBasis / elapsedSeconds).toFixed(1)} रेकर्ड/से.`
    : '—';

  const batchLabel = telemetry.currentBatch !== null
    ? (telemetry.totalBatches !== null ? `${telemetry.currentBatch} / ${telemetry.totalBatches}` : `#${telemetry.currentBatch}`)
    : phase === 'syncing'
      ? `ब्याच आकार ${telemetry.batchSize}`
      : '—';

  const slotCount = Math.max(1, Math.min(8, telemetry.concurrency || 8));
  const tickStep = Math.floor(telemetry.elapsedMs / 450);
  const workerSlots: TqmsSyncWorkerSlot[] = Array.from({ length: slotCount }, (_, idx) => {
    const id = idx + 1;
    if (phase === 'completed') {
      return { id, label: `W${id}`, state: 'done', taskLabel: 'पूर्ण' };
    }
    if (phase === 'failed') {
      return {
        id,
        label: `W${id}`,
        state: idx === 0 ? 'error' : 'idle',
        taskLabel: idx === 0 ? 'रोकियो' : 'तयार',
      };
    }
    if (phase === 'syncing') {
      const isSyncingStage = activeStageId === 'sync' || activeStageId === 'documents';
      const activeWave = isSyncingStage || (idx % 2 === tickStep % 2);
      const waveBatch = (telemetry.currentBatch ?? 1) + ((tickStep + idx) % 3);
      return {
        id,
        label: `W${id}`,
        state: activeWave ? 'active' : 'idle',
        taskLabel: activeWave
          ? (isSyncingStage ? `ब्याच #${waveBatch}` : activeStage.shortLabel)
          : 'प्रतीक्षा',
      };
    }
    return { id, label: `W${id}`, state: 'idle', taskLabel: 'तयार' };
  });

  const headline = phase === 'idle'
    ? 'सिंक सुरु गर्न तयार'
    : phase === 'completed'
      ? (result?.status.toLowerCase() === 'up_to_date' ? 'डाटा पहिल्यै अद्यावधिक छ' : 'TQMS सिंक सफलतापूर्वक सम्पन्न')
      : phase === 'failed'
        ? 'TQMS सिंक प्रक्रियामा समस्या आयो'
        : phase === 'cancelled'
          ? 'प्रयोगकर्ताद्वारा सिंक रोकियो'
          : phase === 'already_running'
            ? 'अर्को सिंक प्रक्रिया पहिल्यै चलिरहेको छ'
            : `${activeStage.label} हुँदैछ...`;

  const detail = phase === 'idle'
    ? '“अहिले सिंक गर्नुहोस्” थिचेर लाइभ स्ट्रिम प्रगति, चरणगत अवस्था र वर्कर गतिविधि हेर्नुहोस्।'
    : phase === 'completed'
      ? (telemetry.serverMessage || 'सबै उपलब्ध सवारी र कागजात अभिलेखहरू प्रमाणीकरण भई क्यास ताजा गरियो।')
      : phase === 'failed'
        ? (result?.lastError || telemetry.serverMessage || 'सर्भर वा TQMS जडान जाँच गरी पुनः प्रयास गर्नुहोस्।')
        : phase === 'cancelled'
          ? 'अहिलेसम्मको प्रगति सुरक्षित राखिएको छ; आवश्यक परे पुनः सिंक सुरु गर्नुहोस्।'
          : phase === 'already_running'
            ? (telemetry.serverMessage || 'चलिरहेको सिंक समाप्त भएपछि पुनः प्रयास गर्नुहोस्।')
            : (telemetry.serverMessage || activeStage.description);

  return {
    phase,
    percent,
    activeStageId,
    activeStage,
    stages,
    headline,
    detail,
    elapsedFormatted,
    rateLabel,
    batchLabel,
    workerSlots,
  };
}
