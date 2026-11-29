'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { uploadFiles } from '@/shared/files/api/files.api';
import type {
  FileUploadItemState,
  FileValidationOptions,
  UploadFileMode,
  UploadedFileReference,
} from '@/shared/files/types/file.types';
import { validateFiles } from '@/shared/files/utils/file-validation';

export interface UseFileUploadOptions {
  validation?: FileValidationOptions;
  mode?: UploadFileMode;
  concurrency?: number;
  onUploaded?: (files: UploadedFileReference[]) => void;
  onError?: (message: string) => void;
}

export function useFileUpload(options: UseFileUploadOptions = {}) {
  const [items, setItems] = useState<FileUploadItemState[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const isUploading = useMemo(
    () => items.some((item) => item.status === 'queued' || item.status === 'uploading'),
    [items],
  );

  const overallProgress = useMemo(() => {
    const active = items.filter((item) => item.status !== 'error');
    if (active.length === 0) return 0;
    const sum = active.reduce((acc, item) => acc + item.progress, 0);
    return Math.round(sum / active.length);
  }, [items]);

  const uploadedFiles = useMemo(
    () => items
      .map((item) => item.fileRef)
      .filter((fileRef): fileRef is UploadedFileReference => fileRef !== null),
    [items],
  );

  const uploadMany = useCallback(
    async (fileList: readonly File[] | FileList, existingCount = 0): Promise<UploadedFileReference[]> => {
      const files = Array.from(fileList);
      if (files.length === 0) return [];

      setError(null);
      const { valid, errors } = validateFiles(files, {
        ...options.validation,
        existingCount,
      });

      if (errors.length > 0) {
        const message = errors.map((entry) => entry.message).join(' ');
        setError(message);
        options.onError?.(message);
      }

      if (valid.length === 0) {
        return [];
      }

      const clientIds = valid.map(() => (
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`
      ));

      const queuedItems: FileUploadItemState[] = valid.map((file, index) => ({
        clientId: clientIds[index],
        fileName: file.name,
        size: file.size,
        mimeType: file.type,
        status: 'queued',
        progress: 0,
        error: null,
        fileRef: null,
      }));

      setItems((prev) => [...prev, ...queuedItems]);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const result = await uploadFiles(valid, {
          validation: {
            ...options.validation,
            maxFiles: existingCount + valid.length,
          },
          existingCount: 0,
          concurrency: options.concurrency,
          mode: options.mode,
          signal: controller.signal,
          onFileProgress: (_file, index, progress) => {
            const targetId = clientIds[index];
            setItems((prev) => prev.map((item) => (
              item.clientId === targetId
                ? { ...item, status: 'uploading', progress: progress.percentage }
                : item
            )));
          },
          onFileComplete: (_file, index, fileRef) => {
            const targetId = clientIds[index];
            setItems((prev) => prev.map((item) => (
              item.clientId === targetId
                ? { ...item, status: 'success', progress: 100, error: null, fileRef }
                : item
            )));
          },
          onFileError: (_file, index, err) => {
            const targetId = clientIds[index];
            setItems((prev) => prev.map((item) => (
              item.clientId === targetId
                ? { ...item, status: 'error', error: err.message }
                : item
            )));
          },
        });

        if (result.failed.length > 0) {
          const message = result.failed.map((entry) => entry.error).join(' ');
          setError(message);
          options.onError?.(message);
        }

        if (result.uploaded.length > 0) {
          options.onUploaded?.(result.uploaded);
        }

        return result.uploaded;
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [options],
  );

  const uploadOne = useCallback(
    async (file: File, existingCount = 0): Promise<UploadedFileReference | null> => {
      const uploaded = await uploadMany([file], existingCount);
      return uploaded[0] ?? null;
    },
    [uploadMany],
  );

  const cancel = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }, []);

  const removeItem = useCallback((clientId: string) => {
    setItems((prev) => prev.filter((item) => item.clientId !== clientId));
  }, []);

  const clearErrors = useCallback(() => {
    setError(null);
    setItems((prev) => prev.filter((item) => item.status !== 'error'));
  }, []);

  const reset = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setItems([]);
    setError(null);
  }, []);

  return {
    items,
    uploadedFiles,
    isUploading,
    overallProgress,
    error,
    uploadOne,
    uploadMany,
    cancel,
    removeItem,
    clearErrors,
    reset,
  };
}
