'use client';

import { AlertCircle, CheckCircle2, Flag, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { MemberStatus } from '@/features/members/model/member';

const STATUS_LABELS: Record<MemberStatus, string> = {
  ACTIVE: 'सक्रिय',
  NEW: 'नयाँ सदस्यता',
  INACTIVE: 'निष्क्रिय',
  DISPLACED: 'विस्थापित',
  BLACKLISTED: 'कालोसूची',
};

export function MemberStatusBadge({
  status,
  billingStatus,
  isDisplaced,
  isBlacklisted,
}: {
  status: MemberStatus;
  billingStatus?: MemberStatus;
  isDisplaced?: boolean;
  isBlacklisted?: boolean;
}) {
  const displaced = isDisplaced ?? status === 'DISPLACED';
  const blacklisted = isBlacklisted ?? status === 'BLACKLISTED';
  if (displaced || blacklisted) {
    const rawBaseStatus = billingStatus
      ?? (status === 'DISPLACED' || status === 'BLACKLISTED' ? 'INACTIVE' : status);
    const baseStatus = (rawBaseStatus === 'DISPLACED' || rawBaseStatus === 'BLACKLISTED')
      ? 'INACTIVE'
      : rawBaseStatus;
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {statusBadge(baseStatus)}
        {displaced ? displacedBadge() : null}
        {blacklisted ? statusBadge('BLACKLISTED') : null}
      </span>
    );
  }
  return statusBadge(status);
}

function displacedBadge() {
  return (
    <Badge
      variant="outline"
      className="whitespace-nowrap rounded-full border-amber-300 bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800 shadow-2xs"
      icon={<Flag className="size-3 fill-current" aria-hidden="true" />}
    >
      {STATUS_LABELS.DISPLACED}
    </Badge>
  );
}

function statusBadge(status: MemberStatus) {
  if (status === 'BLACKLISTED') {
    return (
      <Badge
        variant="destructive"
        className="whitespace-nowrap rounded-full"
        icon={<ShieldAlert className="size-3.5" aria-hidden="true" />}
      >
        {STATUS_LABELS[status]}
      </Badge>
    );
  }
  if (status === 'DISPLACED') {
    return displacedBadge();
  }
  if (status === 'ACTIVE') {
    return (
      <Badge
        variant="success"
        className="whitespace-nowrap rounded-full"
        icon={<CheckCircle2 className="size-3.5" aria-hidden="true" />}
      >
        {STATUS_LABELS[status]}
      </Badge>
    );
  }
  if (status === 'NEW') {
    return (
      <Badge
        variant="outline"
        className="whitespace-nowrap rounded-full border-border bg-background text-foreground shadow-2xs"
      >
        {STATUS_LABELS[status]}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="whitespace-nowrap rounded-full border-border/80 bg-muted/40 text-muted-foreground"
      icon={<AlertCircle className="size-3.5" aria-hidden="true" />}
    >
      {STATUS_LABELS[status]}
    </Badge>
  );
}

export { STATUS_LABELS };
