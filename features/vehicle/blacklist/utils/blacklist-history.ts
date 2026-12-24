import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import { gregorianToBikramSambat } from '@/utils/nepali-calender-dates/nepali-date';
import { toEnglishDigits, toNepaliDigits } from '@/utils/numbers';

export type BlacklistMembershipFilter = 'all' | 'member' | 'non-member';

export type BlacklistHistoryAction = 'ADDED' | 'REMOVED';

export interface BlacklistHistoryEvent {
  id: string;
  action: BlacklistHistoryAction;
  reason: string | null;
  performedBy: string | null;
  timestamp: string | null;
}

export interface BlacklistHistorySummary {
  totalBlacklisted: number;
  totalRemoved: number;
  firstBlacklistedAt: string | null;
  lastBlacklistedAt: string | null;
  events: BlacklistHistoryEvent[];
  source: 'history' | 'fallback';
}

type JsonRecord = Record<string, unknown>;

const MAX_HISTORY_NODES = 500;
const NEPAL_TIME_ZONE = 'Asia/Kathmandu';
const GENERIC_REASONS = new Set([
  'initial state captured prior to change',
  'patch blacklist',
  'update',
  'updated',
  'sync',
]);

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function asText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function normalizeReason(value: unknown): string | null {
  const text = asText(value);
  return text || null;
}

function isGenericReason(value: string | null): boolean {
  if (!value) return true;
  return GENERIC_REASONS.has(value.trim().toLocaleLowerCase());
}

export function isBillingMemberBlacklistRecord(
  record: Pick<VehicleBlacklistRecord, 'memberNumber' | 'billNumber' | 'blacklistSource'>,
): boolean {
  if (record.memberNumber !== undefined || record.billNumber !== undefined) {
    return Boolean(record.memberNumber?.trim() || record.billNumber?.trim());
  }
  return record.blacklistSource === 'billing-member';
}

export function filterBlacklistRecordsByMembership(
  records: readonly VehicleBlacklistRecord[],
  filter: BlacklistMembershipFilter,
): VehicleBlacklistRecord[] {
  if (filter === 'all') return [...records];
  return records.filter((record) => {
    const isMember = isBillingMemberBlacklistRecord(record);
    return filter === 'member' ? isMember : !isMember;
  });
}

function parseGregorianParts(value: string): {
  year: number;
  month: number;
  day: number;
  hasTime: boolean;
  dateObj: Date | null;
} | null {
  const ascii = toEnglishDigits(value).trim();
  if (!ascii || /^20[5-9]\d[-/]/u.test(ascii)) return null;

  const dateOnlyMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/u.exec(ascii);
  if (dateOnlyMatch) {
    const year = Number.parseInt(dateOnlyMatch[1], 10);
    const month = Number.parseInt(dateOnlyMatch[2], 10);
    const day = Number.parseInt(dateOnlyMatch[3], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return { year, month, day, hasTime: false, dateObj: new Date(Date.UTC(year, month - 1, day, 6, 0, 0)) };
  }

  const parsed = new Date(ascii);
  if (Number.isNaN(parsed.getTime())) return null;

  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: NEPAL_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(parsed);
    const year = Number.parseInt(parts.find((part) => part.type === 'year')?.value ?? '', 10);
    const month = Number.parseInt(parts.find((part) => part.type === 'month')?.value ?? '', 10);
    const day = Number.parseInt(parts.find((part) => part.type === 'day')?.value ?? '', 10);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
    return { year, month, day, hasTime: true, dateObj: parsed };
  } catch {
    return {
      year: parsed.getFullYear(),
      month: parsed.getMonth() + 1,
      day: parsed.getDate(),
      hasTime: true,
      dateObj: parsed,
    };
  }
}

export function formatBlacklistBsDate(value: string | null | undefined): string {
  const raw = asText(value);
  if (!raw) return '—';

  const ascii = toEnglishDigits(raw).trim();
  const bsMatch = /^(20[5-9]\d)[-/](\d{1,2})[-/](\d{1,2})/u.exec(ascii);
  if (bsMatch) {
    const formatted = `${bsMatch[1]}-${pad2(Number.parseInt(bsMatch[2], 10))}-${pad2(Number.parseInt(bsMatch[3], 10))}`;
    return toNepaliDigits(formatted);
  }

  const adParts = parseGregorianParts(ascii);
  if (!adParts) return toNepaliDigits(raw);

  try {
    const bs = gregorianToBikramSambat(new Date(adParts.year, adParts.month - 1, adParts.day));
    return toNepaliDigits(`${bs.year}-${pad2(bs.month)}-${pad2(bs.day)}`);
  } catch {
    return toNepaliDigits(`${adParts.year}-${pad2(adParts.month)}-${pad2(adParts.day)}`);
  }
}

export function formatBlacklistAdDate(value: string | null | undefined, includeTime = false): string {
  const raw = asText(value);
  if (!raw) return '';

  const adParts = parseGregorianParts(raw);
  if (!adParts || !adParts.dateObj) return '';

  const dateLabel = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: NEPAL_TIME_ZONE,
  }).format(adParts.dateObj);

  if (!includeTime || !adParts.hasTime) {
    return dateLabel;
  }

  const timeLabel = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: NEPAL_TIME_ZONE,
  }).format(adParts.dateObj);

  return `${dateLabel}, ${timeLabel}`;
}

function readSnapshotTags(node: JsonRecord, snapshot: JsonRecord | null): string[] {
  const metadata = asRecord(snapshot?.metadata);
  const opMetadata = asRecord(snapshot?.operationalMetadata ?? snapshot?.operational_metadata);
  const rawTags = node.tags ?? snapshot?.tags ?? metadata?.tags ?? opMetadata?.tags;
  if (!Array.isArray(rawTags)) return [];
  return rawTags.map((tag) => asText(tag).toLocaleLowerCase()).filter(Boolean);
}

interface NodeBlacklistState {
  isBlacklisted: boolean;
  reason: string | null;
  at: string | null;
  removalReason: string | null;
  actor: string | null;
}

function readNodeBlacklistState(node: JsonRecord): NodeBlacklistState {
  const snapshot = asRecord(node.snapshot);
  const metadata = asRecord(snapshot?.metadata);
  const opMetadata = asRecord(snapshot?.operationalMetadata ?? snapshot?.operational_metadata);
  const statusText = asText(snapshot?.status).toUpperCase();
  const tags = new Set(readSnapshotTags(node, snapshot));

  const isBlacklisted = Boolean(
    snapshot?.isBlacklisted === true
    || snapshot?.is_blacklisted === true
    || metadata?.isBlacklisted === true
    || opMetadata?.isBlacklisted === true
    || statusText === 'BLACKLISTED'
    || tags.has('blacklisted')
    || tags.has('कालोसूची'),
  );

  const reason = normalizeReason(
    snapshot?.blacklistedReason
    ?? snapshot?.blacklisted_reason
    ?? opMetadata?.blacklistedReason
    ?? metadata?.blacklistedReason
    ?? opMetadata?.reason
    ?? metadata?.reason,
  );
  const at = normalizeReason(
    snapshot?.blacklistedAt
    ?? snapshot?.blacklisted_at
    ?? opMetadata?.blacklistedAt
    ?? metadata?.blacklistedAt
    ?? node.timestamp,
  );
  const removalReason = normalizeReason(
    snapshot?.blacklistRemovalReason
    ?? snapshot?.blacklist_removal_reason
    ?? opMetadata?.blacklistRemovalReason
    ?? metadata?.blacklistRemovalReason,
  );
  const actor = normalizeReason(
    node.changedBy
    ?? node.changed_by
    ?? opMetadata?.blacklistedBy
    ?? metadata?.blacklistedBy
    ?? snapshot?.blacklistedBy
    ?? opMetadata?.performedBy
    ?? metadata?.performedBy
    ?? snapshot?.performedBy,
  );

  return { isBlacklisted, reason, at, removalReason, actor };
}

function hasExplicitBlacklistChange(node: JsonRecord): boolean {
  const nodeReason = asText(node.reason).toLocaleLowerCase();
  if (nodeReason.includes('blacklist')) return true;

  const changedFields = Array.isArray(node.changedFields) ? node.changedFields : [];
  for (const entry of changedFields) {
    const record = asRecord(entry);
    const field = asText(record?.field).toLocaleLowerCase();
    if (field === 'isblacklisted' || field === 'blacklistedreason' || field === 'blacklistedat' || field === 'blacklistremovalreason') {
      return true;
    }
    if (field === 'metadata' || field === 'operationalmetadata') {
      const before = asRecord(record?.before);
      const after = asRecord(record?.after);
      if (
        before?.isBlacklisted !== after?.isBlacklisted
        || asText(before?.blacklistedReason) !== asText(after?.blacklistedReason)
        || asText(before?.blacklistedAt) !== asText(after?.blacklistedAt)
        || asText(before?.blacklistRemovalReason) !== asText(after?.blacklistRemovalReason)
      ) {
        return true;
      }
    }
  }
  return false;
}

function extractHistoryNodes(payload: unknown): JsonRecord[] {
  const root = asRecord(payload);
  if (!root) return [];
  const data = asRecord(root.data ?? root.Data) ?? root;
  const inner = asRecord(data.inner_content ?? data.innerContent) ?? data;

  const head = asRecord(inner.head);
  if (!head) return [];

  const collected: JsonRecord[] = [];
  const visited = new Set<object>();
  let cursor: JsonRecord | null = head;

  while (cursor && collected.length < MAX_HISTORY_NODES) {
    if (visited.has(cursor)) break;
    visited.add(cursor);
    collected.push(cursor);
    cursor = asRecord(cursor.next);
  }

  return collected.reverse();
}

function buildFallbackSummary(record: VehicleBlacklistRecord): BlacklistHistorySummary {
  const events: BlacklistHistoryEvent[] = [];
  const hasAddedEvidence = record.isBlacklisted || Boolean(record.blacklistedAt) || Boolean(record.blacklistedReason);
  if (hasAddedEvidence) {
    events.push({
      id: `fallback-add-${record.id}`,
      action: 'ADDED',
      reason: record.blacklistedReason ?? null,
      performedBy: record.blacklistedBy ?? record.performedBy ?? null,
      timestamp: record.blacklistedAt ?? null,
    });
  }
  if (!record.isBlacklisted && record.blacklistRemovalReason) {
    events.unshift({
      id: `fallback-remove-${record.id}`,
      action: 'REMOVED',
      reason: record.blacklistRemovalReason,
      performedBy: record.performedBy ?? null,
      timestamp: null,
    });
  }

  const addedTimestamps = events
    .filter((event) => event.action === 'ADDED' && Boolean(event.timestamp))
    .map((event) => event.timestamp as string);

  return {
    totalBlacklisted: events.filter((event) => event.action === 'ADDED').length,
    totalRemoved: events.filter((event) => event.action === 'REMOVED').length,
    firstBlacklistedAt: addedTimestamps[0] ?? record.blacklistedAt ?? null,
    lastBlacklistedAt: addedTimestamps[addedTimestamps.length - 1] ?? record.blacklistedAt ?? null,
    events,
    source: 'fallback',
  };
}

function compareTimestamps(left: string | null, right: string | null): number {
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  const leftMs = Date.parse(left);
  const rightMs = Date.parse(right);
  if (Number.isFinite(leftMs) && Number.isFinite(rightMs)) {
    return leftMs - rightMs;
  }
  return left.localeCompare(right);
}

export function parseVehicleBlacklistHistory(
  payload: unknown,
  fallbackRecord: VehicleBlacklistRecord,
): BlacklistHistorySummary {
  const chronologicalNodes = extractHistoryNodes(payload);
  if (chronologicalNodes.length === 0) {
    return buildFallbackSummary(fallbackRecord);
  }

  const events: BlacklistHistoryEvent[] = [];
  let previousState: NodeBlacklistState | null = null;

  for (let index = 0; index < chronologicalNodes.length; index += 1) {
    const node = chronologicalNodes[index];
    const currentState = readNodeBlacklistState(node);
    const nodeId = asText(node.nodeId) || `node-${asText(node.sequence) || index}`;
    const nodeTimestamp = normalizeReason(node.timestamp);
    const nodeReason = normalizeReason(node.reason);

    if (previousState === null) {
      if (currentState.isBlacklisted) {
        events.push({
          id: `${nodeId}-added`,
          action: 'ADDED',
          reason: currentState.reason ?? (!isGenericReason(nodeReason) ? nodeReason : null),
          performedBy: currentState.actor,
          timestamp: currentState.at ?? nodeTimestamp,
        });
      }
      previousState = currentState;
      continue;
    }

    if (!previousState.isBlacklisted && currentState.isBlacklisted) {
      events.push({
        id: `${nodeId}-added`,
        action: 'ADDED',
        reason: currentState.reason ?? (!isGenericReason(nodeReason) ? nodeReason : null),
        performedBy: currentState.actor,
        timestamp: currentState.at ?? nodeTimestamp,
      });
    } else if (previousState.isBlacklisted && !currentState.isBlacklisted) {
      events.push({
        id: `${nodeId}-removed`,
        action: 'REMOVED',
        reason: currentState.removalReason ?? (!isGenericReason(nodeReason) ? nodeReason : null),
        performedBy: currentState.actor,
        timestamp: nodeTimestamp ?? currentState.at,
      });
    } else if (
      previousState.isBlacklisted
      && currentState.isBlacklisted
      && hasExplicitBlacklistChange(node)
      && (
        currentState.reason !== previousState.reason
        || currentState.at !== previousState.at
        || (nodeReason?.toLocaleLowerCase().includes('blacklist') ?? false)
      )
    ) {
      events.push({
        id: `${nodeId}-added`,
        action: 'ADDED',
        reason: currentState.reason ?? (!isGenericReason(nodeReason) ? nodeReason : null),
        performedBy: currentState.actor,
        timestamp: currentState.at ?? nodeTimestamp,
      });
    }

    previousState = currentState;
  }

  if (events.length === 0) {
    return buildFallbackSummary(fallbackRecord);
  }

  const addedEvents = events.filter((event) => event.action === 'ADDED');
  const removedEvents = events.filter((event) => event.action === 'REMOVED');
  const sortedAddedTimestamps = addedEvents
    .map((event) => event.timestamp)
    .filter((ts): ts is string => Boolean(ts))
    .sort(compareTimestamps);

  return {
    totalBlacklisted: addedEvents.length,
    totalRemoved: removedEvents.length,
    firstBlacklistedAt: sortedAddedTimestamps[0] ?? fallbackRecord.blacklistedAt ?? null,
    lastBlacklistedAt: sortedAddedTimestamps[sortedAddedTimestamps.length - 1] ?? fallbackRecord.blacklistedAt ?? null,
    events: [...events].reverse(),
    source: 'history',
  };
}
