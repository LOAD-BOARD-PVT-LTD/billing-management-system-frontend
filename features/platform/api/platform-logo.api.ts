import { endpoints } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/errors';
import { buildApiUrl } from '@/lib/api/request';
import { asRecord, parseJsonIfString } from '@/lib/api/resource-utils';
import { authenticatedFetch } from '@/lib/authentication/authenticated-fetch';
import {
  extractFilenameFromFileUrl,
  parseFileUploadResponse,
  validateFile,
  type UploadedFileReference,
} from '@/shared/files';

export const TENANT_LOGO_ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
] as const;

export const TENANT_LOGO_ALLOWED_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
] as const;

export const TENANT_LOGO_MAX_SIZE_BYTES = 5 * 1024 * 1024;

export interface UploadTenantSanghLogoInput {
  sanghBranch: string;
  file: File;
  signal?: AbortSignal;
}

function extractErrorDetail(bodyText: string): string | undefined {
  if (!bodyText) return undefined;
  try {
    const parsed = JSON.parse(bodyText) as {
      detail?: string;
      message?: string;
      error?: { message?: string } | string;
    };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
    if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
      return parsed.error.message;
    }
    return parsed.detail ?? parsed.message ?? bodyText;
  } catch {
    return bodyText;
  }
}

function readString(record: Record<string, unknown> | null, keys: readonly string[]): string {
  if (!record) return '';
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

function readPositiveInt(record: Record<string, unknown> | null, keys: readonly string[]): number | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
      return value;
    }
    if (typeof value === 'string' && /^\d+$/u.test(value.trim())) {
      const parsed = Number.parseInt(value.trim(), 10);
      if (parsed > 0) return parsed;
    }
  }
  return null;
}

function normalizeTenantLogoUploadPayload(
  payload: unknown,
  fallbackFileName: string,
): UploadedFileReference {
  const root = asRecord(parseJsonIfString(payload));
  if (root?.success === false) {
    const message = readString(root, ['message', 'detail', 'error']) || 'संघको लोगो अपलोड असफल भयो।';
    throw new Error(message);
  }

  const dataNode = asRecord(parseJsonIfString(root?.data ?? root?.Data ?? root?.result ?? root?.Result));
  const candidates = [
    dataNode ? asRecord(dataNode.file) : null,
    root ? asRecord(root.file) : null,
    dataNode,
    root,
  ].filter((candidate): candidate is Record<string, unknown> => candidate !== null);

  for (const candidate of candidates) {
    const explicitLogoUrl = readString(candidate, ['logoUrl', 'logo_url']);
    try {
      const parsed = parseFileUploadResponse(candidate);
      const hasUrlField = typeof candidate.url === 'string' && candidate.url.trim().length > 0;
      return {
        ...parsed,
        ...(!hasUrlField && explicitLogoUrl ? { url: explicitLogoUrl } : {}),
      };
    } catch {
      // Try normalized field fallback below.
    }

    const urlCandidate = readString(candidate, ['logoUrl', 'logo_url', 'url', 'fileUrl', 'file_url', 'path']);
    const storedNameCandidate = readString(candidate, [
      'storedName',
      'stored_name',
      'filename',
      'fileName',
      'file_name',
    ]);
    const idCandidate = readPositiveInt(candidate, ['id', 'fileId', 'file_id', 'ID']);

    if (urlCandidate || storedNameCandidate) {
      const extractedStoredName = storedNameCandidate
        || (urlCandidate ? extractFilenameFromFileUrl(urlCandidate) : null)
        || fallbackFileName;
      const resolvedUrl = urlCandidate || `/files/${encodeURIComponent(extractedStoredName)}`;
      return {
        id: idCandidate ?? 1,
        storedName: extractedStoredName,
        url: resolvedUrl,
      };
    }
  }

  throw new Error('संघको लोगो अपलोड प्रतिक्रियाको ढाँचा मान्य छैन।');
}

export async function uploadTenantSanghLogo(
  input: UploadTenantSanghLogoInput,
): Promise<UploadedFileReference> {
  const trimmedBranch = input.sanghBranch.trim();
  if (!trimmedBranch || trimmedBranch.toLowerCase() === 'all') {
    throw new ApiError('लोगो अपलोड गर्न मान्य Sangh Branch आवश्यक छ।', 400);
  }

  const validationError = validateFile(input.file, {
    allowedMimeTypes: [...TENANT_LOGO_ALLOWED_MIME_TYPES],
    allowedExtensions: [...TENANT_LOGO_ALLOWED_EXTENSIONS],
    maxSizeBytes: TENANT_LOGO_MAX_SIZE_BYTES,
  });
  if (validationError) {
    throw new ApiError(validationError.message, 400, validationError.message);
  }

  const formData = new FormData();
  formData.append('sanghBranch', trimmedBranch);
  formData.append('file', input.file, input.file.name);

  const url = buildApiUrl(endpoints.platform.uploadLogo);
  const response = await authenticatedFetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
    },
    body: formData,
    signal: input.signal,
  });

  const responseText = await response.text();
  if (!response.ok) {
    const detail = extractErrorDetail(responseText);
    throw new ApiError(
      `संघ लोगो अपलोड असफल (${response.status})${detail ? `: ${detail.slice(0, 300)}` : ''}`,
      response.status,
      detail,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = responseText ? (JSON.parse(responseText) as unknown) : {};
  } catch {
    throw new ApiError('संघ लोगो अपलोड प्रतिक्रिया JSON ढाँचामा छैन।', response.status, responseText);
  }

  const fileRef = normalizeTenantLogoUploadPayload(parsedJson, input.file.name);
  return {
    ...fileRef,
    originalName: input.file.name,
    mimeType: input.file.type || undefined,
    size: input.file.size,
  };
}
