'use client';

import { useState } from 'react';
import { FilePreviewCard } from '@/shared/files/components/FilePreviewCard';
import { FilePreviewModal, type PreviewableFile } from '@/shared/files/components/FilePreviewModal';
import { cn } from '@/utils/cn';

export interface FilePreviewListProps {
  files: ReadonlyArray<PreviewableFile | string>;
  title?: string;
  emptyText?: string;
  publicBaseUrl?: string;
  compact?: boolean;
  onRemove?: (file: PreviewableFile | string, index: number) => void;
  className?: string;
}

export function FilePreviewList({
  files,
  title,
  emptyText,
  publicBaseUrl,
  compact = false,
  onRemove,
  className,
}: FilePreviewListProps) {
  const [previewTarget, setPreviewTarget] = useState<PreviewableFile | string | null>(null);

  if (files.length === 0) {
    if (!emptyText) return null;
    return <p className="text-xs text-muted-foreground">{emptyText}</p>;
  }

  return (
    <div className={cn('space-y-2', className)}>
      {title ? <p className="text-xs font-medium text-foreground">{title}</p> : null}
      <div className={cn('grid gap-2', files.length > 1 ? 'sm:grid-cols-2' : 'grid-cols-1')}>
        {files.map((file, index) => {
          const key = typeof file === 'string'
            ? `${index}-${file}`
            : `${'id' in file ? file.id : index}-${file.storedName}-${file.url}`;
          return (
            <FilePreviewCard
              key={key}
              file={file}
              publicBaseUrl={publicBaseUrl}
              compact={compact}
              onPreview={setPreviewTarget}
              onRemove={onRemove ? () => onRemove(file, index) : undefined}
            />
          );
        })}
      </div>

      <FilePreviewModal
        file={previewTarget}
        open={previewTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewTarget(null);
        }}
        publicBaseUrl={publicBaseUrl}
      />
    </div>
  );
}
