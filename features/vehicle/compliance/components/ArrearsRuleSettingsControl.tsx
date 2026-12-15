'use client';

import { useState } from 'react';
import { AlertCircle, CalendarDays, ReceiptText } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { useBillingRuleConfig } from '@/features/billing-rules/hooks/useBillingRuleConfig';
import { normalizeFiscalYear } from '@/features/billing-rules/utils/fee-head-name-validation';
import { useFiscalYearManagement } from '@/features/settings/hooks/useFiscalYearManagement';
import { useArrearsRuleSettings } from '@/features/vehicle/compliance/hooks/useArrearsRuleSettings';
import type { ArrearsRuleSettings } from '@/features/vehicle/compliance/api/arrears-settings.api';
import { formatFiscalYearForDisplay } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

function matchesFiscalYear(
  candidate: string | null | undefined,
  year: { id: string; code?: string; name: string } | undefined,
  fallbackYear?: string,
): boolean {
  if (!candidate) return false;
  const rawCandidate = candidate.trim();
  const normalizedCandidate = normalizeFiscalYear(rawCandidate);
  const targets = [year?.id, year?.code, year?.name, fallbackYear].filter(
    (value): value is string => Boolean(value && value.trim()),
  );
  return targets.some((target) => {
    const trimmed = target.trim();
    return trimmed === rawCandidate || (normalizedCandidate !== '' && normalizeFiscalYear(trimmed) === normalizedCandidate);
  });
}

type SettingsSection = 'paidExpired' | 'monthlyPaid';

interface ArrearsRuleSettingsControlProps {
  section: SettingsSection;
}

export function ArrearsRuleSettingsControl({ section }: ArrearsRuleSettingsControlProps) {
  const { toast } = useToast();
  const ruleConfig = useBillingRuleConfig();
  const fiscalYearQuery = useFiscalYearManagement();
  const settingQuery = useArrearsRuleSettings();
  const [draft, setDraft] = useState<ArrearsRuleSettings | null>(null);
  const settings = draft ?? settingQuery.settings;
  const isLoading = settingQuery.isLoading || ruleConfig.isLoading || fiscalYearQuery.isLoading;
  const error = settingQuery.error || ruleConfig.error || fiscalYearQuery.error;
  const current = settings?.[section];
  const availableFiscalYears = ruleConfig.fiscalYears.length > 0
    ? ruleConfig.fiscalYears
    : fiscalYearQuery.fiscalYears;
  const paidExpiredSettings = section === 'paidExpired' ? settings?.paidExpired : undefined;
  const monthlySettings = section === 'monthlyPaid' ? settings?.monthlyPaid : undefined;
  const fiscalYear = monthlySettings?.fiscalYear ?? '';
  const selectedFiscalYearObj = section === 'monthlyPaid' && fiscalYear
    ? availableFiscalYears.find((year) => matchesFiscalYear(fiscalYear, year))
    : undefined;
  const selectedFiscalYearValue = selectedFiscalYearObj?.id ?? fiscalYear;
  const paidExpiredFeeHeads = ruleConfig.feeHeads.filter((feeHead) => feeHead.status === 'ACTIVE');
  const availableFeeHeads = ruleConfig.feeHeads.filter((feeHead) => (
    feeHead.status === 'ACTIVE'
    && (!feeHead.fiscalYear || matchesFiscalYear(feeHead.fiscalYear, selectedFiscalYearObj, fiscalYear))
  ));
  const selectedFeeHeadId = monthlySettings?.feeHeadId
    || ruleConfig.rules.find((rule) => rule.id === monthlySettings?.billingRuleId)?.feeHeadId
    || '';
  const selectedPaidExpiredFeeHeadId = paidExpiredSettings?.feeHeadId
    || ruleConfig.rules.find((rule) => rule.id === paidExpiredSettings?.billingRuleId)?.feeHeadId
    || '';
  const formatFeeHeadLabel = (feeHead: (typeof ruleConfig.feeHeads)[number]) => {
    if (!feeHead.fiscalYear) return feeHead.name;
    const year = availableFiscalYears.find((item) => matchesFiscalYear(feeHead.fiscalYear, item));
    const displayYear = formatFiscalYearForDisplay(year?.code ?? year?.name ?? feeHead.fiscalYear);
    return displayYear ? `${feeHead.name} (${displayYear})` : feeHead.name;
  };

  const updateSettings = (update: Partial<ArrearsRuleSettings[SettingsSection]>) => {
    if (!settingQuery.settings) return;
    setDraft({
      ...(draft ?? settingQuery.settings),
      [section]: { ...settingQuery.settings[section], ...draft?.[section], ...update },
    } as ArrearsRuleSettings);
  };

  const save = async () => {
    if (!settings) return;
    try {
      const settingsToSave = section === 'monthlyPaid'
        ? {
          ...settings,
          monthlyPaid: {
            ...settings.monthlyPaid,
            feeHeadId: selectedFeeHeadId,
            billingRuleId: undefined,
          },
        }
        : {
          ...settings,
          paidExpired: {
            ...settings.paidExpired,
            feeHeadId: selectedPaidExpiredFeeHeadId,
            billingRuleId: undefined,
          },
        };
      await settingQuery.save(settingsToSave);
      setDraft(null);
      toast({ title: 'बक्यौता नियम सुरक्षित भयो।' });
    } catch (cause) {
      toast({
        title: 'बक्यौता नियम सुरक्षित गर्न सकिएन।',
        description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const title = section === 'paidExpired' ? 'तिरेको तर म्याद सकिएको नियम' : 'मासिक तिरेको शीर्षक';
  const description = section === 'paidExpired'
    ? 'छानिएको शुल्क शीर्षकको भुक्तानी म्याद सकिएका सवारीलाई बक्यौता सूचीमा देखाउनुहोस्।'
    : 'छानिएको आर्थिक वर्ष र शुल्क शीर्षकका भुक्तानीलाई सूचीमा देखाउनुहोस्।';
  const Icon = section === 'paidExpired' ? ReceiptText : CalendarDays;
  const savedCurrent = settingQuery.settings?.[section];
  const isChanged = Boolean(current && savedCurrent && JSON.stringify(current) !== JSON.stringify(savedCurrent));

  return (
    <Card className="space-y-3 rounded-lg border-border/80 p-3 shadow-sm sm:p-4">
      <header className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>
        </div>
      </header>

      {error ? (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
          <Button
            type="button"
            size="xs"
            variant="link"
            className="ml-auto h-auto p-0"
            onClick={() => {
              void settingQuery.reload();
              ruleConfig.reload();
              void fiscalYearQuery.reload();
            }}
          >
            पुनः प्रयास
          </Button>
        </div>
      ) : null}

      {isLoading ? (
        <p role="status" className="text-xs text-muted-foreground">
          शुल्क शीर्षक लोड हुँदैछ...
        </p>
      ) : settings ? (
        <>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border px-3 py-2.5">
            <Checkbox
              checked={current?.enabled ?? false}
              onCheckedChange={(checked) => updateSettings({ enabled: checked === true })}
              disabled={settingQuery.isSaving}
              className="mt-0.5"
              aria-label={`${title} लागू गर्नुहोस्`}
            />
            <span className="text-sm font-medium">{title} लागू गर्नुहोस्</span>
          </label>

          {section === 'monthlyPaid' ? (
            <div className="space-y-1.5">
              <label htmlFor="arrears-fiscal-year" className="text-xs font-medium">आर्थिक वर्ष</label>
              <Select
                value={selectedFiscalYearValue}
                onValueChange={(value) => updateSettings({ fiscalYear: value, feeHeadId: '', billingRuleId: '' })}
                disabled={settingQuery.isSaving}
              >
                <SelectTrigger id="arrears-fiscal-year" aria-label="मासिक भुक्तानीको आर्थिक वर्ष">
                  <SelectValue placeholder="आर्थिक वर्ष छान्नुहोस्" />
                </SelectTrigger>
                <SelectContent>
                  {availableFiscalYears.map((year) => <SelectItem key={year.id} value={year.id}>{year.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {section === 'monthlyPaid' ? (
            <div className="space-y-1.5">
              <label htmlFor="arrears-monthly-fee-head" className="text-xs font-medium">शुल्क शीर्षक</label>
              <Select
                value={selectedFeeHeadId}
                onValueChange={(value) => updateSettings({ feeHeadId: value, billingRuleId: '' })}
                disabled={settingQuery.isSaving || !fiscalYear}
              >
                <SelectTrigger id="arrears-monthly-fee-head" aria-label="मासिक तिरेको शुल्क शीर्षक">
                  <SelectValue placeholder="शुल्क शीर्षक छान्नुहोस्" />
                </SelectTrigger>
                <SelectContent>
                  {availableFeeHeads.map((feeHead) => (
                    <SelectItem key={feeHead.id} value={feeHead.id}>{feeHead.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {availableFeeHeads.length === 0 ? (
                <p className="text-xs text-muted-foreground">छानिएको आर्थिक वर्षका लागि सक्रिय शुल्क शीर्षक उपलब्ध छैन।</p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor={`arrears-fee-head-${section}`} className="text-xs font-medium">शुल्क शीर्षक</label>
              <Select
                value={selectedPaidExpiredFeeHeadId}
                onValueChange={(value) => updateSettings({ feeHeadId: value, billingRuleId: '' })}
                disabled={settingQuery.isSaving}
              >
                <SelectTrigger id={`arrears-fee-head-${section}`} aria-label={`${title} का लागि शुल्क शीर्षक`}>
                  <SelectValue placeholder="शुल्क शीर्षक छान्नुहोस्" />
                </SelectTrigger>
                <SelectContent>
                  {paidExpiredFeeHeads.map((feeHead) => (
                    <SelectItem key={feeHead.id} value={feeHead.id}>
                      {formatFeeHeadLabel(feeHead)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {paidExpiredFeeHeads.length === 0 ? (
                <p className="text-xs text-muted-foreground">सक्रिय शुल्क शीर्षक उपलब्ध छैन।</p>
              ) : null}
            </div>
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              onClick={() => void save()}
              loading={settingQuery.isSaving}
              disabled={!isChanged || settingQuery.isSaving}
            >
              सुरक्षित गर्नुहोस्
            </Button>
          </div>
        </>
      ) : null}
    </Card>
  );
}
