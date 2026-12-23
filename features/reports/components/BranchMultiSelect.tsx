'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/utils/cn';
import { toNepaliDigits } from '@/utils/numbers';

export interface BranchMultiSelectProps {
  id: string;
  label?: string;
  options: readonly string[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  className?: string;
  triggerClassName?: string;
  compact?: boolean;
}

function normalizeBranchOptionKey(value: string): string {
  return value.trim().toLocaleLowerCase();
}

export function BranchMultiSelect({
  id,
  label = 'शाखा',
  options,
  selected,
  onChange,
  className,
  triggerClassName,
  compact = false,
}: BranchMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selectedKeys = useMemo(
    () => new Set(selected.map(normalizeBranchOptionKey).filter(Boolean)),
    [selected],
  );

  const filteredOptions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return options;
    return options.filter((option) => option.toLocaleLowerCase().includes(query));
  }, [options, search]);

  const triggerText = useMemo(() => {
    if (selected.length === 0) return 'सबै शाखा';
    if (selected.length === 1) return selected[0];
    return `${toNepaliDigits(selected.length)} शाखा छानिएको`;
  }, [selected]);

  const toggleOption = (value: string, checked: boolean) => {
    const key = normalizeBranchOptionKey(value);
    if (checked) {
      if (selectedKeys.has(key)) return;
      onChange([...selected, value]);
      return;
    }
    onChange(selected.filter((item) => normalizeBranchOptionKey(item) !== key));
  };

  const handleSelectAllOrVisible = () => {
    const seen = new Set<string>();
    const next: string[] = [];
    const source = search.trim() ? [...selected, ...filteredOptions] : [...options];
    for (const item of source) {
      const trimmed = item.trim();
      const key = normalizeBranchOptionKey(trimmed);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      next.push(trimmed);
    }
    onChange(next);
  };

  return (
    <div className={cn(compact ? 'min-w-0 space-y-0.5' : 'min-w-0 space-y-1.5', className)}>
      <label
        htmlFor={id}
        className={cn(
          'block font-medium text-foreground',
          compact ? 'text-[11px] leading-tight' : 'text-xs leading-snug',
        )}
      >
        {label}
      </label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className={cn(
              'h-8 w-full justify-between bg-background px-2.5 py-1 text-xs font-normal text-foreground',
              !compact && 'h-10 px-3 text-sm',
              triggerClassName,
            )}
          >
            <span className="truncate">{triggerText}</span>
            <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 space-y-2.5 p-3 sm:w-80">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="शाखा खोज्नुहोस्..."
              aria-label="शाखा खोज्नुहोस्"
              className="h-8 pl-8 pr-8 text-xs"
            />
            {search ? (
              <button
                type="button"
                aria-label="खोज हटाउनुहोस्"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={handleSelectAllOrVisible}
              disabled={options.length === 0 || (Boolean(search.trim()) && filteredOptions.length === 0)}
            >
              {search.trim() ? 'देखिएका छान्नुहोस्' : 'सबै छान्नुहोस्'}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => onChange([])}
              disabled={selected.length === 0}
            >
              खाली गर्नुहोस्
            </Button>
          </div>

          <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
            {filteredOptions.length === 0 ? (
              <p className="py-3 text-center text-xs text-muted-foreground">
                शाखा फेला परेन।
              </p>
            ) : filteredOptions.map((option) => {
              const checked = selectedKeys.has(normalizeBranchOptionKey(option));
              return (
                <label
                  key={option}
                  className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs ${
                    checked
                      ? 'bg-primary/5 font-medium text-foreground'
                      : 'hover:bg-muted/50'
                  }`}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(value) => toggleOption(option, value === true)}
                  />
                  <span className="min-w-0 truncate" title={option}>{option}</span>
                </label>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
