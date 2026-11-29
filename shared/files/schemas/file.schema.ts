import { z } from 'zod';
import type { StoredFileReference } from '@/shared/files/types/file.types';

export const storedFileReferenceSchema = z.object({
  id: z.coerce.number().int().positive(),
  storedName: z.string().trim().min(1),
  url: z.string().trim().min(1),
});

export const fileUploadResponseSchema = z.object({
  success: z.boolean().optional(),
  id: z.coerce.number().int().positive(),
  storedName: z.string().trim().min(1),
  url: z.string().trim().optional(),
  sampleFiles: z.array(z.unknown()).optional(),
}).passthrough();

function unwrapUploadPayload(payload: unknown): unknown {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return payload;
  }

  const record = payload as Record<string, unknown>;
  if ('id' in record && 'storedName' in record) {
    return record;
  }

  for (const key of ['data', 'Data', 'result', 'Result']) {
    const nested = record[key];
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      return unwrapUploadPayload(nested);
    }
  }

  return record;
}

export function parseFileUploadResponse(payload: unknown): StoredFileReference {
  const unwrapped = unwrapUploadPayload(payload);
  if (
    unwrapped
    && typeof unwrapped === 'object'
    && !Array.isArray(unwrapped)
    && (unwrapped as Record<string, unknown>).success === false
  ) {
    const rawError = (unwrapped as Record<string, unknown>).message
      ?? (unwrapped as Record<string, unknown>).detail
      ?? 'फाइल अपलोड असफल भयो।';
    throw new Error(typeof rawError === 'string' ? rawError : 'फाइल अपलोड असफल भयो।');
  }

  const parsed = fileUploadResponseSchema.safeParse(unwrapped);
  if (!parsed.success) {
    throw new Error('फाइल अपलोड प्रतिक्रियाको ढाँचा मान्य छैन।');
  }

  const storedName = parsed.data.storedName.trim();
  const rawUrl = parsed.data.url?.trim() ?? '';
  const url = rawUrl || `/files/${encodeURIComponent(storedName)}`;

  return {
    id: parsed.data.id,
    storedName,
    url,
  };
}

export function parseStoredFileReference(value: unknown): StoredFileReference | null {
  const parsed = storedFileReferenceSchema.safeParse(value);
  if (!parsed.success) return null;
  return {
    id: parsed.data.id,
    storedName: parsed.data.storedName,
    url: parsed.data.url,
  };
}

export function parseStoredFileReferences(value: unknown): StoredFileReference[] {
  if (!Array.isArray(value)) return [];
  const references: StoredFileReference[] = [];
  for (const item of value) {
    const parsed = parseStoredFileReference(item);
    if (parsed) references.push(parsed);
  }
  return references;
}
