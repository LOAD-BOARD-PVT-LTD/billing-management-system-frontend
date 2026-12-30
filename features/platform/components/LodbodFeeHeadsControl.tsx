'use client';

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Lock,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useTenantContext } from '@/contexts/tenant-context';
import { useBillingRuleConfig } from '@/features/billing-rules/hooks/useBillingRuleConfig';
import type { LodbodIntegrationSettings } from '@/features/settings/api/grouped-settings.api';
import {
  buildLodbodFeeHeadOptions,
  normalizeLodbodAllowedFeeHeadIds,
  summarizeLodbodFeeHeadSelection,
  type LodbodFeeHeadOption,
} from '@/features/settings/api/lodbod-integration.api';
import { useLodbodIntegrationSettings } from '@/features/settings/hooks/useLodbodIntegrationSettings';
import { useVehicleTypes } from '@/features/vehicle/type/hooks/useVehicleTypes';
import { Role } from '@/types/auth';
import { cn } from '@/utils/cn';

export interface LodbodFeeHeadsControlProps {
  organizationName?: string;
  sanghBranch?: string;
  allowTenantSwitch?: boolean;
}

type ScopeFilter = 'ALL' | 'COMMON' | 'VEHICLE_TYPE';

function formatAmountRange(option: LodbodFeeHeadOption): string {
  if (option.minAmount === null || option.maxAmount === null) {
    return 'रकम उपलब्ध छैन';
  }
  if (option.minAmount === option.maxAmount) {
    return `रु. ${option.minAmount.toLocaleString('en-IN')}`;
  }
  return `रु. ${option.minAmount.toLocaleString('en-IN')} – ${option.maxAmount.toLocaleString('en-IN')}`;
}

function areSettingsEqual(a: LodbodIntegrationSettings, b: LodbodIntegrationSettings): boolean {
  if (a.restrictFeeHeads !== b.restrictFeeHeads) return false;
  const idsA = normalizeLodbodAllowedFeeHeadIds(a.allowedFeeHeadIds);
  const idsB = normalizeLodbodAllowedFeeHeadIds(b.allowedFeeHeadIds);
  if (idsA.length !== idsB.length) return false;
  const setB = new Set(idsB);
  return idsA.every((id) => setB.has(id));
}

export function LodbodFeeHeadsControl({
  organizationName,
  sanghBranch: explicitSanghBranch,
  allowTenantSwitch = false,
}: LodbodFeeHeadsControlProps) {
  const { user, hasRole } = useAuth();
  const {
    sanghBranch: contextSanghBranch,
    availableTenants,
    setActiveSanghBranch,
  } = useTenantContext();
  const { toast } = useToast();

  const isSuperAdmin = hasRole(Role.SuperAdmin) || user?.role?.trim().toLowerCase() === 'superadmin';
  const activeSanghBranch = explicitSanghBranch?.trim() || contextSanghBranch?.trim() || '';
  const tenantKey = activeSanghBranch || 'default';

  const integrationQuery = useLodbodIntegrationSettings(activeSanghBranch || undefined);
  const billingRuleConfig = useBillingRuleConfig();
  const vehicleTypesQuery = useVehicleTypes();

  const [draftState, setDraftState] = useState<{
    tenantKey: string;
    value: LodbodIntegrationSettings;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [fiscalYearFilter, setFiscalYearFilter] = useState('all');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('ALL');

  const currentDraft = draftState && draftState.tenantKey === tenantKey ? draftState.value : null;
  const settings = currentDraft ?? integrationQuery.settings;
  const savedSettings = integrationQuery.settings;
  const isDirty = Boolean(currentDraft && !areSettingsEqual(currentDraft, savedSettings));

  const feeHeadOptions = useMemo(
    () => buildLodbodFeeHeadOptions({
      feeHeads: billingRuleConfig.config.feeHeads,
      rules: billingRuleConfig.config.rules,
      fiscalYears: billingRuleConfig.config.fiscalYears,
      vehicleCategories: vehicleTypesQuery.records,
      selectedFeeHeadIds: settings.allowedFeeHeadIds,
    }),
    [
      billingRuleConfig.config.feeHeads,
      billingRuleConfig.config.fiscalYears,
      billingRuleConfig.config.rules,
      settings.allowedFeeHeadIds,
      vehicleTypesQuery.records,
    ],
  );

  const summary = useMemo(
    () => summarizeLodbodFeeHeadSelection(feeHeadOptions, settings),
    [feeHeadOptions, settings],
  );

  const optionById = useMemo(
    () => new Map(feeHeadOptions.map((option) => [option.id, option])),
    [feeHeadOptions],
  );

  const filteredOptions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return feeHeadOptions.filter((option) => {
      if (fiscalYearFilter !== 'all' && option.fiscalYear !== fiscalYearFilter) {
        return false;
      }
      if (scopeFilter !== 'ALL' && option.scope !== scopeFilter) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        option.name,
        option.code,
        option.id,
        option.fiscalYearName,
        option.scope,
        ...option.vehicleCategoryNames,
      ].join(' ').toLocaleLowerCase();
      return haystack.includes(query);
    });
  }, [feeHeadOptions, fiscalYearFilter, scopeFilter, search]);

  const selectedSet = useMemo(
    () => new Set(normalizeLodbodAllowedFeeHeadIds(settings.allowedFeeHeadIds)),
    [settings.allowedFeeHeadIds],
  );

  const isLoading = integrationQuery.isLoading || billingRuleConfig.isLoading || vehicleTypesQuery.isLoading;
  const isRefreshing = integrationQuery.isFetching || billingRuleConfig.isFetching || vehicleTypesQuery.isFetching;
  const loadError = integrationQuery.error || billingRuleConfig.error || vehicleTypesQuery.error;
  const isInvalidSelection = settings.restrictFeeHeads && summary.selectedCount === 0;
  const canEdit = isSuperAdmin && !integrationQuery.isSaving && !isLoading;

  const updateDraft = (updater: (previous: LodbodIntegrationSettings) => LodbodIntegrationSettings) => {
    if (!isSuperAdmin) return;
    const base = currentDraft ?? savedSettings;
    setDraftState({
      tenantKey,
      value: updater(base),
    });
  };

  const handleToggleFeeHead = (feeHeadId: string, checked: boolean) => {
    if (!canEdit || !settings.restrictFeeHeads) return;
    updateDraft((previous) => {
      const normalized = normalizeLodbodAllowedFeeHeadIds(previous.allowedFeeHeadIds);
      const nextIds = checked
        ? normalizeLodbodAllowedFeeHeadIds([...normalized, feeHeadId])
        : normalized.filter((id) => id !== feeHeadId);
      return {
        ...previous,
        allowedFeeHeadIds: nextIds,
      };
    });
  };

  const handleSelectVisible = () => {
    if (!canEdit || !settings.restrictFeeHeads) return;
    const visibleActiveIds = filteredOptions
      .filter((option) => !option.isInactive)
      .map((option) => option.id);
    updateDraft((previous) => ({
      ...previous,
      allowedFeeHeadIds: normalizeLodbodAllowedFeeHeadIds([
        ...previous.allowedFeeHeadIds,
        ...visibleActiveIds,
      ]),
    }));
  };

  const handleClearAll = () => {
    if (!canEdit || !settings.restrictFeeHeads) return;
    updateDraft((previous) => ({
      ...previous,
      allowedFeeHeadIds: [],
    }));
  };

  const handleRefresh = () => {
    void integrationQuery.reload();
    void billingRuleConfig.reload();
    void vehicleTypesQuery.reload();
  };

  const handleSave = async () => {
    if (!isSuperAdmin || integrationQuery.isSaving || isInvalidSelection) return;
    try {
      await integrationQuery.save(settings);
      setDraftState(null);
      toast({
        title: 'Lodbod शुल्क शीर्षक सेटिङ सुरक्षित भयो',
        description: settings.restrictFeeHeads
          ? `${summary.selectedCount} शुल्क शीर्षक मात्र Lodbod API मा देखाइनेछ।`
          : 'सबै सक्रिय शुल्क शीर्षक Lodbod API मा देखाइनेछ।',
      });
    } catch (error) {
      toast({
        title: 'Lodbod सेटिङ सुरक्षित गर्न सकिएन',
        description: error instanceof Error ? error.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  return (
    <Card className="rounded-xl border-border/80 bg-white shadow-none">
      <CardContent className="space-y-5 p-5">
        <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 lg:flex-row lg:items-start">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF6F0] text-[#EA5A29]">
              <PlugZap className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#111215]">
                  Lodbod Online Payment Integration — शुल्क शीर्षक नियन्त्रण
                </h2>
                <Badge
                  variant={settings.restrictFeeHeads ? 'default' : 'outline'}
                  size="sm"
                  className={cn(
                    settings.restrictFeeHeads
                      ? 'bg-[#EA5A29] text-white hover:bg-[#EA5A29]'
                      : 'border-slate-200 bg-slate-50 text-slate-700',
                  )}
                >
                  {settings.restrictFeeHeads
                    ? `Restricted · ${summary.selectedCount} selected`
                    : 'All Active Fee Heads'}
                </Badge>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                चयन गरिएको संघ (Sangh) का लागि Lodbod अनलाइन भुक्तानी (online payment) integrations API बाट कुन-कुन शुल्क शीर्षक
                उपलब्ध गराउने भन्ने कुरा यहाँबाट नियन्त्रण गर्नुहोस्।
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1 rounded-md border border-[#EA5A29]/25 bg-[#FFF6F0] px-2 py-0.5 font-medium text-[#111215]">
                  <Building2 className="h-3 w-3 text-[#EA5A29]" aria-hidden="true" />
                  Sangh: {activeSanghBranch || 'Default Tenant'}
                </span>
                {organizationName ? (
                  <span className="truncate rounded-md border border-border/70 bg-slate-50 px-2 py-0.5">
                    {organizationName}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {allowTenantSwitch && availableTenants.length > 0 ? (
              <Select
                value={activeSanghBranch || availableTenants[0]}
                onValueChange={(nextTenant) => {
                  setActiveSanghBranch(nextTenant);
                  setDraftState(null);
                }}
              >
                <SelectTrigger className="h-8 w-full text-xs sm:w-52" aria-label="Select Sangh tenant for Lodbod configuration">
                  <SelectValue placeholder="Select Sangh tenant" />
                </SelectTrigger>
                <SelectContent>
                  {availableTenants.map((tenant) => (
                    <SelectItem key={tenant} value={tenant}>
                      {tenant}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={handleRefresh}
              disabled={isRefreshing}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')} aria-hidden="true" />
              Refresh
            </Button>
          </div>
        </div>

        {!isSuperAdmin ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
          >
            <Lock className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              SuperAdmin access is required to modify Lodbod integration fee heads.
            </span>
          </div>
        ) : null}

        {loadError ? (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">{loadError}</span>
            <Button
              type="button"
              variant="link"
              size="xs"
              className="h-auto shrink-0 p-0 text-destructive"
              onClick={handleRefresh}
            >
              पुनः प्रयास
            </Button>
          </div>
        ) : null}

        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Exposure Mode
          </p>
          <div role="radiogroup" aria-label="Lodbod fee head exposure mode" className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              role="radio"
              aria-checked={!settings.restrictFeeHeads}
              disabled={!canEdit}
              onClick={() => updateDraft((previous) => ({ ...previous, restrictFeeHeads: false }))}
              className={cn(
                'flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA5A29] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
                !settings.restrictFeeHeads
                  ? 'border-[#EA5A29] bg-[#FFF6F0]'
                  : 'border-border/80 bg-white hover:bg-slate-50',
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#111215]">
                  सबै सक्रिय शुल्क शीर्षक (All Active)
                </span>
                <CheckCircle2
                  className={cn(
                    'h-4 w-4 shrink-0',
                    !settings.restrictFeeHeads ? 'text-[#EA5A29]' : 'text-slate-300',
                  )}
                  aria-hidden="true"
                />
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                पूर्वनिर्धारित अवस्था: यस संघका सबै सक्रिय शुल्क शीर्षक Lodbod API मा देखिनेछन्।
              </p>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={settings.restrictFeeHeads}
              disabled={!canEdit}
              onClick={() => updateDraft((previous) => ({ ...previous, restrictFeeHeads: true }))}
              className={cn(
                'flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA5A29] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
                settings.restrictFeeHeads
                  ? 'border-[#EA5A29] bg-[#FFF6F0]'
                  : 'border-border/80 bg-white hover:bg-slate-50',
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#111215]">
                  छानिएका शुल्क शीर्षक मात्र (Selected Only)
                </span>
                <CheckCircle2
                  className={cn(
                    'h-4 w-4 shrink-0',
                    settings.restrictFeeHeads ? 'text-[#EA5A29]' : 'text-slate-300',
                  )}
                  aria-hidden="true"
                />
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                तल चिन्ह लगाइएका शुल्क शीर्षक मात्र Lodbod API बाट उपलब्ध गराइनेछ।
              </p>
            </button>
          </div>
        </div>

        {settings.restrictFeeHeads ? (
          <div className="space-y-2 rounded-lg border border-border/70 bg-slate-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="font-semibold text-[#111215]">
                  छानिएका शुल्क शीर्षक ({summary.selectedCount})
                </span>
                <Badge variant="outline" size="sm" className="bg-white">
                  Common: {summary.commonSelectedCount}
                </Badge>
                <Badge variant="outline" size="sm" className="bg-white">
                  Vehicle Type: {summary.vehicleTypeSelectedCount}
                </Badge>
                {summary.staleSelectedIds.length > 0 ? (
                  <Badge variant="outline" size="sm" className="border-amber-300 bg-amber-50 text-amber-800">
                    <ShieldAlert className="mr-1 h-3 w-3" aria-hidden="true" />
                    {summary.staleSelectedIds.length} inactive / missing
                  </Badge>
                ) : null}
              </div>
            </div>
            {summary.selectedCount === 0 ? (
              <p className="text-xs text-amber-800">
                कम्तीमा एउटा शुल्क शीर्षक छान्नुहोस् ताकि Lodbod API मा शुल्क विवरण देखियोस्।
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {normalizeLodbodAllowedFeeHeadIds(settings.allowedFeeHeadIds).map((id) => {
                  const option = optionById.get(id);
                  const isStale = !option || option.isInactive;
                  return (
                    <span
                      key={id}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                        isStale
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : 'border-[#EA5A29]/25 bg-white text-[#111215]',
                      )}
                    >
                      <span className="truncate max-w-[14rem]">
                        {option ? `${option.name} (${option.fiscalYearName})` : `ID: ${id} (Missing)`}
                      </span>
                      {option?.isInactive ? (
                        <span className="text-[10px] text-amber-700">निष्क्रिय</span>
                      ) : null}
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => handleToggleFeeHead(id, false)}
                          aria-label={`${option?.name ?? id} हटाउनुहोस्`}
                          className="rounded-full p-0.5 text-muted-foreground hover:bg-slate-100 hover:text-foreground"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="शुल्क शीर्षक, कोड वा सवारी प्रकार खोज्नुहोस्..."
                aria-label="शुल्क शीर्षक खोज्नुहोस्"
                className="h-9 pl-8 text-xs"
              />
            </div>

            <Select value={fiscalYearFilter} onValueChange={setFiscalYearFilter}>
              <SelectTrigger className="h-9 w-full text-xs sm:w-40" aria-label="आर्थिक वर्ष फिल्टर">
                <SelectValue placeholder="सबै आर्थिक वर्ष" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">सबै आर्थिक वर्ष</SelectItem>
                {billingRuleConfig.config.fiscalYears.map((year) => (
                  <SelectItem key={year.id} value={year.id}>
                    {year.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={scopeFilter}
              onValueChange={(value) => setScopeFilter(value as ScopeFilter)}
            >
              <SelectTrigger className="h-9 w-full text-xs sm:w-40" aria-label="नियम प्रकार फिल्टर">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">सबै प्रकार</SelectItem>
                <SelectItem value="COMMON">Common Rules</SelectItem>
                <SelectItem value="VEHICLE_TYPE">Vehicle Type Rules</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {filteredOptions.length} शुल्क शीर्षक देखाइएको · {summary.totalActiveCount} सक्रिय मध्ये{' '}
              {settings.restrictFeeHeads ? summary.selectedCount : summary.totalActiveCount} उपलब्ध
            </span>
            {settings.restrictFeeHeads ? (
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={handleSelectVisible}
                  disabled={!canEdit || filteredOptions.every((option) => option.isInactive)}
                >
                  Select Visible
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={handleClearAll}
                  disabled={!canEdit || summary.selectedCount === 0}
                >
                  Clear All
                </Button>
              </div>
            ) : null}
          </div>

          {isLoading ? (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="h-20 animate-pulse rounded-lg bg-slate-100" />
              ))}
            </div>
          ) : filteredOptions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
              कुनै शुल्क शीर्षक भेटिएन। फिल्टर परिवर्तन गरी पुनः प्रयास गर्नुहोस्।
            </div>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {filteredOptions.map((option) => {
                const isChecked = settings.restrictFeeHeads ? selectedSet.has(option.id) : !option.isInactive;
                const isDisabled = !canEdit || !settings.restrictFeeHeads;
                const previewCategories = option.vehicleCategoryNames.slice(0, 3);
                const extraCategoryCount = Math.max(0, option.vehicleCategoryNames.length - previewCategories.length);

                return (
                  <label
                    key={option.id}
                    className={cn(
                      'flex items-start justify-between gap-3 rounded-lg border p-3 text-xs transition-colors',
                      settings.restrictFeeHeads && isChecked
                        ? 'border-[#EA5A29]/45 bg-[#FFF6F0]/55'
                        : 'border-border/80 bg-white',
                      option.isInactive && 'border-amber-300 bg-amber-50/40',
                      !isDisabled && 'cursor-pointer hover:bg-slate-50',
                      isDisabled && 'cursor-default opacity-85',
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#111215]">{option.name}</span>
                        <Badge variant="outline" size="sm" className="bg-white text-[10px]">
                          {option.fiscalYearName}
                        </Badge>
                        {option.isInactive ? (
                          <Badge variant="outline" size="sm" className="border-amber-300 bg-amber-50 text-[10px] text-amber-800">
                            निष्क्रिय
                          </Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Badge
                          variant="outline"
                          size="sm"
                          className={cn(
                            'text-[10px]',
                            option.scope === 'COMMON'
                              ? 'border-sky-200 bg-sky-50 text-sky-800'
                              : option.scope === 'VEHICLE_TYPE'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-slate-50 text-slate-600',
                          )}
                        >
                          {option.scope === 'COMMON'
                            ? 'Common'
                            : option.scope === 'VEHICLE_TYPE'
                              ? 'Vehicle Type'
                              : 'No Active Rule'}
                        </Badge>
                        <span className="tabular-nums">
                          {option.activeRuleCount} नियम · {formatAmountRange(option)}
                        </span>
                      </div>

                      {previewCategories.length > 0 ? (
                        <p className="truncate text-[10px] text-muted-foreground">
                          {previewCategories.join(', ')}
                          {extraCategoryCount > 0 ? ` +${extraCategoryCount} थप` : ''}
                        </p>
                      ) : null}
                    </div>

                    <Checkbox
                      checked={isChecked}
                      disabled={isDisabled}
                      onCheckedChange={(checked) => handleToggleFeeHead(option.id, checked === true)}
                      aria-label={`${option.name} (${option.fiscalYearName})`}
                      className="mt-0.5 shrink-0"
                    />
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center">
          <div className="space-y-0.5 text-[11px] text-muted-foreground">
            <p className="font-mono text-[10px] text-foreground/80">
              POST /api/integrations/lodbod/v1/vehicles/billing-details
            </p>
            <p>
              Persisted in <code className="rounded bg-slate-100 px-1 py-0.5">SettingResource → integrations.lodbod</code>
            </p>
            {isInvalidSelection ? (
              <p className="font-medium text-destructive">
                कमसेकम एउटा शुल्क शीर्षक छान्नुहोस्।
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDirty ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => setDraftState(null)}
                disabled={integrationQuery.isSaving}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              className="gap-1.5 bg-[#EA5A29] text-white hover:bg-[#CE4522]"
              onClick={() => void handleSave()}
              disabled={!isSuperAdmin || !isDirty || isInvalidSelection || integrationQuery.isSaving}
              loading={integrationQuery.isSaving}
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              Save Configuration
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
