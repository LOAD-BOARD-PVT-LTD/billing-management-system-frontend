'use client';

import { useState } from 'react';
import { Download, ExternalLink, File as FileIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { StoredFileReference, UploadedFileReference } from '@/shared/files/types/file.types';
import {
  formatFileSize,
  getFileDisplayName,
  getFilePreviewKind,
  resolvePublicFileUrl,
} from '@/shared/files/utils/file-url';

export type PreviewableFile = (
  | UploadedFileReference
  | StoredFileReference
  | { storedName: string; url: string; originalName?: string; mimeType?: string; size?: number }
) & {
  size?: number;
  originalName?: string;
  mimeType?: string;
};

export interface FilePreviewModalProps {
  file: PreviewableFile | string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  publicBaseUrl?: string;
}

export function FilePreviewModal({
  file,
  open,
  onOpenChange,
  publicBaseUrl,
}: FilePreviewModalProps) {
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  if (!file) return null;

  const displayName = getFileDisplayName(file);
  const publicUrl = resolvePublicFileUrl(file, { publicBaseUrl });
  const kind = getFilePreviewKind(file);
  const sizeLabel = typeof file !== 'string' && typeof file.size === 'number'
    ? formatFileSize(file.size)
    : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setImageLoadFailed(false);
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-6 text-base">{displayName}</DialogTitle>
          <DialogDescription>
            {sizeLabel ? `आकार: ${sizeLabel} · ` : ''}सार्वजनिक फाइल पूर्वावलोकन ({publicUrl})
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-[260px] items-center justify-center overflow-hidden rounded-md border border-border bg-muted/20 p-2">
          {kind === 'image' && publicUrl && !imageLoadFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={publicUrl}
              alt={displayName}
              className="max-h-[68vh] w-auto max-w-full rounded object-contain"
              onError={() => setImageLoadFailed(true)}
            />
          ) : kind === 'pdf' && publicUrl ? (
            <iframe
              src={publicUrl}
              title={displayName}
              className="h-[70vh] w-full rounded border-0 bg-background"
            />
          ) : (
            <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
              <FileIcon aria-hidden="true" className="size-10 text-muted-foreground/70" />
              <p>यो फाइल इनलाइन पूर्वावलोकन गर्न सकिएन।</p>
              <p className="text-xs">तलको बटनबाट नयाँ ट्याबमा खोल्नुहोस् वा डाउनलोड गर्नुहोस्।</p>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            बन्द गर्नुहोस्
          </Button>
          {publicUrl ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" asChild>
                <a href={publicUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden="true" className="mr-1.5 size-3.5" />
                  नयाँ ट्याबमा खोल्नुहोस्
                </a>
              </Button>
              <Button type="button" asChild>
                <a href={publicUrl} download={displayName}>
                  <Download aria-hidden="true" className="mr-1.5 size-3.5" />
                  डाउनलोड
                </a>
              </Button>
            </div>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
