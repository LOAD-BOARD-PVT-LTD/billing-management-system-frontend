import type { FileValidationError, FileValidationOptions } from '@/shared/files/types/file.types';

export const DEFAULT_MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_FILES = 10;

export const DEFAULT_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
] as const;

export const DEFAULT_ALLOWED_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.pdf',
] as const;

function getExtension(filename: string): string {
  const dotIndex = filename.lastIndexOf('.');
  if (dotIndex < 0) return '';
  return filename.slice(dotIndex).toLowerCase();
}

function hasUnsafeFilename(filename: string): boolean {
  const trimmed = filename.trim();
  if (!trimmed) return true;
  if (trimmed.includes('\0') || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    return true;
  }
  return false;
}

export function validateFile(
  file: Pick<File, 'name' | 'size' | 'type'>,
  options: FileValidationOptions = {},
): FileValidationError | null {
  const fileName = file.name || 'file';

  if (hasUnsafeFilename(file.name)) {
    return {
      code: 'INVALID_FILENAME',
      fileName,
      message: `${fileName}: फाइलको नाम मान्य छैन।`,
    };
  }

  if (file.size <= 0) {
    return {
      code: 'EMPTY_FILE',
      fileName,
      message: `${fileName}: खाली फाइल अपलोड गर्न सकिँदैन।`,
    };
  }

  const maxSizeBytes = options.maxSizeBytes ?? DEFAULT_MAX_FILE_SIZE_BYTES;
  if (file.size > maxSizeBytes) {
    const maxMb = Math.round((maxSizeBytes / (1024 * 1024)) * 10) / 10;
    return {
      code: 'FILE_TOO_LARGE',
      fileName,
      message: `${fileName}: फाइलको आकार अधिकतम सीमा (${maxMb} MB) भन्दा बढी छ।`,
    };
  }

  const allowedMimeTypes = options.allowedMimeTypes ?? DEFAULT_ALLOWED_MIME_TYPES;
  const allowedExtensions = options.allowedExtensions ?? DEFAULT_ALLOWED_EXTENSIONS;
  const normalizedMime = file.type.trim().toLowerCase();
  const extension = getExtension(file.name);

  const mimeAllowed = allowedMimeTypes.length === 0
    || (normalizedMime !== '' && allowedMimeTypes.some((mime) => mime.toLowerCase() === normalizedMime));
  const extensionAllowed = allowedExtensions.length === 0
    || (extension !== '' && allowedExtensions.some((ext) => ext.toLowerCase() === extension));

  // If browser omits file.type, fall back to extension check when extensions are configured.
  const isTypeValid = normalizedMime
    ? (mimeAllowed || extensionAllowed)
    : extensionAllowed;

  if (!isTypeValid) {
    return {
      code: 'UNSUPPORTED_TYPE',
      fileName,
      message: `${fileName}: यो फाइल प्रकार समर्थित छैन (समर्थित: PDF, JPG, PNG, WEBP, GIF)।`,
    };
  }

  return null;
}

export function validateFiles<T extends Pick<File, 'name' | 'size' | 'type'>>(
  files: readonly T[],
  options: FileValidationOptions & { existingCount?: number } = {},
): { valid: T[]; errors: FileValidationError[] } {
  const valid: T[] = [];
  const errors: FileValidationError[] = [];
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const existingCount = Math.max(0, options.existingCount ?? 0);

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (existingCount + valid.length >= maxFiles) {
      errors.push({
        code: 'MAX_FILES_EXCEEDED',
        fileName: file.name || 'file',
        message: `अधिकतम ${maxFiles} वटा फाइल मात्र संलग्न गर्न सकिन्छ।`,
        fileIndex: index,
      });
      continue;
    }

    const validationError = validateFile(file, options);
    if (validationError) {
      errors.push({
        ...validationError,
        fileIndex: index,
      });
      continue;
    }

    valid.push(file);
  }

  return { valid, errors };
}

export function buildAcceptAttribute(
  options?: Pick<FileValidationOptions, 'allowedMimeTypes' | 'allowedExtensions'>,
): string | undefined {
  const mimeTypes = options?.allowedMimeTypes ?? DEFAULT_ALLOWED_MIME_TYPES;
  const extensions = options?.allowedExtensions ?? DEFAULT_ALLOWED_EXTENSIONS;
  const combined = [...new Set([...mimeTypes, ...extensions].map((item) => item.trim()).filter(Boolean))];
  return combined.length > 0 ? combined.join(',') : undefined;
}
