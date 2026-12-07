'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import { useTranslations } from '@/utils/translations';

type VehicleBlacklistRemoveDialogProps = {
  record: VehicleBlacklistRecord;
  isSaving: boolean;
  onClose: () => void;
  onConfirm: (record: VehicleBlacklistRecord, reason: string) => Promise<void>;
};

export function VehicleBlacklistRemoveDialog({ record, isSaving, onClose, onConfirm }: VehicleBlacklistRemoveDialogProps) {
  const { t } = useTranslations();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!reason.trim() || reason.trim().length > 300) {
      setError(t('vehicleBlacklist.removeReasonRequired'));
      return;
    }
    setError(null);
    try {
      await onConfirm(record, reason.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('vehicleBlacklist.saveFailed'));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !isSaving) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('vehicleBlacklist.removeConfirmTitle')}</DialogTitle>
          <DialogDescription>{`${t('vehicleBlacklist.removeConfirmBody')} ${record.vehicleNumber}`}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <label htmlFor="vehicle-blacklist-removal-reason" className="text-sm font-medium">
            {t('vehicleBlacklist.removeReasonLabel')}
          </label>
          <Textarea
            id="vehicle-blacklist-removal-reason"
            value={reason}
            maxLength={300}
            required
            aria-required="true"
            onChange={(event) => setReason(event.target.value)}
            placeholder={t('vehicleBlacklist.removeReasonPrompt')}
          />
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={isSaving} onClick={onClose}>{t('actions.cancel')}</Button>
          <Button type="button" variant="destructive" disabled={isSaving || !reason.trim()} loading={isSaving} onClick={() => void submit()}>{t('vehicleBlacklist.removeAction')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
