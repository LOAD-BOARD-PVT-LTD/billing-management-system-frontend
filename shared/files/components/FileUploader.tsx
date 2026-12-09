'use client';

import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { AlertCircle, LoaderCircle, Paperclip, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FilePreviewList } from '@/shared/files/components/FilePreviewList';
import { useFileAttachments } from '@/shared/files/hooks/useFileAttachments';
import type {
  FileAttachmentResourceType,
  FileValidationOptions,
  UploadedFileReference,
} from '@/shared/files/types/file.types';
import { formatFileSize } from '@/shared/files/utils/file-url';
import { buildAcceptAttribute } from '@/shared/files/utils/file-validation';
import { cn } from '@/utils/cn';

export interface FileUploaderProps {
  value?: readonly UploadedFileReference[];
  initialFiles?: readonly UploadedFileReference[];
  onChange?: (files: UploadedFileReference[]) => void;
  resourceType?: FileAttachmentResourceType;
  multiple?: boolean;
  validation?: FileValidationOptions;
  variant?: 'dropzone' | 'compact';
  label?: string;
  helperText?: string;
  disabled?: boolean;
  readOnly?: boolean;
  publicBaseUrl?: string;
  onUploadingChange?: (isUploading: boolean) => void;
  className?: string;
}

export function FileUploader({
  value,
  initialFiles,
  onChange,
  resourceType,
  multiple = true,
  validation,
  variant = 'dropzone',
  label = 'संलग्न फाइलहरू',
  helperText = 'PDF, JPG, PNG वा WEBP फाइल छान्नुहोस्',
  disabled = false,
  readOnly = false,
  publicBaseUrl,
  onUploadingChange,
  className,
}: FileUploaderProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const {
    files,
    uploadItems,
    isUploading,
    overallProgress,
    error,
    addFiles,
    removeFile,
    clearError,
    cancelUpload,
  } = useFileAttachments({
    resourceType,
    value,
    initialFiles,
    onChange,
    validation,
    multiple,
  });

  const acceptAttribute = buildAcceptAttribute(validation);
  const activeUploads = uploadItems.filter(
    (item) => item.status === 'queued' || item.status === 'uploading',
  );
  const canEdit = !disabled && !readOnly;

  useEffect(() => {
    onUploadingChange?.(isUploading);
  }, [isUploading, onUploadingChange]);

  const handleFilesSelected = (incoming: FileList | null) => {
    if (!incoming || incoming.length === 0 || !canEdit) return;
    void addFiles(incoming);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (!canEdit) return;
    handleFilesSelected(event.dataTransfer.files);
  };

  return (
    <div className={cn('space-y-2', className)}>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        multiple={multiple}
        accept={acceptAttribute}
        disabled={!canEdit || isUploading}
        onChange={(event) => handleFilesSelected(event.target.files)}
        className="sr-only"
      />

      {canEdit ? (
        variant === 'compact' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border bg-muted/20 px-2.5 py-1.5">
            <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <Paperclip aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate font-medium text-foreground">{label}</span>
              <span className="hidden truncate sm:inline">· {helperText}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {isUploading ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={cancelUpload}
                >
                  रद्द गर्नुहोस् ({overallProgress}%)
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={isUploading}
                onClick={() => inputRef.current?.click()}
              >
                {isUploading ? (
                  <LoaderCircle aria-hidden="true" className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <Upload aria-hidden="true" className="mr-1.5 size-3.5" />
                )}
                {!multiple && files.length > 0 ? 'फाइल बदल्नुहोस्' : 'फाइल छान्नुहोस्'}
              </Button>
            </div>
          </div>
        ) : (
          <div
            onDragOver={(event) => {
              event.preventDefault();
              if (canEdit) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={cn(
              'flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-4 text-center transition-colors',
              isDragging
                ? 'border-primary bg-primary/5'
                : 'border-border/80 bg-muted/20 hover:bg-muted/30',
            )}
          >
            <div className="grid size-9 place-items-center rounded-full bg-primary/10 text-primary">
              {isUploading ? (
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <Upload aria-hidden="true" className="size-4" />
              )}
            </div>
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-foreground">{label}</p>
              <p className="text-xs text-muted-foreground">{helperText}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isUploading}
                onClick={() => inputRef.current?.click()}
              >
                फाइल छान्नुहोस्
              </Button>
              {isUploading ? (
                <Button type="button" variant="ghost" size="sm" onClick={cancelUpload}>
                  रद्द गर्नुहोस्
                </Button>
              ) : null}
            </div>
          </div>
        )
      ) : null}

      {activeUploads.length > 0 ? (
        <div className="space-y-1.5 rounded-md border border-border/70 bg-muted/15 p-2">
          {activeUploads.map((item) => (
            <div key={item.clientId} className="space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-foreground">{item.fileName}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {formatFileSize(item.size)} · {item.progress}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={`${item.fileName} अपलोड प्रगति`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={item.progress}
                className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full bg-primary transition-all duration-150"
                  style={{ width: `${item.progress}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive"
        >
          <span className="flex items-start gap-1.5">
            <AlertCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            aria-label="त्रुटि सूचना हटाउनुहोस्"
            onClick={clearError}
            className="shrink-0 rounded p-0.5 hover:bg-destructive/10"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      ) : null}

      <FilePreviewList
        files={files}
        compact={variant === 'compact'}
        publicBaseUrl={publicBaseUrl}
        onRemove={canEdit ? (file) => {
          if (typeof file !== 'string' && 'id' in file) {
            removeFile(file);
          }
        } : undefined}
      />
    </div>
  );
}
