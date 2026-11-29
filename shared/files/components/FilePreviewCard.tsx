'use client';

import { useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileText,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PreviewableFile } from '@/shared/files/components/FilePreviewModal';
import {
  formatFileSize,
  getFileDisplayName,
  getFilePreviewKind,
  resolvePublicFileUrl,
} from '@/shared/files/utils/file-url';
import { cn } from '@/utils/cn';

export interface FilePreviewCardProps {
  file: PreviewableFile | string;
  publicBaseUrl?: string;
  onPreview?: (file: PreviewableFile | string) => void;
  onRemove?: () => void;
  compact?: boolean;
  className?: string;
}

export function FilePreviewCard({
  file,
  publicBaseUrl,
  onPreview,
  onRemove,
  compact = false,
  className,
}: FilePreviewCardProps) {
  const [thumbFailed, setThumbFailed] = useState(false);

  const displayName = getFileDisplayName(file);
  const publicUrl = resolvePublicFileUrl(file, { publicBaseUrl });
  const kind = getFilePreviewKind(file);
  const sizeLabel = typeof file !== 'string' && 'size' in file && typeof file.size === 'number'
    ? formatFileSize(file.size)
    : null;

  return (
    <div
      className={cn(
        'flex items-center justify-between gap-2 rounded-md border border-border/80 bg-background px-2.5 py-2 text-xs',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          className={cn(
            'grid shrink-0 place-items-center overflow-hidden rounded border border-border/70 bg-muted/40 text-muted-foreground',
            compact ? 'size-8' : 'size-10',
          )}
        >
          {kind === 'image' && publicUrl && !thumbFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={publicUrl}
              alt={displayName}
              className="h-full w-full object-cover"
              onError={() => setThumbFailed(true)}
            />
          ) : kind === 'image' ? (
            <ImageIcon aria-hidden="true" className="size-4" />
          ) : kind === 'pdf' ? (
            <FileText aria-hidden="true" className="size-4 text-rose-600" />
          ) : (
            <FileIcon aria-hidden="true" className="size-4" />
          )}
        </div>

        <div className="min-w-0">
          <p className="truncate font-medium text-foreground" title={displayName}>
            {displayName}
          </p>
          <p className="truncate text-[11px] text-muted-foreground">
            {sizeLabel ? `${sizeLabel} · ` : ''}
            {kind === 'pdf' ? 'PDF' : kind === 'image' ? 'Image' : 'File'}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {onPreview && publicUrl ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="h-7 w-7"
            aria-label={`${displayName} पूर्वावलोकन`}
            title="पूर्वावलोकन"
            onClick={() => onPreview(file)}
          >
            <Eye aria-hidden="true" className="size-3.5" />
          </Button>
        ) : null}
        {publicUrl ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="h-7 w-7"
              asChild
            >
              <a
                href={publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${displayName} नयाँ ट्याबमा खोल्नुहोस्`}
                title="नयाँ ट्याबमा खोल्नुहोस्"
              >
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </a>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="h-7 w-7"
              asChild
            >
              <a
                href={publicUrl}
                download={displayName}
                aria-label={`${displayName} डाउनलोड`}
                title="डाउनलोड"
              >
                <Download aria-hidden="true" className="size-3.5" />
              </a>
            </Button>
          </>
        ) : null}
        {onRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="h-7 w-7 text-destructive hover:text-destructive"
            aria-label={`${displayName} हटाउनुहोस्`}
            title="हटाउनुहोस्"
            onClick={onRemove}
          >
            <X aria-hidden="true" className="size-3.5" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
