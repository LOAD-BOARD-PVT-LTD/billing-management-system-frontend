import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
  asRecord,
  parseJsonIfString,
  unwrapResourceRows,
  type JsonRecord,
} from '@/lib/api/resource-utils';

export interface SmsTemplateV1 {
  id: string;
  name: string;
  smsType: string;
  content: string;
  active: boolean;
  raw: JsonRecord;
}

export interface SmsTemplatePayload {
  receiver: string;
  smsType?: string;
  templateId?: string;
  vehicleNumber?: string;
  sanghBranch?: string;
  amount?: number;
  expiryBs?: string;
  [key: string]: unknown;
}

export interface SmsRawPayload {
  receiver: string;
  message: string;
}

export interface SmsPreviewResult {
  message: string;
  receiver: string;
  templateId: string;
  raw: JsonRecord;
}

export interface SmsSendResult {
  shootId: string;
  contacts: string;
  message: string;
  rawResponse: string;
  raw: JsonRecord;
}

export interface BulkSmsVehicleInput {
  vehicleNumber: string;
  vehicleId: string;
  amount: string;
}

export interface BulkSmsV1Payload {
  templateId: string;
  fiscalYear: string;
  vehicles: BulkSmsVehicleInput[];
}

export interface BulkSmsV1Result {
  success: boolean;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  totalRequested: number;
  message: string;
  results: JsonRecord[];
  raw: JsonRecord;
}

function readString(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

export function normalizeSmsTemplateV1(input: unknown, index = 0): SmsTemplateV1 {
  const record = asRecord(parseJsonIfString(input)) ?? {};
  return {
    id: readString(record, ['id', 'templateId', 'template_id']) || `template-${index + 1}`,
    name: readString(record, ['name', 'title', 'label']) || readString(record, ['id', 'templateId'], 'SMS Template'),
    smsType: readString(record, ['smsType', 'sms_type', 'type'], 'GENERAL'),
    content: readString(record, ['content', 'message', 'template', 'body']),
    active: record.active !== false && record.isActive !== false && record.status !== 'INACTIVE',
    raw: record,
  };
}

export async function fetchSmsTemplatesV1(signal?: AbortSignal): Promise<SmsTemplateV1[]> {
  const payload = await apiClient.get<unknown>(endpoints.sms.templates, { signal });
  return unwrapResourceRows(payload).map((row, index) => normalizeSmsTemplateV1(row, index));
}

export async function fetchSmsTemplateByIdV1(
  templateId: string,
  signal?: AbortSignal,
): Promise<SmsTemplateV1> {
  const payload = await apiClient.get<unknown>(endpoints.sms.templateById(templateId), { signal });
  const parsed = asRecord(parseJsonIfString(payload)) ?? {};
  const data = asRecord(parseJsonIfString(parsed.data ?? parsed.Data)) ?? parsed;
  return normalizeSmsTemplateV1(data);
}

export async function previewSmsV1(payload: SmsTemplatePayload): Promise<SmsPreviewResult> {
  const response = await apiClient.post<unknown>(endpoints.sms.preview, payload);
  const parsed = asRecord(parseJsonIfString(response)) ?? {};
  const data = asRecord(parseJsonIfString(parsed.data ?? parsed.Data)) ?? parsed;
  return {
    message: readString(data, ['message', 'preview', 'renderedMessage', 'rendered_message', 'content']),
    receiver: readString(data, ['receiver', 'to'], payload.receiver),
    templateId: readString(data, ['templateId', 'template_id'], payload.templateId ?? ''),
    raw: data,
  };
}

export function parseSmsSendResponse(response: unknown, fallbackReceiver = ''): SmsSendResult {
  const parsed = asRecord(parseJsonIfString(response)) ?? {};
  const data = asRecord(parseJsonIfString(parsed.data ?? parsed.Data)) ?? parsed;
  const shootId = readString(data, ['shoot_id', 'shootId']);
  const contacts = readString(data, ['contacts', 'receiver', 'to'], fallbackReceiver);
  const message = readString(data, ['message', 'renderedMessage', 'rendered_message']);
  const rawResponse = readString(data, ['raw_response', 'rawResponse']);
  const explicitError = readString(data, ['error']);

  if (
    data.success === false
    || (explicitError && !shootId && !rawResponse)
    || (!shootId && !rawResponse && !(contacts && message) && data.success !== true)
  ) {
    throw new Error(
      readString(data, ['error', 'message']) || 'SMS पठाउन असफल भयो।',
    );
  }

  return {
    shootId,
    contacts,
    message,
    rawResponse,
    raw: data,
  };
}

function readOptionalCount(record: JsonRecord | null, keys: readonly string[]): number | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return Math.max(0, Math.trunc(value));
    }
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) {
        return Math.max(0, Math.trunc(parsed));
      }
    }
  }
  return null;
}

export function parseBulkSmsResponse(
  response: unknown,
  fallbackTotal = 0,
): BulkSmsV1Result {
  const parsed = asRecord(parseJsonIfString(response)) ?? {};
  const data = asRecord(parseJsonIfString(parsed.data ?? parsed.Data)) ?? parsed;
  const rawResults = Array.isArray(data.results)
    ? data.results
    : Array.isArray(parsed.results)
      ? parsed.results
      : [];
  const results = rawResults
    .map((entry) => asRecord(parseJsonIfString(entry)))
    .filter((entry): entry is JsonRecord => entry !== null);

  let sentCount = readOptionalCount(data, ['sentCount', 'sent_count', 'sent', 'successCount', 'success_count'])
    ?? readOptionalCount(parsed, ['sentCount', 'sent_count', 'sent', 'successCount', 'success_count']);
  let failedCount = readOptionalCount(data, ['failedCount', 'failed_count', 'failed', 'failureCount', 'failure_count'])
    ?? readOptionalCount(parsed, ['failedCount', 'failed_count', 'failed', 'failureCount', 'failure_count']);
  let skippedCount = readOptionalCount(data, ['skippedCount', 'skipped_count', 'skipped'])
    ?? readOptionalCount(parsed, ['skippedCount', 'skipped_count', 'skipped']);

  if (sentCount === null && results.length > 0) {
    sentCount = results.filter((item) => {
      const status = readString(item, ['status', 'outcome']).toUpperCase();
      return item.success === true || status === 'SENT' || status === 'SUCCESS' || status === 'OK';
    }).length;
  }
  if (failedCount === null && results.length > 0) {
    failedCount = results.filter((item) => {
      const status = readString(item, ['status', 'outcome']).toUpperCase();
      return item.success === false || status === 'FAILED' || status === 'FAIL' || status === 'ERROR';
    }).length;
  }
  if (skippedCount === null && results.length > 0) {
    skippedCount = results.filter((item) => {
      const status = readString(item, ['status', 'outcome']).toUpperCase();
      return status === 'SKIPPED' || status === 'SKIP';
    }).length;
  }

  const explicitError = readString(data, ['error']) || readString(parsed, ['error']);
  const explicitMessage = readString(data, ['message']) || readString(parsed, ['message']);
  const isExplicitFailure = data.success === false || parsed.success === false;
  const resolvedSent = sentCount ?? (isExplicitFailure ? 0 : fallbackTotal);
  const resolvedFailed = failedCount ?? (isExplicitFailure && resolvedSent === 0 ? fallbackTotal : 0);
  const resolvedSkipped = skippedCount ?? 0;

  if (isExplicitFailure && resolvedSent === 0) {
    throw new Error(explicitError || explicitMessage || 'Bulk SMS पठाउन असफल भयो।');
  }

  return {
    success: !isExplicitFailure || resolvedSent > 0,
    sentCount: resolvedSent,
    failedCount: resolvedFailed,
    skippedCount: resolvedSkipped,
    totalRequested: Math.max(fallbackTotal, resolvedSent + resolvedFailed + resolvedSkipped),
    message: explicitMessage,
    results,
    raw: data,
  };
}

export function sendSmsV1<T = unknown>(payload: SmsTemplatePayload): Promise<T> {
  return apiClient.post<T>(endpoints.sms.send, payload);
}

export async function sendBulkSmsV1(payload: BulkSmsV1Payload): Promise<BulkSmsV1Result> {
  const response = await apiClient.post<unknown>(endpoints.sms.sendBulk, payload);
  return parseBulkSmsResponse(response, payload.vehicles.length);
}

export function sendRawSmsV1<T = unknown>(payload: SmsRawPayload): Promise<T> {
  return apiClient.post<T>(endpoints.sms.sendRaw, payload);
}
