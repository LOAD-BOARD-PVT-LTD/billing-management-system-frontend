'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { VehicleBlacklistRecord, VehicleStatusMetadata } from '@/features/vehicle/blacklist';
import { useTranslations } from '@/utils/translations';

function toDateInput(value: string | null): string {
  return value ? value.slice(0, 10) : '';
}

function toUtcDate(value: string): string | null {
  return value ? `${value}T00:00:00.000Z` : null;
}

type VehicleBlacklistEditDialogProps = {
  record: VehicleBlacklistRecord;
  isSaving: boolean;
  onClose: () => void;
  onSave: (record: VehicleBlacklistRecord, metadata: VehicleStatusMetadata) => Promise<void>;
};

export function VehicleBlacklistEditDialog({ record, isSaving, onClose, onSave }: VehicleBlacklistEditDialogProps) {
  const { t } = useTranslations();
  const [isBlacklisted, setIsBlacklisted] = useState(record.isBlacklisted);
  const [blacklistedReason, setBlacklistedReason] = useState(record.blacklistedReason ?? '');
  const [blacklistRemovalReason, setBlacklistRemovalReason] = useState('');
  const [blacklistedAt, setBlacklistedAt] = useState(toDateInput(record.blacklistedAt));
  const [tags, setTags] = useState(record.tags.join(', '));
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (isBlacklisted && !blacklistedReason.trim()) {
      setError('कालोसूचीको कारण आवश्यक छ।');
      return;
    }
    if (record.isBlacklisted && !isBlacklisted && !blacklistRemovalReason.trim()) {
      setError(t('vehicleBlacklist.removeReasonRequired'));
      return;
    }
    setError(null);
    const metadata: VehicleStatusMetadata = {
      isBlacklisted,
      blacklistedReason: isBlacklisted ? blacklistedReason.trim() : null,
      blacklistedAt: isBlacklisted
        ? toUtcDate(blacklistedAt) ?? (record.blacklistedAt || new Date().toISOString())
        : null,
      blacklistedBy: record.blacklistedBy ?? record.performedBy,
      blacklistSource: record.blacklistSource,
      blacklistRemovalReason: record.isBlacklisted && !isBlacklisted
        ? blacklistRemovalReason.trim()
        : record.blacklistRemovalReason,
      tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean),
      ...(record.expectedVersion !== undefined ? { expectedVersion: record.expectedVersion } : {}),
    };
    try {
      await onSave(record, metadata);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('vehicleBlacklist.saveFailed'));
    }
  };

  const sourceLabel = record.blacklistSource === 'billing-member'
    ? t('vehicleBlacklist.membershipBillingMember')
    : t('vehicleBlacklist.membershipNoBilling');

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !isSaving) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>कालोसूची विवरण सम्पादन</DialogTitle>
          <DialogDescription>{record.vehicleNumber} · {record.vehicleType}</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          <dl className="grid gap-2 rounded-md border bg-muted/30 p-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">{t('vehicleBlacklist.branchLabel')}</dt>
              <dd className="font-medium">{record.branch || '—'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('vehicleBlacklist.sourceLabel')}</dt>
              <dd className="font-medium">{sourceLabel}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('vehicleBlacklist.performedByLabel')}</dt>
              <dd className="break-words font-medium">{record.blacklistedBy || record.performedBy || '—'}</dd>
            </div>
            {record.blacklistRemovalReason ? (
              <div>
                <dt className="text-muted-foreground">{t('vehicleBlacklist.removeReasonLabel')}</dt>
                <dd className="break-words font-medium">{record.blacklistRemovalReason}</dd>
              </div>
            ) : null}
          </dl>
          <section className="space-y-3 rounded-md border p-3">
            <div className="flex items-center gap-2">
              <Checkbox id="vehicle-is-blacklisted" checked={isBlacklisted} onCheckedChange={(checked) => setIsBlacklisted(checked === true)} />
              <Label htmlFor="vehicle-is-blacklisted">कालोसूचीमा राखिएको</Label>
            </div>
            {isBlacklisted ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="vehicle-blacklisted-reason">कालोसूचीको कारण</Label>
                  <Textarea id="vehicle-blacklisted-reason" value={blacklistedReason} maxLength={300} onChange={(event) => setBlacklistedReason(event.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="vehicle-blacklisted-date">कालोसूची मिति</Label>
                  <Input id="vehicle-blacklisted-date" type="date" value={blacklistedAt.slice(0, 10)} onChange={(event) => setBlacklistedAt(event.target.value)} />
                </div>
              </div>
            ) : record.isBlacklisted ? (
              <div className="space-y-1.5">
                <Label htmlFor="vehicle-blacklist-removal-reason">{t('vehicleBlacklist.removeReasonLabel')}</Label>
                <Textarea
                  id="vehicle-blacklist-removal-reason"
                  value={blacklistRemovalReason}
                  maxLength={300}
                  required
                  onChange={(event) => setBlacklistRemovalReason(event.target.value)}
                  placeholder={t('vehicleBlacklist.removeReasonPrompt')}
                />
              </div>
            ) : null}
          </section>

          <div className="space-y-1.5">
            <Label htmlFor="vehicle-status-tags">Tags (comma separated)</Label>
            <Input id="vehicle-status-tags" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="blacklisted, review" />
            <p className="text-xs text-muted-foreground">blacklisted tag कालोसूची स्थिति अनुसार स्वतः अद्यावधिक हुन्छ।</p>
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={isSaving} onClick={onClose}>{t('actions.cancel')}</Button>
          <Button type="button" disabled={isSaving} loading={isSaving} onClick={() => void submit()}>{t('actions.save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
