'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { BillingVehicle } from '@/features/billing/model/types';
import type { SimilarPhysicalVehicleCandidate } from '@/features/vehicle/identity/utils/vehicle-identity-matcher';

export type SamePhysicalVehicleDialogProps = {
  open: boolean;
  tqmsVehicle: BillingVehicle;
  candidate: SimilarPhysicalVehicleCandidate;
  isSubmitting?: boolean;
  errorMessage?: string | null;
  onConfirmSameVehicle: (candidate: SimilarPhysicalVehicleCandidate) => Promise<void> | void;
  onConfirmDifferentVehicle: (
    candidate: SimilarPhysicalVehicleCandidate,
    reason: string,
  ) => Promise<void> | void;
  onCancel: () => void;
};

export function SamePhysicalVehicleDialog({
  open,
  tqmsVehicle,
  candidate,
  isSubmitting = false,
  errorMessage = null,
  onConfirmSameVehicle,
  onConfirmDifferentVehicle,
  onCancel,
}: SamePhysicalVehicleDialogProps) {
  const [confirmingDistinct, setConfirmingDistinct] = useState(false);
  const [distinctReason, setDistinctReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const activeError = errorMessage ?? localError;

  const handleDifferentClick = async () => {
    if (candidate.isBlacklisted && !confirmingDistinct) {
      setConfirmingDistinct(true);
      setLocalError(null);
      return;
    }
    const trimmedReason = distinctReason.trim();
    if (candidate.isBlacklisted && !trimmedReason) {
      setLocalError('कालोसूची सवारीसँग मिल्दोजुल्दो भएकाले फरक सवारी हुनुको कारण लेख्नुहोस्।');
      return;
    }
    setLocalError(null);
    await onConfirmDifferentVehicle(candidate, trimmedReason);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isSubmitting) onCancel();
      }}
    >
      <DialogContent className="max-w-xl" showCloseButton={!isSubmitting}>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="text-lg">के यो उही भौतिक सवारी हो?</DialogTitle>
            <Badge variant={candidate.isBlacklisted ? 'destructive' : 'secondary'}>
              {candidate.isBlacklisted ? 'कालोसूची' : 'सक्रिय सदस्य'}
            </Badge>
          </div>
          <DialogDescription>
            TQMS बाट छानिएको सवारी प्रणालीमा पहिले नै रहेको अर्को सवारी विवरणसँग मिल्दोजुल्दो देखियो।
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-md border border-border bg-muted/30 p-3 text-sm">
            <p className="mb-1 text-xs font-semibold text-muted-foreground">TQMS बाट छानिएको सवारी</p>
            <p className="font-semibold text-foreground">{tqmsVehicle.vehicleNumber || '—'}</p>
            <p className="text-xs text-muted-foreground">ID: {tqmsVehicle.tqmsVehicleId || '—'}</p>
            <p className="mt-1.5 text-foreground">{tqmsVehicle.ownerName || '—'}</p>
            <p className="text-xs text-muted-foreground">फोन: {tqmsVehicle.phone || tqmsVehicle.smsPhone || '—'}</p>
            <p className="text-xs text-muted-foreground">प्रकार: {tqmsVehicle.vehicleType || '—'}</p>
          </div>

          <div
            className={
              candidate.isBlacklisted
                ? 'rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm'
                : 'rounded-md border border-border bg-muted/30 p-3 text-sm'
            }
          >
            <p className="mb-1 text-xs font-semibold text-muted-foreground">प्रणालीमा रहेको सवारी</p>
            <p className="font-semibold text-foreground">{candidate.vehicleNumber || '—'}</p>
            <p className="text-xs text-muted-foreground">ID: {candidate.vehicleId || '—'}</p>
            <p className="mt-1.5 text-foreground">{candidate.ownerName || '—'}</p>
            <p className="text-xs text-muted-foreground">फोन: {candidate.phone || '—'}</p>
            <p className="text-xs text-muted-foreground">प्रकार: {candidate.vehicleType || '—'}</p>
            {candidate.blacklistedReason ? (
              <p className="mt-1 text-xs font-medium text-destructive">
                कारण: {candidate.blacklistedReason}
              </p>
            ) : null}
          </div>
        </div>

        <div className="rounded-md border border-border/80 bg-background px-3 py-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">मिल्ने आधारहरू: </span>
          {candidate.reasons.join(' • ')}
        </div>

        {confirmingDistinct || !candidate.isBlacklisted ? (
          <div className="space-y-1.5">
            <Label htmlFor="distinct-vehicle-reason" className="text-xs">
              {candidate.isBlacklisted
                ? 'फरक सवारी पुष्टि गर्ने कारण (अनिवार्य)'
                : 'टिप्पणी (ऐच्छिक)'}
            </Label>
            <Textarea
              id="distinct-vehicle-reason"
              rows={2}
              value={distinctReason}
              onChange={(event) => {
                setDistinctReason(event.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder="जस्तै: एकै धनीको अर्को छुट्टै गाडी हो..."
              disabled={isSubmitting}
            />
          </div>
        ) : null}

        {activeError ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {activeError}
          </p>
        ) : null}

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            रद्द गर्नुहोस्
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleDifferentClick()}
              disabled={isSubmitting}
            >
              होइन, फरक सवारी हो
            </Button>
            <Button
              type="button"
              variant={candidate.isBlacklisted ? 'destructive' : 'default'}
              onClick={() => void onConfirmSameVehicle(candidate)}
              disabled={isSubmitting}
            >
              {isSubmitting ? 'लिंक हुँदैछ...' : 'हो, उही सवारी हो'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
