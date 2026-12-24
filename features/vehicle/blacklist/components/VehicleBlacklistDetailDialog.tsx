'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  LoaderCircle,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import { fetchVehicleBlacklistHistory } from '@/features/vehicle/blacklist/api/vehicle-blacklist.api';
import {
  formatBlacklistAdDate,
  formatBlacklistBsDate,
  isBillingMemberBlacklistRecord,
  parseVehicleBlacklistHistory,
} from '@/features/vehicle/blacklist/utils/blacklist-history';
import { toNepaliDigits } from '@/utils/numbers';
import { useTranslations } from '@/utils/translations';

type VehicleBlacklistDetailDialogProps = {
  record: VehicleBlacklistRecord;
  onClose: () => void;
};

export function VehicleBlacklistDetailDialog({ record, onClose }: VehicleBlacklistDetailDialogProps) {
  const { t } = useTranslations();
  const isMember = isBillingMemberBlacklistRecord(record);
  const sourceLabel = isMember
    ? t('vehicleBlacklist.membershipBillingMember')
    : t('vehicleBlacklist.membershipNoBilling');

  const fallbackSummary = useMemo(
    () => parseVehicleBlacklistHistory(null, record),
    [record],
  );

  const historyQuery = useQuery({
    queryKey: ['vehicle-blacklist', 'history', record.vehicleId || record.id, record.vehicleNumber],
    queryFn: ({ signal }) => fetchVehicleBlacklistHistory(record, signal),
  });

  const summary = historyQuery.data ?? fallbackSummary;
  const updatedDate = summary.lastBlacklistedAt ?? record.blacklistedAt;
  const firstAdLabel = formatBlacklistAdDate(summary.firstBlacklistedAt, false);
  const lastAdLabel = formatBlacklistAdDate(summary.lastBlacklistedAt, true);
  const actor = record.blacklistedBy || record.performedBy;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] space-y-5 overflow-y-auto p-6 sm:max-w-4xl">
        <DialogHeader className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle className="text-lg font-bold">{t('vehicleBlacklist.detailTitle')}</DialogTitle>
            <Badge variant={isMember ? 'secondary' : 'outline'} className="text-xs font-medium">
              {sourceLabel}{isMember && record.memberNumber ? ` · ${record.memberNumber}` : ''}
            </Badge>
          </div>
          <DialogDescription className="sr-only">
            {record.vehicleNumber}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5 rounded-2xl border border-border/80 bg-card p-5 shadow-2xs sm:flex-row sm:items-start">
          <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <Truck className="size-8" aria-hidden="true" />
          </div>
          <dl className="grid min-w-0 flex-1 grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-3">
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">सवारी नं.</dt>
              <dd className="break-words text-sm font-bold text-foreground">{record.vehicleNumber || '—'}</dd>
            </div>
            <div className="space-y-1.5">
              <dt className="text-xs text-muted-foreground">{t('vehicleBlacklist.currentStatusLabel')}</dt>
              <dd>
                <span
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold shadow-2xs ${
                    record.isBlacklisted
                      ? 'border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                  }`}
                >
                  <span
                    className={`size-2 rounded-full ${record.isBlacklisted ? 'bg-rose-500' : 'bg-emerald-500'}`}
                    aria-hidden="true"
                  />
                  {record.isBlacklisted
                    ? t('vehicleBlacklist.blacklistedStatus')
                    : t('vehicleBlacklist.removedStatus')}
                </span>
              </dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">{t('vehicleBlacklist.updatedLabel')}</dt>
              <dd className="text-sm font-bold tabular-nums text-foreground">{formatBlacklistBsDate(updatedDate)}</dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">धनीको नाम</dt>
              <dd className="break-words text-sm font-bold text-foreground">{record.ownerName || '—'}</dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">{t('vehicleBlacklist.reasonLabel')}</dt>
              <dd className="break-words text-sm font-bold text-foreground">{record.blacklistedReason || '—'}</dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs text-muted-foreground">{t('vehicleBlacklist.performedByLabel')}</dt>
              <dd className="break-words text-sm font-bold text-foreground">{actor || '—'}</dd>
            </div>
          </dl>
        </div>

        <div className="grid grid-cols-1 divide-y divide-border/80 rounded-2xl border border-border/80 bg-card shadow-2xs sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="flex items-start gap-3 p-4">
            <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300">
              <ShieldAlert className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs leading-snug text-muted-foreground">{t('vehicleBlacklist.totalBlacklistedTimesLabel')}</p>
              <p className="text-2xl font-bold leading-tight tabular-nums text-foreground">
                {toNepaliDigits(summary.totalBlacklisted)}
              </p>
              <p className="text-xs text-muted-foreground">{t('vehicleBlacklist.blacklistedStatus')}</p>
            </div>
          </div>

          <div className="flex items-start gap-3 border-t border-border/80 p-4 sm:border-l sm:border-t-0 lg:border-l-0">
            <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300">
              <CheckCircle2 className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs leading-snug text-muted-foreground">{t('vehicleBlacklist.totalRemovedTimesLabel')}</p>
              <p className="text-2xl font-bold leading-tight tabular-nums text-foreground">
                {toNepaliDigits(summary.totalRemoved)}
              </p>
              <p className="text-xs text-muted-foreground">{t('vehicleBlacklist.removedStatus')}</p>
            </div>
          </div>

          <div className="flex items-start gap-3 border-t border-border/80 p-4 lg:border-t-0">
            <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300">
              <Calendar className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs leading-snug text-muted-foreground">{t('vehicleBlacklist.firstBlacklistedOnLabel')}</p>
              <p className="text-lg font-bold leading-snug tabular-nums text-foreground">
                {formatBlacklistBsDate(summary.firstBlacklistedAt)}
              </p>
              <p className="text-xs text-muted-foreground">{firstAdLabel || '—'}</p>
            </div>
          </div>

          <div className="flex items-start gap-3 border-t border-border/80 p-4 sm:border-l lg:border-l-0 lg:border-t-0">
            <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <Clock className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs leading-snug text-muted-foreground">{t('vehicleBlacklist.lastBlacklistedOnLabel')}</p>
              <p className="text-lg font-bold leading-snug tabular-nums text-foreground">
                {formatBlacklistBsDate(summary.lastBlacklistedAt)}
              </p>
              <p className="text-xs text-muted-foreground">{lastAdLabel || '—'}</p>
            </div>
          </div>
        </div>

        <section className="space-y-3" aria-label={t('vehicleBlacklist.historyTimelineTitle')}>
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-bold text-foreground">{t('vehicleBlacklist.historyTimelineTitle')}</h3>
            {historyQuery.isFetching ? (
              <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
            ) : null}
          </div>

          {historyQuery.isError ? (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
              {t('vehicleBlacklist.detailLoadFailed')}
            </p>
          ) : null}

          <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card shadow-2xs">
            <table className="w-full min-w-[600px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border/80 bg-muted/40 text-left text-xs font-semibold text-muted-foreground">
                  <th className="w-16 px-4 py-3" aria-label="चिह्न" />
                  <th className="px-4 py-3">{t('vehicleBlacklist.timelineActionColumn')}</th>
                  <th className="px-4 py-3">{t('vehicleBlacklist.reasonLabel')}</th>
                  <th className="px-4 py-3">{t('vehicleBlacklist.performedByLabel')}</th>
                  <th className="px-4 py-3">{t('vehicleBlacklist.timelineDateTimeColumn')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {summary.events.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-sm text-muted-foreground">
                      इतिहास विवरण उपलब्ध छैन।
                    </td>
                  </tr>
                ) : (
                  summary.events.map((event) => {
                    const isAdded = event.action === 'ADDED';
                    const eventAdDate = formatBlacklistAdDate(event.timestamp, true);
                    return (
                      <tr key={event.id} className="align-middle">
                        <td className="px-4 py-4">
                          <span
                            className={`flex size-9 items-center justify-center rounded-full ${
                              isAdded
                                ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {isAdded ? (
                              <AlertCircle className="size-5" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="size-5" aria-hidden="true" />
                            )}
                          </span>
                        </td>
                        <td className={`whitespace-nowrap px-4 py-4 font-semibold ${isAdded ? 'text-rose-600 dark:text-rose-300' : 'text-emerald-600 dark:text-emerald-300'}`}>
                          {isAdded ? t('vehicleBlacklist.timelineAdded') : t('vehicleBlacklist.timelineRemoved')}
                        </td>
                        <td className="max-w-xs break-words px-4 py-4 text-foreground">
                          {event.reason || '—'}
                        </td>
                        <td className="break-words px-4 py-4 text-foreground">
                          {event.performedBy || '—'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-4">
                          <p className="font-medium tabular-nums text-foreground">{formatBlacklistBsDate(event.timestamp)}</p>
                          {eventAdDate ? (
                            <p className="text-xs text-muted-foreground">{eventAdDate}</p>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </DialogContent>
    </Dialog>
  );
}
