import { CheckCircle2, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { t } from '@/utils/translations';

export function UserStatusBadge({ status }: { status: string | null | undefined }) {
  const normalized = status?.trim().toLocaleLowerCase();
  if (normalized === 'active') {
    return (
      <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50/70 font-medium text-emerald-700">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        {t('users.active')}
      </Badge>
    );
  }
  if (normalized === 'inactive') {
    return (
      <Badge variant="outline" className="gap-1 border-slate-200 bg-slate-100/80 font-medium text-slate-600">
        <XCircle className="h-3 w-3" aria-hidden="true" />
        {t('users.inactive')}
      </Badge>
    );
  }
  if (status?.trim()) {
    return <Badge variant="outline">{status}</Badge>;
  }

  return (
    <Badge variant="outline" aria-label={t('users.statusUnavailable')}>
      {t('users.statusUnavailable')}
    </Badge>
  );
}
