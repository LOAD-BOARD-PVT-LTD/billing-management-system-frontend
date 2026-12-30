'use client';

import { useState } from 'react';
import {
  AlertCircle,
  FileText,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import { ReceiptTemplateEditor } from '@/features/platform/components/ReceiptTemplateEditor';
import {
  DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
  type ReceiptTemplateSettings,
} from '@/features/settings/api/grouped-settings.api';
import { validateReceiptTemplateSettings } from '@/features/settings/api/receipt-template.api';
import { useReceiptTemplateSettings } from '@/features/settings/hooks/useReceiptTemplateSettings';
import { Role } from '@/types/auth';
import { cn } from '@/utils/cn';

export interface ReceiptTemplateControlProps {
  organizationName?: string;
  officeAddress?: string;
  email?: string;
  logoUrl?: string;
  panNumber?: string;
  registrationNumber?: string;
  sanghBranch?: string;
  allowTenantSwitch?: boolean;
}

function areTemplatesEqual(a: ReceiptTemplateSettings, b: ReceiptTemplateSettings): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function ReceiptTemplateControl({
  organizationName,
  officeAddress,
  email,
  logoUrl,
  panNumber,
  registrationNumber,
  sanghBranch: explicitSanghBranch,
  allowTenantSwitch = false,
}: ReceiptTemplateControlProps) {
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

  const templateQuery = useReceiptTemplateSettings({
    sanghBranch: activeSanghBranch || undefined,
  });

  const [draftState, setDraftState] = useState<{
    tenantKey: string;
    value: ReceiptTemplateSettings;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const savedTemplate = templateQuery.template;
  const currentDraft = draftState && draftState.tenantKey === tenantKey ? draftState.value : null;
  const template = currentDraft ?? savedTemplate;
  const isDirty = Boolean(currentDraft && !areTemplatesEqual(currentDraft, savedTemplate));

  const updateDraft = (updater: (current: ReceiptTemplateSettings) => ReceiptTemplateSettings) => {
    setFormError(null);
    setDraftState((previous) => {
      const base = previous && previous.tenantKey === tenantKey ? previous.value : savedTemplate;
      return {
        tenantKey,
        value: updater({
          ...base,
          contactBranches: base.contactBranches.map((entry) => ({ ...entry })),
          noticeLines: [...base.noticeLines],
        }),
      };
    });
  };

  const handleSave = async () => {
    if (!isSuperAdmin || templateQuery.isSaving) return;
    const validationError = validateReceiptTemplateSettings(template);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    try {
      await templateQuery.save(template);
      setDraftState(null);
      setFormError(null);
      toast({
        title: 'Receipt template saved',
        description: `Billing receipt template updated for ${organizationName || activeSanghBranch || 'active tenant'}.`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to save receipt template.';
      setFormError(message);
      toast({
        title: 'Save failed',
        description: message,
        variant: 'destructive',
      });
    }
  };

  const handleReset = () => {
    setDraftState(null);
    setFormError(null);
  };

  const handleRestoreDefaults = () => {
    if (!isSuperAdmin) return;
    setFormError(null);
    setDraftState({
      tenantKey,
      value: {
        ...DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
        contactBranches: [],
        noticeLines: [],
      },
    });
  };

  const nonAllTenants = availableTenants.filter((item) => item.trim() && item.trim().toLowerCase() !== 'all');

  return (
    <Card className="rounded-xl border-border/80 bg-white shadow-none">
      <CardContent className="space-y-5 p-5">
        <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 lg:flex-row lg:items-center">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF6F0] text-[#EA5A29]">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#111215]">Billing Receipt Template</h2>
                <Badge variant="outline" size="sm" className="text-[10px]">
                  SettingResource · receipts.template
                </Badge>
                {isDirty ? (
                  <Badge variant="outline" size="sm" className="border-[#EA5A29]/40 bg-[#FFF6F0] text-[10px] text-[#EA5A29]">
                    Unsaved changes
                  </Badge>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Configure tenant receipt layout, title, office branding overrides, visible metadata, and contact numbers.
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
                <SelectTrigger className="h-8 w-52 bg-white text-xs" aria-label="Select tenant for receipt template">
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
              disabled={templateQuery.isFetching}
              onClick={() => void templateQuery.reload()}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', templateQuery.isFetching && 'animate-spin')} aria-hidden="true" />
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
            <span>SuperAdmin access is required to modify billing receipt templates.</span>
          </div>
        ) : null}

        {(formError || templateQuery.error) ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs text-destructive"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{formError || templateQuery.error}</span>
          </div>
        ) : null}

        <ReceiptTemplateEditor
          template={template}
          onChange={updateDraft}
          disabled={!isSuperAdmin}
          organizationName={organizationName}
          officeAddress={officeAddress}
          email={email}
          logoUrl={logoUrl}
          panNumber={panNumber}
          registrationNumber={registrationNumber}
          footerActionSlot={(
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!isSuperAdmin || templateQuery.isSaving}
                onClick={handleRestoreDefaults}
              >
                Reset to Defaults
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  disabled={!isDirty || templateQuery.isSaving}
                  onClick={handleReset}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Discard
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5 bg-[#EA5A29] text-white hover:bg-[#CE4522]"
                  disabled={!isSuperAdmin || templateQuery.isSaving}
                  loading={templateQuery.isSaving}
                  onClick={() => void handleSave()}
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  Save Receipt Template
                </Button>
              </div>
            </div>
          )}
        />
      </CardContent>
    </Card>
  );
}
