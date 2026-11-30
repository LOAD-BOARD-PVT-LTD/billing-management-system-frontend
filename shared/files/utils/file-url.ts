import type {
  FilePreviewKind,
  StoredFileReference,
  UploadedFileReference,
} from '@/shared/files/types/file.types';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg']);
const PDF_EXTENSIONS = new Set(['.pdf']);

function normalizeHttpBaseUrl(rawBaseUrl?: string): string {
  const candidate = (rawBaseUrl ?? process.env.NEXT_PUBLIC_FILE_BASE_URL ?? '').trim();
  if (!candidate) return '';
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString().replace(/\/+$/u, '');
  } catch {
    return '';
  }
}

export function buildPublicFilePath(storedName: string): string {
  return `/files/${encodeURIComponent(storedName.trim())}`;
}

export function buildPublicUploadPath(storedName: string): string {
  return `/uploads/${encodeURIComponent(storedName.trim())}`;
}

export function extractFilenameFromFileUrl(urlOrFilename: string): string | null {
  const trimmed = urlOrFilename.trim();
  if (!trimmed) return null;

  let pathname = trimmed;
  if (/^https?:\/\//iu.test(trimmed)) {
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return null;
    }
  } else {
    pathname = trimmed.split(/[?#]/u)[0] ?? '';
  }

  pathname = pathname.replace(/^\/+backend-api/iu, '');
  const matchedPrefix = /^\/?(?:files|uploads)\/([^/?#]+)$/u.exec(pathname);
  const rawSegment = matchedPrefix?.[1] ?? (!pathname.includes('/') ? pathname : null);
  if (!rawSegment) return null;

  try {
    const decoded = decodeURIComponent(rawSegment).trim();
    if (!decoded || decoded.includes('..') || decoded.includes('/') || decoded.includes('\\')) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

const UNSAFE_URL_SCHEME = /^\s*(?:javascript|data|vbscript):/iu;

export function resolvePublicFileUrl(
  fileOrUrl: Pick<StoredFileReference, 'storedName' | 'url'> | string,
  options?: { publicBaseUrl?: string },
): string {
  const rawUrl = typeof fileOrUrl === 'string' ? fileOrUrl.trim() : fileOrUrl.url.trim();
  const storedName = typeof fileOrUrl === 'string' ? '' : fileOrUrl.storedName.trim();
  const baseUrl = normalizeHttpBaseUrl(options?.publicBaseUrl);

  if (rawUrl.startsWith('//') || UNSAFE_URL_SCHEME.test(rawUrl)) {
    return storedName ? (baseUrl ? `${baseUrl}${buildPublicFilePath(storedName)}` : buildPublicFilePath(storedName)) : '';
  }

  if (/^https?:\/\//iu.test(rawUrl)) {
    return rawUrl;
  }

  let normalizedPath = rawUrl.replace(/^\/+backend-api(?=\/)/iu, '');
  if (normalizedPath.startsWith('//')) {
    normalizedPath = '';
  }
  if (!normalizedPath && storedName) {
    normalizedPath = buildPublicFilePath(storedName);
  } else if (normalizedPath && !normalizedPath.startsWith('/')) {
    normalizedPath = buildPublicFilePath(normalizedPath);
  } else if (normalizedPath === '/' && storedName) {
    normalizedPath = buildPublicFilePath(storedName);
  }

  if (!normalizedPath) return '';
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

export function toStoredFileReference(
  file: Pick<StoredFileReference, 'id' | 'storedName' | 'url'>,
): StoredFileReference {
  return {
    id: file.id,
    storedName: file.storedName,
    url: file.url,
  };
}

export function getFileDisplayName(
  file: Pick<UploadedFileReference, 'storedName' | 'url' | 'originalName'> | string,
): string {
  if (typeof file === 'string') {
    return extractFilenameFromFileUrl(file) ?? file;
  }
  const original = file.originalName?.trim();
  if (original) return original;
  const stored = file.storedName?.trim();
  if (stored) return stored;
  return extractFilenameFromFileUrl(file.url) ?? file.url;
}

function getFileExtension(nameOrUrl: string): string {
  const clean = nameOrUrl.split(/[?#]/u)[0] ?? '';
  const dotIndex = clean.lastIndexOf('.');
  if (dotIndex < 0) return '';
  return clean.slice(dotIndex).toLowerCase();
}

export function getFilePreviewKind(
  file: Pick<UploadedFileReference, 'storedName' | 'url' | 'mimeType'> | string,
): FilePreviewKind {
  if (typeof file !== 'string') {
    const mime = file.mimeType?.trim().toLowerCase() ?? '';
    if (mime.startsWith('image/')) return 'image';
    if (mime === 'application/pdf') return 'pdf';
  }

  const targetName = typeof file === 'string'
    ? file
    : (file.storedName || file.url || '');
  const ext = getFileExtension(targetName);
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (PDF_EXTENSIONS.has(ext)) return 'pdf';
  return 'other';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}
