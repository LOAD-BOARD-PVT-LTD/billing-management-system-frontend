'use client';

import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  normalizeVehicleTypeList,
  type MahasangVehicleTypeGroup,
} from '@/features/settings/api/mahasang-report-settings.api';
import { toNepaliDigits } from '@/utils/numbers';

export type MahasangPickerModalState =
  | { mode: 'manual' }
  | { mode: 'create-group' }
  | { mode: 'edit-group'; groupId: string };

type ModalFilterTab = 'all' | 'selected' | 'unselected';

export interface MahasangVehicleTypePickerDialogProps {
  modeState: MahasangPickerModalState;
  availableVehicleTypes: readonly string[];
  categories: ReadonlyArray<{ id: string; category: string; vehicleTypes: string[] }>;
  existingGroups: readonly MahasangVehicleTypeGroup[];
  initialGroupName: string;
  initialSelected: readonly string[];
  initialMakeDefault: boolean;
  onClose: () => void;
  onApplyManual: (selectedTypes: string[]) => void;
  onSaveGroup: (payload: {
    mode: 'create-group' | 'edit-group';
    groupId?: string;
    name: string;
    vehicleTypes: string[];
    makeDefault: boolean;
  }) => void;
}

export function MahasangVehicleTypePickerDialog({
  modeState,
  availableVehicleTypes,
  categories,
  existingGroups,
  initialGroupName,
  initialSelected,
  initialMakeDefault,
  onClose,
  onApplyManual,
  onSaveGroup,
}: MahasangVehicleTypePickerDialogProps) {
  const [modalGroupName, setModalGroupName] = useState(initialGroupName);
  const [modalSelected, setModalSelected] = useState<string[]>([...initialSelected]);
  const [modalMakeDefault, setModalMakeDefault] = useState(initialMakeDefault);
  const [modalSearch, setModalSearch] = useState('');
  const [modalTab, setModalTab] = useState<ModalFilterTab>('all');
  const [modalError, setModalError] = useState<string | null>(null);

  const modalSelectedSet = useMemo(
    () => new Set(modalSelected.map((item) => item.trim().toLocaleLowerCase())),
    [modalSelected],
  );

  const searchFilteredTypes = useMemo(() => {
    const query = modalSearch.trim().toLocaleLowerCase();
    if (!query) return [...availableVehicleTypes];
    return availableVehicleTypes.filter((item) => item.toLocaleLowerCase().includes(query));
  }, [availableVehicleTypes, modalSearch]);

  const modalVisibleTypes = useMemo(() => {
    if (modalTab === 'selected') {
      return searchFilteredTypes.filter((item) => modalSelectedSet.has(item.trim().toLocaleLowerCase()));
    }
    if (modalTab === 'unselected') {
      return searchFilteredTypes.filter((item) => !modalSelectedSet.has(item.trim().toLocaleLowerCase()));
    }
    return searchFilteredTypes;
  }, [modalSelectedSet, modalTab, searchFilteredTypes]);

  const unselectedCount = Math.max(0, availableVehicleTypes.length - modalSelected.length);

  const toggleModalVehicleType = (vehicleType: string, checked: boolean) => {
    const key = vehicleType.trim().toLocaleLowerCase();
    setModalSelected((current) =>
      checked
        ? normalizeVehicleTypeList([...current, vehicleType])
        : current.filter((item) => item.trim().toLocaleLowerCase() !== key),
    );
  };

  const toggleModalCategoryPreset = (categoryVehicleTypes: string[]) => {
    const normalizedCategory = normalizeVehicleTypeList(categoryVehicleTypes);
    const allSelected = normalizedCategory.length > 0 && normalizedCategory.every((item) =>
      modalSelectedSet.has(item.trim().toLocaleLowerCase()),
    );
    if (allSelected) {
      const categoryKeys = new Set(normalizedCategory.map((item) => item.trim().toLocaleLowerCase()));
      setModalSelected((current) =>
        current.filter((item) => !categoryKeys.has(item.trim().toLocaleLowerCase())),
      );
      return;
    }
    setModalSelected((current) => normalizeVehicleTypeList([...current, ...normalizedCategory]));
  };

  const handleSelectVisibleInModal = () => {
    if (modalSearch.trim()) {
      setModalSelected((current) => normalizeVehicleTypeList([...current, ...searchFilteredTypes]));
      return;
    }
    setModalSelected(normalizeVehicleTypeList([...availableVehicleTypes]));
  };

  const applyPickerModal = () => {
    const normalizedSelection = normalizeVehicleTypeList(modalSelected);

    if (modeState.mode === 'manual') {
      onApplyManual(normalizedSelection);
      return;
    }

    const trimmedName = modalGroupName.trim();
    if (!trimmedName) {
      setModalError('समूहको नाम अनिवार्य छ।');
      return;
    }

    const duplicate = existingGroups.some((group) => {
      if (modeState.mode === 'edit-group' && group.id === modeState.groupId) {
        return false;
      }
      return group.name.trim().toLocaleLowerCase() === trimmedName.toLocaleLowerCase();
    });

    if (duplicate) {
      setModalError(`"${trimmedName}" नामको समूह पहिले नै छ।`);
      return;
    }

    onSaveGroup({
      mode: modeState.mode,
      groupId: modeState.mode === 'edit-group' ? modeState.groupId : undefined,
      name: trimmedName,
      vehicleTypes: normalizedSelection,
      makeDefault: modalMakeDefault,
    });
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {modeState.mode === 'create-group'
              ? 'नयाँ सवारी प्रकार समूह बनाउनुहोस्'
              : modeState.mode === 'edit-group'
                ? 'सवारी प्रकार समूह सम्पादन गर्नुहोस्'
                : 'कस्टम डिफल्ट सवारी प्रकार छान्नुहोस्'}
          </DialogTitle>
          <DialogDescription>
            यहाँ छानिएका सवारी प्रकारहरू महासंघ रिपोर्टको डिफल्ट सेटिङमा लागू हुनेछन्।
          </DialogDescription>
        </DialogHeader>

        {modeState.mode !== 'manual' ? (
          <div className="space-y-1.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1 space-y-1">
                <label htmlFor="mahasang-modal-group-name" className="text-xs font-medium text-foreground">
                  समूहको नाम
                </label>
                <Input
                  id="mahasang-modal-group-name"
                  value={modalGroupName}
                  onChange={(event) => {
                    setModalGroupName(event.target.value);
                    if (modalError) setModalError(null);
                  }}
                  placeholder="जस्तै: महासंघ मुख्य सवारी समूह"
                  className="h-9 text-xs"
                />
              </div>
              <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border/70 px-3 text-xs">
                <Checkbox
                  checked={modalMakeDefault}
                  onCheckedChange={(checked) => setModalMakeDefault(checked === true)}
                />
                <span>यसलाई डिफल्ट बनाउनुहोस्</span>
              </label>
            </div>
            {modalError ? <p className="text-xs text-destructive">{modalError}</p> : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={modalSearch}
              onChange={(event) => setModalSearch(event.target.value)}
              placeholder="सवारी साधन प्रकार खोज्नुहोस्..."
              aria-label="सवारी साधन प्रकार खोज्नुहोस्"
              className="h-8 pl-8 pr-8 text-xs"
            />
            {modalSearch ? (
              <button
                type="button"
                aria-label="खोज हटाउनुहोस्"
                onClick={() => setModalSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1 rounded-md border border-border/70 bg-muted/20 p-0.5">
            <Button
              type="button"
              size="xs"
              variant={modalTab === 'all' ? 'secondary' : 'ghost'}
              onClick={() => setModalTab('all')}
            >
              सबै ({toNepaliDigits(availableVehicleTypes.length)})
            </Button>
            <Button
              type="button"
              size="xs"
              variant={modalTab === 'selected' ? 'secondary' : 'ghost'}
              onClick={() => setModalTab('selected')}
            >
              छानिएका ({toNepaliDigits(modalSelected.length)})
            </Button>
            <Button
              type="button"
              size="xs"
              variant={modalTab === 'unselected' ? 'secondary' : 'ghost'}
              onClick={() => setModalTab('unselected')}
            >
              नछानिएका ({toNepaliDigits(unselectedCount)})
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {categories.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-muted-foreground">श्रेणी:</span>
              {categories.map((category) => {
                const categorySelected = category.vehicleTypes.length > 0
                  && category.vehicleTypes.every((type) =>
                    modalSelectedSet.has(type.trim().toLocaleLowerCase()),
                  );
                return (
                  <Button
                    key={category.id}
                    type="button"
                    size="xs"
                    variant={categorySelected ? 'secondary' : 'outline'}
                    onClick={() => toggleModalCategoryPreset(category.vehicleTypes)}
                  >
                    {category.category} ({toNepaliDigits(category.vehicleTypes.length)})
                  </Button>
                );
              })}
            </div>
          ) : <span />}

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={handleSelectVisibleInModal}
              disabled={availableVehicleTypes.length === 0 || (Boolean(modalSearch.trim()) && searchFilteredTypes.length === 0)}
            >
              {modalSearch.trim() ? 'देखिएका छान्नुहोस्' : 'सबै छान्नुहोस्'}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setModalSelected([])}
              disabled={modalSelected.length === 0}
            >
              खाली गर्नुहोस्
            </Button>
          </div>
        </div>

        <div className="grid max-h-72 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
          {modalVisibleTypes.length === 0 ? (
            <p className="col-span-full py-6 text-center text-xs text-muted-foreground">
              सवारी साधन प्रकार भेटिएन।
            </p>
          ) : modalVisibleTypes.map((vehicleType) => {
            const checked = modalSelectedSet.has(vehicleType.trim().toLocaleLowerCase());
            return (
              <label
                key={vehicleType}
                className={`flex cursor-pointer items-center gap-2 rounded border px-2.5 py-1.5 text-xs ${
                  checked
                    ? 'border-primary/50 bg-primary/5 font-medium text-foreground'
                    : 'border-border/60 hover:bg-muted/40'
                }`}
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={(value) => toggleModalVehicleType(vehicleType, value === true)}
                />
                <span className="min-w-0 truncate" title={vehicleType}>{vehicleType}</span>
              </label>
            );
          })}
        </div>

        <DialogFooter className="items-center border-t border-border/70 pt-3">
          <span className="text-xs text-muted-foreground sm:mr-auto">
            छानिएका: {toNepaliDigits(modalSelected.length)} / {toNepaliDigits(availableVehicleTypes.length)} प्रकार
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            रद्द गर्नुहोस्
          </Button>
          <Button type="button" size="sm" onClick={applyPickerModal}>
            {modeState.mode === 'create-group' ? 'समूह थप्नुहोस्' : 'लागू गर्नुहोस्'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
