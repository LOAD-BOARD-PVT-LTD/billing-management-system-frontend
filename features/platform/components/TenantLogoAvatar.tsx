'use client';

import { useState } from 'react';
import { Building2 } from 'lucide-react';

import { resolvePublicFileUrl } from '@/shared/files';
import { cn } from '@/utils/cn';

export interface TenantLogoAvatarProps {
  logoUrl?: string | null;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  tone?: 'light' | 'dark';
  className?: string;
}

const SIZE_CLASSES = {
  xs: { box: 'h-4 w-4 rounded-sm', icon: 'h-3 w-3' },
  sm: { box: 'h-7 w-7 rounded-md', icon: 'h-3.5 w-3.5' },
  md: { box: 'h-11 w-11 rounded-xl', icon: 'h-5 w-5' },
  lg: { box: 'h-12 w-12 rounded-lg', icon: 'h-6 w-6' },
} as const;

export function TenantLogoAvatar({
  logoUrl,
  name,
  size = 'sm',
  tone = 'light',
  className,
}: TenantLogoAvatarProps) {
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const resolvedSrc = logoUrl?.trim() ? resolvePublicFileUrl(logoUrl.trim()) : '';
  const showImage = Boolean(resolvedSrc) && brokenSrc !== resolvedSrc;
  const sizing = SIZE_CLASSES[size];

  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden',
        sizing.box,
        showImage
          ? 'border border-border/80 bg-white'
          : tone === 'dark'
            ? 'bg-[#EA5A29]/20 text-[#F78254]'
            : 'border border-border/70 bg-[#FFF6F0] text-[#EA5A29]',
        className,
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolvedSrc}
          alt={name ? `${name} logo` : 'Tenant logo'}
          className="h-full w-full object-contain p-0.5"
          onError={() => setBrokenSrc(resolvedSrc)}
        />
      ) : (
        <Building2 className={sizing.icon} aria-hidden="true" />
      )}
    </span>
  );
}
