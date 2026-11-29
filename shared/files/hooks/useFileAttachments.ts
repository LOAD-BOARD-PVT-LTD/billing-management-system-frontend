'use client';

import { useCallback, useMemo, useState } from 'react';
import { useFileUpload } from '@/shared/files/hooks/useFileUpload';
import type {
  FileAttachmentResourceType,
  FileValidationOptions,
  StoredFileReference,
  UploadedFileReference,
} from '@/shared/files/types/file.types';
import { toStoredFileReference } from '@/shared/files/utils/file-url';

export interface UseFileAttachmentsOptions {
  resourceType?: FileAttachmentResourceType;
  value?: readonly UploadedFileReference[];
  initialFiles?: readonly UploadedFileReference[];
  onChange?: (files: UploadedFileReference[]) => void;
  validation?: FileValidationOptions;
  multiple?: boolean;
}

function mergeAttachments(
  current: readonly UploadedFileReference[],
  added: readonly UploadedFileReference[],
  multiple: boolean,
): UploadedFileReference[] {
  if (!multiple) {
    return added.length > 0 ? [added[added.length - 1]] : [...current];
  }

  const next = [...current];
  const seen = new Set(current.map((file) => `${file.id}:${file.storedName}`));
  for (const file of added) {
    const key = `${file.id}:${file.storedName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(file);
  }
  return next;
}

export function useFileAttachments(options: UseFileAttachmentsOptions = {}) {
  const {
    value,
    initialFiles = [],
    onChange,
    validation,
    multiple = true,
  } = options;

  const [uncontrolledFiles, setUncontrolledFiles] = useState<UploadedFileReference[]>(
    () => [...initialFiles],
  );
  const files = value ?? uncontrolledFiles;

  const commitFiles = useCallback(
    (nextFiles: UploadedFileReference[]) => {
      if (value === undefined) {
        setUncontrolledFiles(nextFiles);
      }
      onChange?.(nextFiles);
    },
    [onChange, value],
  );

  const effectiveValidation = useMemo<FileValidationOptions>(
    () => ({
      ...validation,
      maxFiles: multiple ? (validation?.maxFiles ?? 10) : 1,
    }),
    [multiple, validation],
  );

  const upload = useFileUpload({
    validation: effectiveValidation,
    onUploaded: (uploaded) => {
      commitFiles(mergeAttachments(files, uploaded, multiple));
    },
  });

  const addFiles = useCallback(
    async (fileList: readonly File[] | FileList) => {
      const incoming = Array.from(fileList);
      const selected = multiple ? incoming : incoming.slice(0, 1);
      return upload.uploadMany(selected, multiple ? files.length : 0);
    },
    [files.length, multiple, upload],
  );

  const removeFile = useCallback(
    (target: Pick<StoredFileReference, 'id' | 'storedName'>) => {
      const next = files.filter(
        (file) => !(file.id === target.id && file.storedName === target.storedName),
      );
      commitFiles(next);
    },
    [commitFiles, files],
  );

  const storedReferences = useMemo<StoredFileReference[]>(
    () => files.map(toStoredFileReference),
    [files],
  );

  const reset = useCallback(() => {
    upload.reset();
    commitFiles([]);
  }, [commitFiles, upload]);

  return {
    files,
    storedReferences,
    uploadItems: upload.items,
    isUploading: upload.isUploading,
    overallProgress: upload.overallProgress,
    error: upload.error,
    addFiles,
    removeFile,
    clearError: upload.clearErrors,
    cancelUpload: upload.cancel,
    reset,
  };
}
