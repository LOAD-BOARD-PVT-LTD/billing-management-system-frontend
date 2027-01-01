'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Hash,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import {
  normalizeSanghCode,
  sanitizeSanghCodeInput,
  saveTenantSanghCode,
  validateSanghCode,
} from '@/features/settings/api/grouped-settings.api';
import { useGroupedSettingsQuery } from '@/features/settings/hooks/useGroupedSettings';
import { bootstrapKeys, settingsKeys } from '@/lib/query/query-keys';
import { Role } from '@/types/auth';
import { cn } from '@/utils/cn';

export interface TenantSanghCodeControlProps {
  sanghBranch?: string;
  organizationName?: string;
  allowTenantSwitch?: boolean;
}

export function TenantSanghCodeControl({
  sanghBranch: explicitSanghBranch,
  organizationName,
  allowTenantSwitch = false,
}: TenantSanghCodeControlProps) {
  const { user, hasRole } = useAuth();
  const {
    sanghBranch: contextSanghBranch,
    availableTenants,
    setActiveSanghBranch,
  } = useTenantContext();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const isSuperAdmin = hasRole(Role.SuperAdmin) || user?.role?.trim().toLowerCase() === 'superadmin';
  const activeSanghBranch = explicitSanghBranch?.trim() || contextSanghBranch?.trim() || '';
  const tenantKey = activeSanghBranch || 'default';

  const sanghCodeQuery = useGroupedSettingsQuery(
    (doc) => doc.settings.sanghCode ?? '',
    { sanghBranch: activeSanghBranch || undefined, requireFullDocument: true },
  );

  const [draftState, setDraftState] = useState<{
    tenantKey: string;
    value: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const savedCode = normalizeSanghCode(sanghCodeQuery.data ?? '');
  const currentDraft = draftState && draftState.tenantKey === tenantKey ? draftState.value : null;
  const activeCode = currentDraft ?? savedCode;
  const normalizedDraft = normalizeSanghCode(activeCode);
  const isDirty = Boolean(currentDraft !== null && normalizedDraft !== savedCode);
  const inlineError = isDirty || activeCode.length > 0 ? validateSanghCode(activeCode) : null;
  const previewCode = !validateSanghCode(activeCode) ? normalizedDraft : (savedCode || 'CODE');

  const handleSave = async () => {
    if (!isSuperAdmin || isSaving) return;
    const validationError = validateSanghCode(activeCode);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      const result = await saveTenantSanghCode(normalizedDraft, activeSanghBranch || undefined);
      setDraftState(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: settingsKeys.all }),
        queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
      ]);
      toast({
        title: 'Sangh code saved',
        description: `Tenant sanghCode updated to ${result.sanghCode} for ${organizationName || activeSanghBranch || 'active tenant'}.`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to save tenant sanghCode.';
      setFormError(message);
      toast({
        title: 'Save failed',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDiscard = () => {
    setDraftState(null);
    setFormError(null);
  };

  const nonAllTenants = availableTenants.filter((item) => item.trim() && item.trim().toLowerCase() !== 'all');

  return (
    <Card className="rounded-xl border-border/80 bg-white shadow-none">
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 lg:flex-row lg:items-center">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF6F0] text-[#EA5A29]">
              <Hash className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#111215]">Tenant Sangh Code (sanghCode)</h2>
                {savedCode ? (
                  <Badge variant="outline" size="sm" className="gap-1 border-emerald-200 bg-emerald-50 text-[10px] text-emerald-800">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Configured: {savedCode}
                  </Badge>
                ) : (
                  <Badge variant="outline" size="sm" className="gap-1 border-amber-200 bg-amber-50 text-[10px] text-amber-900">
                    <AlertCircle className="h-3 w-3" aria-hidden="true" />
                    Missing — required for member creation &amp; settings
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Unique 2–16 character code saved on <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px]">SettingResource.inner_content.sanghCode</code> and used by the backend to generate member numbers.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {allowTenantSwitch && nonAllTenants.length > 0 ? (
              <Select
                value={activeSanghBranch && nonAllTenants.includes(activeSanghBranch) ? activeSanghBranch : nonAllTenants[0]}
                onValueChange={(value) => {
                  setDraftState(null);
                  setFormError(null);
                  setActiveSanghBranch(value);
                }}
              >
                <SelectTrigger className="h-8 w-52 bg-white text-xs" aria-label="Select tenant for sangh code">
                  <SelectValue placeholder="Select Sangh tenant" />
                </SelectTrigger>
                <SelectContent>
                  {nonAllTenants.map((tenant) => (
                    <SelectItem key={tenant} value={tenant}>
                      {tenant}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1.5"
              disabled={sanghCodeQuery.isFetching || isSaving}
              onClick={() => void sanghCodeQuery.refetch()}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', sanghCodeQuery.isFetching && 'animate-spin')} aria-hidden="true" />
              Refresh
            </Button>
          </div>
        </div>

        {!isSuperAdmin ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
          >
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>SuperAdmin access is required to modify tenant sanghCode.</span>
          </div>
        ) : null}

        {(formError || (sanghCodeQuery.error instanceof Error ? sanghCodeQuery.error.message : null)) ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-destructive"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{formError || (sanghCodeQuery.error instanceof Error ? sanghCodeQuery.error.message : '')}</span>
          </div>
        ) : null}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="w-full max-w-xs space-y-1.5">
            <Label htmlFor={`tenant-sangh-code-${tenantKey}`} className="text-xs font-medium">
              Sangh Code *
            </Label>
            <Input
              id={`tenant-sangh-code-${tenantKey}`}
              value={activeCode}
              disabled={!isSuperAdmin || isSaving}
              maxLength={16}
              aria-invalid={Boolean(inlineError)}
              onChange={(event) => {
                setFormError(null);
                setDraftState({
                  tenantKey,
                  value: sanitizeSanghCodeInput(event.target.value),
                });
              }}
              placeholder="e.g. NRB, LMB, PKR"
              className="h-9 font-mono text-xs uppercase tracking-wider"
            />
            {inlineError ? (
              <p role="alert" className="text-[11px] text-destructive">{inlineError}</p>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                Member number format preview:{' '}
                <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-[#111215]">
                  {previewCode}-BRANCH-1
                </code>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pb-0.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              disabled={!isDirty || isSaving}
              onClick={handleDiscard}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Discard
            </Button>
            <Button
              type="button"
              size="sm"
              className="gap-1.5 bg-[#EA5A29] text-white hover:bg-[#CE4522]"
              disabled={!isSuperAdmin || isSaving || Boolean(validateSanghCode(activeCode))}
              loading={isSaving}
              onClick={() => void handleSave()}
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              Save Sangh Code
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
