import { cn } from '@/utils/cn';

export interface LodbodBrandLogoProps {
  variant?: 'dark' | 'light';
  compact?: boolean;
  subtitle?: string;
  className?: string;
}

export function LodbodBrandLogo({
  variant = 'light',
  compact = false,
  subtitle,
  className,
}: LodbodBrandLogoProps) {
  const isDark = variant === 'dark';

  return (
    <span className={cn('inline-flex items-center gap-3 select-none', className)}>
      <span
        className={cn(
          'relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border shadow-sm',
          isDark
            ? 'border-[#EA5A29]/40 bg-[#111215] shadow-[0_6px_18px_rgba(234,90,41,0.22)]'
            : 'border-[#111215]/15 bg-[#111215] shadow-sm',
        )}
        aria-hidden="true"
      >
        <svg viewBox="0 0 36 36" className="h-6 w-6" fill="none">
          {/* Modern geometric cargo block + black cab crest */}
          <rect x="3" y="9" width="18" height="13" rx="2.5" fill="#EA5A29" />
          <path d="M5.5 13H17.5" stroke="#FFF6F0" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M5.5 16.5H14" stroke="#111215" strokeWidth="1.6" strokeLinecap="round" />
          <path
            d="M21 12.5H27.4C28.2 12.5 28.9 12.95 29.3 13.65L32.2 18.6C32.5 19.1 32.65 19.65 32.65 20.2V22H21V12.5Z"
            fill="#FFFFFF"
          />
          <path d="M23 14.3H27.1L29.6 18.2H23V14.3Z" fill="#111215" />
          <rect x="3" y="22.5" width="30" height="2" rx="1" fill="#EA5A29" />
          <circle cx="10.5" cy="25.5" r="3" fill="#0B0B0D" stroke="#EA5A29" strokeWidth="1.8" />
          <circle cx="26.5" cy="25.5" r="3" fill="#0B0B0D" stroke="#EA5A29" strokeWidth="1.8" />
        </svg>
      </span>

      {!compact ? (
        <span className="min-w-0 leading-none">
          <span className="flex items-baseline gap-0.5 text-base font-extrabold tracking-tight">
            <span className={isDark ? 'text-white' : 'text-[#111215]'}>LOD</span>
            <span className="text-[#EA5A29]">BOD</span>
          </span>
          {subtitle ? (
            <span
              className={cn(
                'mt-1 block truncate text-[9px] font-semibold uppercase tracking-[0.2em]',
                isDark ? 'text-orange-200/80' : 'text-neutral-600',
              )}
            >
              {subtitle}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
