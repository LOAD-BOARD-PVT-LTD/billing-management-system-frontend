'use client';

import { useState, type FormEvent } from 'react';
import { Flag, LoaderCircle, Plus, Shield, ShieldOff, Tag, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  extractEditableVehicleTags,
  isSystemVehicleTag,
  toggleSingleManagementTag,
  VEHICLE_MANAGEMENT_TAG_LABELS,
  VEHICLE_MANAGEMENT_TAGS,
  type VehicleEditableTags,
  type VehicleManagementTag,
} from '@/features/billing/api/vehicle-resource.api';
import type { MemberListRecord } from '@/features/members/model/member';

const EMPTY_EDITABLE_TAGS: VehicleEditableTags = {
  managementTags: [],
  customTags: [],
  allTags: [],
};

type MemberRowTagPopoverProps = {
  record: MemberListRecord;
  displacedTaggingEnabled: boolean;
  isSaving: boolean;
  onLoadTags?: (record: MemberListRecord) => Promise<VehicleEditableTags>;
  onSaveTags?: (
    record: MemberListRecord,
    next: { managementTags: VehicleManagementTag[]; customTags: string[] },
  ) => Promise<VehicleEditableTags>;
  onTagDisplaced: (record: MemberListRecord) => void;
  onRemoveDisplaced: (record: MemberListRecord) => void;
  onTagBlacklist: (record: MemberListRecord) => void;
  onRemoveBlacklist?: (record: MemberListRecord) => void;
  onOpenBlacklist: () => void;
};

export function MemberRowTagPopover({
  record,
  displacedTaggingEnabled,
  isSaving,
  onLoadTags,
  onSaveTags,
  onTagDisplaced,
  onRemoveDisplaced,
  onTagBlacklist,
  onRemoveBlacklist,
  onOpenBlacklist,
}: MemberRowTagPopoverProps) {
  const [open, setOpen] = useState(false);
  const [editableTags, setEditableTags] = useState<VehicleEditableTags>(() =>
    extractEditableVehicleTags(record.tags ?? []),
  );
  const [isLoadingTags, setIsLoadingTags] = useState(false);
  const [isUpdatingTags, setIsUpdatingTags] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [newTagInput, setNewTagInput] = useState('');

  const hydrateTags = async () => {
    const initial = extractEditableVehicleTags(record.tags ?? []);
    setEditableTags(initial);
    setLoadError(null);
    setValidationError(null);
    if (!onLoadTags) return;
    setIsLoadingTags(true);
    try {
      const loaded = await onLoadTags(record);
      setEditableTags(loaded);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'ट्याग लोड गर्न सकिएन।');
    } finally {
      setIsLoadingTags(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setNewTagInput('');
      void hydrateTags();
    }
  };

  const persistTags = async (next: { managementTags: VehicleManagementTag[]; customTags: string[] }) => {
    if (!onSaveTags) return;
    setIsUpdatingTags(true);
    setValidationError(null);
    setLoadError(null);
    try {
      const saved = await onSaveTags(record, next);
      setEditableTags(saved);
    } catch (cause) {
      setValidationError(cause instanceof Error ? cause.message : 'ट्याग सुरक्षित गर्न सकिएन।');
    } finally {
      setIsUpdatingTags(false);
    }
  };

  const handleManagementSelect = (tag: VehicleManagementTag) => {
    const nextManagement = toggleSingleManagementTag(editableTags.managementTags, tag);
    void persistTags({
      managementTags: nextManagement,
      customTags: editableTags.customTags,
    });
  };

  const handleAddCustomTag = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newTagInput.trim();
    if (!trimmed) {
      setValidationError('ट्याग नाम लेख्नुहोस्।');
      return;
    }
    const lower = trimmed.toLowerCase();
    if (
      isSystemVehicleTag(trimmed)
      || (VEHICLE_MANAGEMENT_TAGS as readonly string[]).includes(lower)
      || Object.values(VEHICLE_MANAGEMENT_TAG_LABELS).includes(trimmed)
    ) {
      setValidationError('यो आरक्षित ट्याग नाम हो; अर्को ट्याग लेख्नुहोस्।');
      return;
    }
    if (editableTags.customTags.some((tag) => tag.toLowerCase() === lower)) {
      setValidationError('यो ट्याग पहिले नै थपिएको छ।');
      return;
    }
    await persistTags({
      managementTags: editableTags.managementTags,
      customTags: [...editableTags.customTags, trimmed],
    });
    setNewTagInput('');
  };

  const handleRemoveCustomTag = (tagToRemove: string) => {
    void persistTags({
      managementTags: editableTags.managementTags,
      customTags: editableTags.customTags.filter((tag) => tag !== tagToRemove),
    });
  };

  const visibleTags = open ? editableTags : (record.tags ? extractEditableVehicleTags(record.tags) : EMPTY_EDITABLE_TAGS);
  const hasAnyTag = visibleTags.allTags.length > 0;
  const controlsDisabled = isSaving || isLoadingTags || isUpdatingTags;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <PopoverTrigger asChild>
              <TableActionIconButton
                aria-label="ट्याग थप्नुहोस् / हटाउनुहोस्"
                disabled={isSaving}
                className={hasAnyTag ? 'text-primary' : undefined}
              >
                <Tag className={`size-4 ${hasAnyTag ? 'fill-primary/15' : ''}`} aria-hidden="true" />
              </TableActionIconButton>
            </PopoverTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>ट्याग थप्नुहोस् / हटाउनुहोस्</TooltipContent>
      </Tooltip>

      <PopoverContent align="end" className="w-72 space-y-3 p-3">
        <div className="flex items-start justify-between gap-2 border-b pb-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-foreground">ट्याग व्यवस्थापन</p>
            <p className="truncate text-[11px] text-muted-foreground">
              {record.vehicleNumber || record.memberNumber}
            </p>
          </div>
          {isLoadingTags || isUpdatingTags ? (
            <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : null}
        </div>

        {loadError ? (
          <div role="alert" className="space-y-1 rounded border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
            <p>{loadError}</p>
            <Button
              type="button"
              variant="link"
              size="xs"
              className="h-auto p-0 text-xs"
              onClick={() => void hydrateTags()}
            >
              पुनः प्रयास गर्नुहोस्
            </Button>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">व्यवस्थापन ट्याग</p>
          <div className="flex items-center gap-4" role="radiogroup" aria-label="व्यवस्थापन ट्याग">
            {VEHICLE_MANAGEMENT_TAGS.map((tag) => {
              const isSelected = editableTags.managementTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={controlsDisabled || Boolean(loadError) || !onSaveTags}
                  onClick={() => handleManagementSelect(tag)}
                  className="flex cursor-pointer items-center gap-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span
                    className={`flex size-3.5 items-center justify-center rounded-full border ${
                      isSelected ? 'border-primary' : 'border-muted-foreground/60'
                    }`}
                  >
                    {isSelected ? <span className="size-2 rounded-full bg-primary" /> : null}
                  </span>
                  {VEHICLE_MANAGEMENT_TAG_LABELS[tag]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-medium text-muted-foreground">अन्य ट्यागहरू</p>
          {editableTags.customTags.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {editableTags.customTags.map((tag) => (
                <Badge key={tag} variant="secondary" className="gap-1 pr-1 text-[11px] font-normal">
                  <span className="max-w-40 truncate" title={tag}>{tag}</span>
                  <button
                    type="button"
                    aria-label={`${tag} ट्याग हटाउनुहोस्`}
                    disabled={controlsDisabled || !onSaveTags}
                    onClick={() => handleRemoveCustomTag(tag)}
                    className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">कुनै अन्य ट्याग छैन।</p>
          )}

          <form onSubmit={(event) => void handleAddCustomTag(event)} className="flex items-center gap-1.5">
            <Input
              value={newTagInput}
              onChange={(event) => {
                setNewTagInput(event.target.value);
                if (validationError) setValidationError(null);
              }}
              maxLength={40}
              disabled={controlsDisabled || Boolean(loadError) || !onSaveTags}
              placeholder="नयाँ ट्याग थप्नुहोस्..."
              aria-label="नयाँ ट्याग नाम"
              className="h-8 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              className="h-8 shrink-0 px-2.5 text-xs"
              disabled={controlsDisabled || Boolean(loadError) || !onSaveTags || !newTagInput.trim()}
            >
              <Plus className="mr-1 size-3.5" aria-hidden="true" />थप्नुहोस्
            </Button>
          </form>
          {validationError ? (
            <p role="alert" className="text-[11px] text-destructive">{validationError}</p>
          ) : null}
        </div>

        <div className="space-y-1.5 border-t pt-2">
          <p className="text-[11px] font-medium text-muted-foreground">स्थिति ट्याग</p>
          <div className="flex flex-wrap gap-1.5">
            {displacedTaggingEnabled ? (
              <Button
                type="button"
                variant={record.isDisplaced ? 'destructive' : 'outline'}
                size="sm"
                className="h-7 px-2 text-[11px]"
                disabled={isSaving}
                onClick={() => {
                  setOpen(false);
                  if (record.isDisplaced) {
                    onRemoveDisplaced(record);
                  } else {
                    onTagDisplaced(record);
                  }
                }}
              >
                <Flag className="mr-1 size-3" aria-hidden="true" />
                {record.isDisplaced ? 'विस्थापित ट्याग हटाउनुहोस्' : 'विस्थापित ट्याग'}
              </Button>
            ) : null}
            <Button
              type="button"
              variant={record.isBlacklisted ? 'destructive' : 'outline'}
              size="sm"
              className="h-7 px-2 text-[11px]"
              disabled={isSaving}
              onClick={() => {
                setOpen(false);
                if (record.isBlacklisted) {
                  if (onRemoveBlacklist) {
                    onRemoveBlacklist(record);
                  } else {
                    onOpenBlacklist();
                  }
                } else {
                  onTagBlacklist(record);
                }
              }}
            >
              {record.isBlacklisted
                ? <Shield className="mr-1 size-3" aria-hidden="true" />
                : <ShieldOff className="mr-1 size-3" aria-hidden="true" />}
              {record.isBlacklisted ? 'कालोसूची हटाउनुहोस्' : 'कालोसूची ट्याग'}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
