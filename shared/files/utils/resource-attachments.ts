import { parseStoredFileReferences } from '@/shared/files/schemas/file.schema';
import type { StoredFileReference } from '@/shared/files/types/file.types';
import { toStoredFileReference } from '@/shared/files/utils/file-url';

export function dedupeFileReferences(files: readonly StoredFileReference[]): StoredFileReference[] {
  const seen = new Set<string>();
  const result: StoredFileReference[] = [];

  for (const file of files) {
    const normalized = toStoredFileReference(file);
    if (!normalized.storedName.trim() || !normalized.url.trim()) continue;
    const key = `${normalized.id}:${normalized.storedName.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }

  return result;
}

export function extractResourceAttachments(
  record: Record<string, unknown> | null | undefined,
  key = 'attachments',
): StoredFileReference[] {
  if (!record) return [];
  return dedupeFileReferences(parseStoredFileReferences(record[key]));
}

export function withResourceAttachments<T extends Record<string, unknown>>(
  container: T,
  attachments: readonly StoredFileReference[],
  key = 'attachments',
): T {
  const normalized = dedupeFileReferences(attachments);
  const next: Record<string, unknown> = { ...container };

  if (normalized.length > 0) {
    next[key] = normalized;
  } else {
    delete next[key];
  }

  return next as T;
}

export function buildMetadataWithAttachments(
  metadata: Record<string, unknown>,
  attachments: readonly StoredFileReference[],
  key: 'attachments' | 'insuranceAttachments' = 'attachments',
): Record<string, unknown> {
  return withResourceAttachments(metadata, attachments, key);
}
