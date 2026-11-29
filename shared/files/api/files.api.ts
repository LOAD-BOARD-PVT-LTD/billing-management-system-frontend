import { getAccessToken, removeAccessToken } from '@/features/auth/api/token-storage';
import { endpoints } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/errors';
import { buildApiUrl } from '@/lib/api/request';
import { authenticatedFetch } from '@/lib/authentication/authenticated-fetch';
import { parseFileUploadResponse } from '@/shared/files/schemas/file.schema';
import type {
  FileUploadProgress,
  UploadFileMode,
  UploadFileOptions,
  UploadMultipleFilesOptions,
  UploadMultipleFilesResult,
  UploadedFileReference,
} from '@/shared/files/types/file.types';
import { validateFile, validateFiles } from '@/shared/files/utils/file-validation';

function handleUnauthorizedIfNeeded(status: number, token: string | null) {
  if (status === 401 && token) {
    removeAccessToken();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }
  }
}

function extractErrorDetail(bodyText: string): string | undefined {
  if (!bodyText) return undefined;
  try {
    const parsed = JSON.parse(bodyText) as {
      detail?: string;
      message?: string;
      error?: { message?: string };
    };
    return parsed.error?.message ?? parsed.detail ?? parsed.message ?? bodyText;
  } catch {
    return bodyText;
  }
}

function createUploadBody(
  file: File,
  mode: UploadFileMode,
): { body: FormData | File; headers: Record<string, string> } {
  if (mode === 'binary') {
    return {
      body: file,
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
      },
    };
  }

  const formData = new FormData();
  formData.append('file', file, file.name);
  return {
    body: formData,
    headers: {},
  };
}

function uploadWithXhr(
  url: string,
  file: File,
  mode: UploadFileMode,
  token: string | null,
  onProgress: (progress: FileUploadProgress) => void,
  signal?: AbortSignal,
): Promise<{ status: number; responseText: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      xhr.abort();
      cleanup();
      reject(new DOMException('फाइल अपलोड रद्द गरियो।', 'AbortError'));
    };

    if (signal?.aborted) {
      handleAbort();
      return;
    }

    if (signal) {
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    xhr.open('POST', url);
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    const { body, headers } = createUploadBody(file, mode);
    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value);
    }

    xhr.upload.onprogress = (event) => {
      const total = event.lengthComputable && event.total > 0 ? event.total : file.size;
      const loaded = Math.min(event.loaded, total || event.loaded);
      const percentage = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
      onProgress({ loaded, total, percentage });
    };

    xhr.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      onProgress({ loaded: file.size, total: file.size, percentage: 100 });
      resolve({ status: xhr.status, responseText: xhr.responseText ?? '' });
    };

    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new ApiError('नेटवर्क समस्याका कारण फाइल अपलोड गर्न सकिएन।', 0));
    };

    xhr.onabort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('फाइल अपलोड रद्द गरियो।', 'AbortError'));
    };

    xhr.send(body);
  });
}

export async function uploadFile(
  file: File,
  options: UploadFileOptions = {},
): Promise<UploadedFileReference> {
  if (!options.skipValidation) {
    const validationError = validateFile(file, options.validation);
    if (validationError) {
      throw new ApiError(validationError.message, 400, validationError.message);
    }
  }

  const mode = options.mode ?? 'multipart';
  const url = buildApiUrl(endpoints.files.upload);
  const token = getAccessToken();

  let status: number;
  let responseText: string;

  if (options.onProgress && typeof XMLHttpRequest !== 'undefined') {
    const result = await uploadWithXhr(url, file, mode, token, options.onProgress, options.signal);
    status = result.status;
    responseText = result.responseText;
    handleUnauthorizedIfNeeded(status, token);
  } else {
    const { body, headers } = createUploadBody(file, mode);
    const response = await authenticatedFetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        ...headers,
      },
      body,
      signal: options.signal,
    });
    status = response.status;
    responseText = await response.text();
  }

  if (status < 200 || status >= 300) {
    const detail = extractErrorDetail(responseText);
    throw new ApiError(
      `फाइल अपलोड असफल (${status})${detail ? `: ${detail.slice(0, 300)}` : ''}`,
      status,
      detail,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = responseText ? (JSON.parse(responseText) as unknown) : {};
  } catch {
    throw new ApiError('फाइल अपलोड प्रतिक्रिया JSON ढाँचामा छैन।', status, responseText);
  }

  const fileRef = parseFileUploadResponse(parsedJson);
  return {
    ...fileRef,
    originalName: file.name,
    mimeType: file.type || undefined,
    size: file.size,
  };
}

export async function uploadFiles(
  files: readonly File[],
  options: UploadMultipleFilesOptions = {},
): Promise<UploadMultipleFilesResult> {
  const { valid, errors } = validateFiles(files, {
    ...options.validation,
    existingCount: options.existingCount,
  });

  const failed: Array<{ file: File; error: string }> = errors.map((err, index) => ({
    file: files[err.fileIndex ?? index] ?? new File([], err.fileName),
    error: err.message,
  }));

  if (valid.length === 0) {
    return { uploaded: [], failed };
  }

  const uploadedByIndex = new Map<number, UploadedFileReference>();
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 3, valid.length));
  let cursor = 0;

  const worker = async () => {
    while (cursor < valid.length) {
      if (options.signal?.aborted) break;
      const currentIndex = cursor;
      cursor += 1;
      const file = valid[currentIndex];
      try {
        const result = await uploadFile(file, {
          skipValidation: true,
          mode: options.mode,
          signal: options.signal,
          onProgress: options.onFileProgress
            ? (progress) => options.onFileProgress?.(file, currentIndex, progress)
            : undefined,
        });
        uploadedByIndex.set(currentIndex, result);
        options.onFileComplete?.(file, currentIndex, result);
      } catch (err) {
        const error = err instanceof Error ? err : new Error('फाइल अपलोड असफल भयो।');
        failed.push({ file, error: error.message });
        options.onFileError?.(file, currentIndex, error);
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const uploaded = valid
    .map((_, index) => uploadedByIndex.get(index))
    .filter((entry): entry is UploadedFileReference => entry !== undefined);

  return { uploaded, failed };
}
