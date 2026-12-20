'use client';

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  CarFront,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useReportFilterOptions } from '@/features/reports/hooks/useServerReports';
import { useMemberVehicleResourceList } from '@/features/vehicle/hooks/useVehicleResourceList';
import {
  normalizeVehicleTypeList,
  resolveDefaultMahasangVehicleTypes,
  type MahasangReportSettings,
  type MahasangVehicleTypeGroup,
} from '@/features/settings/api/mahasang-report-settings.api';
import {
  MahasangVehicleTypePickerDialog,
  type MahasangPickerModalState,
} from '@/features/settings/components/MahasangVehicleTypePickerDialog';
import { useMahasangReportSettings } from '@/features/settings/hooks/useMahasangReportSettings';
import { useVehicleTypes } from '@/features/vehicle/type/hooks/useVehicleTypes';
import { toNepaliDigits } from '@/utils/numbers';

const MANUAL_DEFAULT_MODE = '__manual__';
const ALL_DEFAULT_MODE = '__all__';
const PREVIEW_CHIP_LIMIT = 6;

export function MahasangReportSettingsControl() {
  const { toast } = useToast();
  const { isProjectedApiEnabled } = useBootstrapContext();
  const settingsQuery = useMahasangReportSettings();
  const vehicleTypesQuery = useVehicleTypes();
  const [draft, setDraft] = useState<MahasangReportSettings | null>(null);
  const [pickerModal, setPickerModal] = useState<MahasangPickerModalState | null>(null);
  const filterOptionsQuery = useReportFilterOptions(isProjectedApiEnabled && Boolean(pickerModal));
  const needsLegacyMemberVehicles = Boolean(pickerModal) && (
    !isProjectedApiEnabled
    || Boolean(filterOptionsQuery.isFetched && !filterOptionsQuery.isFetching && !(filterOptionsQuery.data?.vehicleTypes?.length))
  );
  const memberVehiclesQuery = useMemberVehicleResourceList(needsLegacyMemberVehicles);

  const settings = draft ?? settingsQuery.settings;

  const availableVehicleTypes = useMemo(() => {
    const collected: string[] = [];
    for (const record of vehicleTypesQuery.records) {
      for (const vehicleType of record.vehicleTypes) {
        collected.push(vehicleType);
      }
    }
    for (const vehicleType of filterOptionsQuery.data?.vehicleTypes ?? []) {
      collected.push(vehicleType);
    }
    for (const vehicle of memberVehiclesQuery.data ?? []) {
      if (vehicle.tqmsVehicleType && vehicle.tqmsVehicleType !== 'सवारी प्रकार उपलब्ध छैन') {
        collected.push(vehicle.tqmsVehicleType);
      }
    }
    for (const group of settings?.vehicleTypeGroups ?? []) {
      for (const vehicleType of group.vehicleTypes) {
        collected.push(vehicleType);
      }
    }
    for (const vehicleType of settings?.defaultVehicleTypes ?? []) {
      collected.push(vehicleType);
    }
    return normalizeVehicleTypeList(collected).sort((left, right) => left.localeCompare(right, 'ne'));
  }, [filterOptionsQuery.data?.vehicleTypes, memberVehiclesQuery.data, settings?.defaultVehicleTypes, settings?.vehicleTypeGroups, vehicleTypesQuery.records]);

  const activeDefaultGroup = useMemo(() => {
    if (!settings?.defaultGroupId) return null;
    return settings.vehicleTypeGroups.find((group) => group.id === settings.defaultGroupId) ?? null;
  }, [settings]);

  const activeDefaultTypes = useMemo(() => {
    if (!settings) return [];
    return resolveDefaultMahasangVehicleTypes(settings);
  }, [settings]);

  const defaultModeValue = useMemo(() => {
    if (!settings) return ALL_DEFAULT_MODE;
    if (settings.defaultGroupId) return settings.defaultGroupId;
    if (settings.defaultVehicleTypes.length > 0) return MANUAL_DEFAULT_MODE;
    return ALL_DEFAULT_MODE;
  }, [settings]);

  const statusBadgeText = useMemo(() => {
    if (!settings) return '';
    if (activeDefaultGroup) {
      return `डिफल्ट: ${activeDefaultGroup.name} (${toNepaliDigits(activeDefaultGroup.vehicleTypes.length)})`;
    }
    if (settings.defaultVehicleTypes.length > 0) {
      return `डिफल्ट: ${toNepaliDigits(settings.defaultVehicleTypes.length)} प्रकार`;
    }
    return 'डिफल्ट: सबै प्रकार';
  }, [activeDefaultGroup, settings]);

  const isChanged = Boolean(
    settings && settingsQuery.settings && JSON.stringify(settings) !== JSON.stringify(settingsQuery.settings),
  );

  const updateDraft = (updater: (current: MahasangReportSettings) => MahasangReportSettings) => {
    const base = draft ?? settingsQuery.settings;
    if (!base) return;
    setDraft(updater(base));
  };

  const handleDefaultModeChange = (value: string) => {
    if (value === ALL_DEFAULT_MODE) {
      updateDraft((current) => ({ ...current, defaultGroupId: '', defaultVehicleTypes: [] }));
      return;
    }
    if (value === MANUAL_DEFAULT_MODE) {
      updateDraft((current) => ({ ...current, defaultGroupId: '' }));
      if (settings && settings.defaultVehicleTypes.length === 0) {
        setPickerModal({ mode: 'manual' });
      }
      return;
    }
    updateDraft((current) => ({ ...current, defaultGroupId: value }));
  };

  const handleDeleteGroup = (groupId: string) => {
    updateDraft((current) => ({
      ...current,
      defaultGroupId: current.defaultGroupId === groupId ? '' : current.defaultGroupId,
      vehicleTypeGroups: current.vehicleTypeGroups.filter((group) => group.id !== groupId),
    }));
    if (pickerModal?.mode === 'edit-group' && pickerModal.groupId === groupId) {
      setPickerModal(null);
    }
  };

  const handleSaveGroupFromModal = (payload: {
    mode: 'create-group' | 'edit-group';
    groupId?: string;
    name: string;
    vehicleTypes: string[];
    makeDefault: boolean;
  }) => {
    if (payload.mode === 'create-group') {
      const id = `group-${Date.now().toString(36)}`;
      const nextGroup: MahasangVehicleTypeGroup = {
        id,
        name: payload.name,
        vehicleTypes: payload.vehicleTypes,
      };
      updateDraft((current) => ({
        ...current,
        vehicleTypeGroups: [...current.vehicleTypeGroups, nextGroup],
        defaultGroupId: payload.makeDefault ? id : current.defaultGroupId,
      }));
      setPickerModal(null);
      return;
    }

    const targetGroupId = payload.groupId ?? '';
    updateDraft((current) => ({
      ...current,
      vehicleTypeGroups: current.vehicleTypeGroups.map((group) =>
        group.id === targetGroupId
          ? { ...group, name: payload.name, vehicleTypes: payload.vehicleTypes }
          : group,
      ),
      defaultGroupId: payload.makeDefault
        ? targetGroupId
        : current.defaultGroupId === targetGroupId
          ? ''
          : current.defaultGroupId,
    }));
    setPickerModal(null);
  };

  const save = async () => {
    if (!settings) return;
    try {
      await settingsQuery.save(settings);
      setDraft(null);
      toast({ title: 'महासंघ रिपोर्ट सवारी प्रकार समूह सुरक्षित भयो।' });
    } catch (cause) {
      toast({
        title: 'सेटिङ सुरक्षित गर्न सकिएन।',
        description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const isLoading = settingsQuery.isLoading || vehicleTypesQuery.isLoading;
  const loadError = settingsQuery.error || vehicleTypesQuery.loadError;
  const previewTypes = activeDefaultTypes.slice(0, PREVIEW_CHIP_LIMIT);
  const overflowCount = Math.max(0, activeDefaultTypes.length - PREVIEW_CHIP_LIMIT);

  const primaryPickerLabel = activeDefaultGroup
    ? `सवारी प्रकार सम्पादन (${toNepaliDigits(activeDefaultGroup.vehicleTypes.length)})`
    : settings && settings.defaultVehicleTypes.length > 0
      ? `सवारी प्रकार छान्नुहोस् (${toNepaliDigits(settings.defaultVehicleTypes.length)})`
      : 'सवारी प्रकार छान्नुहोस्';

  const openPrimaryPicker = () => {
    if (activeDefaultGroup) {
      setPickerModal({ mode: 'edit-group', groupId: activeDefaultGroup.id });
      return;
    }
    setPickerModal({ mode: 'manual' });
  };

  const activeEditGroup = pickerModal?.mode === 'edit-group' && settings
    ? settings.vehicleTypeGroups.find((item) => item.id === pickerModal.groupId) ?? null
    : null;

  return (
    <Card className="space-y-4 rounded-lg border-border/80 p-4 shadow-sm sm:p-5">
      <header className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <CarFront className="size-4.5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">महासंघ रिपोर्ट सवारी प्रकार</h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            महासंघ रिपोर्ट खोल्दा डिफल्ट रूपमा छानिने सवारी प्रकार वा समूह व्यवस्थापन गर्नुहोस्।
          </p>
        </div>
        {settings ? (
          <Badge variant="secondary" className="shrink-0 gap-1 text-[10px]">
            <BadgeCheck className="size-3" aria-hidden="true" />
            {statusBadgeText}
          </Badge>
        ) : null}
      </header>

      {loadError ? (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{loadError}</span>
          <Button
            type="button"
            size="xs"
            variant="link"
            className="h-auto shrink-0 p-0"
            onClick={() => {
              void settingsQuery.reload();
              void vehicleTypesQuery.reload();
            }}
          >
            पुनः प्रयास
          </Button>
        </div>
      ) : null}

      {isLoading ? (
        <p role="status" className="py-3 text-center text-xs text-muted-foreground">
          महासंघ रिपोर्ट सवारी प्रकार सेटिङ लोड हुँदैछ...
        </p>
      ) : settings ? (
        <div className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 space-y-1.5">
              <label htmlFor="mahasang-default-mode" className="text-xs font-medium text-foreground">
                रिपोर्टको डिफल्ट चयन
              </label>
              <Select value={defaultModeValue} onValueChange={handleDefaultModeChange}>
                <SelectTrigger id="mahasang-default-mode" className="h-9 bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_DEFAULT_MODE}>सबै सवारी प्रकार (फिल्टर बिना)</SelectItem>
                  {settings.vehicleTypeGroups.map((group) => (
                    <SelectItem key={group.id} value={group.id}>
                      समूह: {group.name} ({toNepaliDigits(group.vehicleTypes.length)} प्रकार)
                    </SelectItem>
                  ))}
                  <SelectItem value={MANUAL_DEFAULT_MODE}>
                    कस्टम सूची ({toNepaliDigits(settings.defaultVehicleTypes.length)} प्रकार)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 gap-1.5"
                onClick={openPrimaryPicker}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                {primaryPickerLabel}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 gap-1.5"
                onClick={() => setPickerModal({ mode: 'create-group' })}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                नयाँ समूह
              </Button>
            </div>
          </div>

          {activeDefaultTypes.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/70 bg-muted/20 px-3 py-2">
              {previewTypes.map((vehicleType) => (
                <Badge key={vehicleType} variant="secondary" className="text-[11px] font-normal">
                  {vehicleType}
                </Badge>
              ))}
              {overflowCount > 0 ? (
                <Badge variant="outline" className="text-[11px]">
                  +{toNepaliDigits(overflowCount)} थप
                </Badge>
              ) : null}
            </div>
          ) : null}

          {settings.vehicleTypeGroups.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">समूहहरू:</span>
              {settings.vehicleTypeGroups.map((group) => {
                const isDefault = settings.defaultGroupId === group.id;
                return (
                  <div
                    key={group.id}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs"
                  >
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary"
                      onClick={() => setPickerModal({ mode: 'edit-group', groupId: group.id })}
                    >
                      <span>{group.name}</span>
                      <span className="text-muted-foreground">({toNepaliDigits(group.vehicleTypes.length)})</span>
                      {isDefault ? (
                        <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[10px]">
                          डिफल्ट
                        </Badge>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      aria-label={`${group.name} सम्पादन गर्नुहोस्`}
                      className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={() => setPickerModal({ mode: 'edit-group', groupId: group.id })}
                    >
                      <Pencil className="size-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`${group.name} हटाउनुहोस्`}
                      className="rounded p-0.5 text-destructive hover:bg-destructive/10"
                      onClick={() => handleDeleteGroup(group.id)}
                    >
                      <Trash2 className="size-3" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
            {isChanged ? (
              <span className="text-xs text-amber-600 dark:text-amber-400">
                असुरक्षित परिवर्तन बाँकी छ।
              </span>
            ) : <span />}
            <div className="flex flex-wrap items-center gap-2">
              {isChanged ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
                  परिवर्तन रद्द गर्नुहोस्
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                disabled={!isChanged || settingsQuery.isSaving}
                onClick={() => void save()}
              >
                {settingsQuery.isSaving ? 'सुरक्षित हुँदैछ...' : 'सेटिङ सुरक्षित गर्नुहोस्'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {pickerModal && settings && (pickerModal.mode !== 'edit-group' || activeEditGroup) ? (
        <MahasangVehicleTypePickerDialog
          key={pickerModal.mode === 'edit-group' ? `edit-${pickerModal.groupId}` : pickerModal.mode}
          modeState={pickerModal}
          availableVehicleTypes={availableVehicleTypes}
          categories={vehicleTypesQuery.records}
          existingGroups={settings.vehicleTypeGroups}
          initialGroupName={activeEditGroup?.name ?? ''}
          initialSelected={
            pickerModal.mode === 'manual'
              ? settings.defaultVehicleTypes
              : activeEditGroup?.vehicleTypes ?? []
          }
          initialMakeDefault={
            pickerModal.mode === 'manual'
              ? true
              : pickerModal.mode === 'create-group'
                ? !settings.defaultGroupId
                : settings.defaultGroupId === pickerModal.groupId
          }
          onClose={() => setPickerModal(null)}
          onApplyManual={(selectedTypes) => {
            updateDraft((current) => ({
              ...current,
              defaultGroupId: '',
              defaultVehicleTypes: selectedTypes,
            }));
            setPickerModal(null);
          }}
          onSaveGroup={handleSaveGroupFromModal}
        />
      ) : null}
    </Card>
  );
}
