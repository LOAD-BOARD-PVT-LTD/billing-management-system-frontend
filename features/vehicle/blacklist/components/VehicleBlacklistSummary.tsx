'use client';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import { isBillingMemberBlacklistRecord } from '@/features/vehicle/blacklist/utils/blacklist-history';
import { useTranslations } from '@/utils/translations';
import { toNepaliDigits } from '@/utils/numbers';

export function VehicleBlacklistSummary({ records }: { records: VehicleBlacklistRecord[] }) {
  const { t } = useTranslations();
  const activeRecords = records.filter((record) => record.isBlacklisted);
  const memberCount = activeRecords.filter(isBillingMemberBlacklistRecord).length;
  const nonMemberCount = activeRecords.length - memberCount;

  return (
    <Card className="shadow-sm hover:shadow-sm">
      <CardContent className="flex flex-wrap items-center gap-2 p-4 text-sm">
        <span className="font-semibold">{t('vehicleBlacklist.totalRecordsLabel')}: {toNepaliDigits(records.length)}</span>
        <Badge variant="destructive">कालोसूची: {toNepaliDigits(activeRecords.length)}</Badge>
        <Badge variant="secondary">सदस्य कालोसूची: {toNepaliDigits(memberCount)}</Badge>
        <Badge variant="outline">गैर-सदस्य कालोसूची: {toNepaliDigits(nonMemberCount)}</Badge>
      </CardContent>
    </Card>
  );
}
