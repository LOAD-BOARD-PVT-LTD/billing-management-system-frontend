'use client';

import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/utils/cn';
import { toNepaliDigits } from '@/utils/numbers';

type ReportSearchBarProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  totalCount: number;
  exactMatchCount?: number;
  isLoading?: boolean;
  countLabel?: string;
  className?: string;
};

export function ReportSearchBar({
  id,
  value,
  onChange,
  placeholder = 'रसिद नं., गाडी नं., धनीको नाम, फोन वा रकम खोज्नुहोस्...',
  ariaLabel,
  totalCount,
  exactMatchCount = 0,
  isLoading = false,
  countLabel = 'जम्मा विवरण',
  className,
}: ReportSearchBarProps) {
  const hasQuery = Boolean(value.trim());

  return (
    <div className={cn('flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between', className)}>
      <div className="relative w-full sm:max-w-sm lg:w-72 xl:w-80">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id={id}
          name={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-label={ariaLabel ?? placeholder}
          className={cn('h-8 pl-8 text-xs', value ? 'pr-8' : undefined)}
        />
        {value ? (
          <button
            type="button"
            aria-label="खोज हटाउनुहोस्"
            onClick={() => onChange('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 whitespace-nowrap text-xs text-muted-foreground" aria-live="polite">
        {hasQuery && exactMatchCount > 0 ? (
          <span
            data-exact-match-badge="true"
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-medium text-amber-900"
          >
            <span className="report-exact-dot-blink inline-block h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
            सटीक मिलान: {toNepaliDigits(exactMatchCount)}
          </span>
        ) : null}
        <span>
          {countLabel}: {isLoading ? '—' : toNepaliDigits(totalCount)}
        </span>
      </div>
    </div>
  );
}
