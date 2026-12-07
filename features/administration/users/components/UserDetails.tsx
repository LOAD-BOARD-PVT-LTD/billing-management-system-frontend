'use client';

import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { UserStatusBadge } from './UserStatusBadge';
import type { UserLoginLogEntry } from '../api/user-login-logs.api';
import type { UserRecord } from '../types/user.types';
import { formatLastLogin } from '../utils/user-management';
import { t } from '@/utils/translations';

export function UserDetailsContent({
  user,
  loginLogs = [],
  isLoadingLogs = false,
  canReadLogs = false,
}: {
  user: UserRecord;
  loginLogs?: readonly UserLoginLogEntry[];
  isLoadingLogs?: boolean;
  canReadLogs?: boolean;
}) {
  return (
    <div className="space-y-4">
      <dl className="grid gap-4 rounded-lg border border-border p-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.fields.name')}</dt>
          <dd className="mt-1 text-sm font-medium">{user.name || '—'}</dd>
        </div>
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-xs text-muted-foreground">{t('users.fields.email')}</dt>
          <dd className="mt-1 break-all text-sm font-medium">{user.email}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.fields.role')}</dt>
          <dd className="mt-1 text-sm font-medium">{user.role}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.fields.branch')}</dt>
          <dd className="mt-1 text-sm font-medium">{user.branchName || (user.branchId ? `ID: ${user.branchId}` : '—')}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.fields.branchId')}</dt>
          <dd className="mt-1 text-sm font-medium">{user.branchId ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.id')}</dt>
          <dd className="mt-1 font-mono text-sm">{user.id}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.table.status')}</dt>
          <dd className="mt-1"><UserStatusBadge status={user.status} /></dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('users.table.lastLogin')}</dt>
          <dd className="mt-1 text-sm font-medium">
            {formatLastLogin(user.lastLoginAt, t('users.neverLoggedIn'))}
          </dd>
        </div>
      </dl>

      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          लगइन इतिहास
        </h3>
        {!canReadLogs ? (
          <p className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
            लगइन इतिहास हेर्न AuditTrailResource (READ) अनुमति आवश्यक छ।
          </p>
        ) : isLoadingLogs ? (
          <p className="text-xs text-muted-foreground">लगइन इतिहास लोड हुँदैछ...</p>
        ) : loginLogs.length === 0 ? (
          <p className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
            यस प्रयोगकर्ताको लगइन इतिहास भेटिएन।
          </p>
        ) : (
          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {loginLogs.slice(0, 10).map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Badge
                      variant="outline"
                      className={`rounded-full px-2 py-0 text-[11px] font-medium ${
                        entry.outcome === 'SUCCESS'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : entry.outcome === 'FAILURE'
                            ? 'border-destructive/30 bg-destructive/10 text-destructive'
                            : 'border-border bg-muted text-muted-foreground'
                      }`}
                    >
                      {entry.outcome === 'SUCCESS' ? 'सफल' : entry.outcome === 'FAILURE' ? 'असफल' : 'अज्ञात'}
                    </Badge>
                    <span className="font-medium text-foreground">
                      {formatLastLogin(entry.timestamp, entry.timestamp || '—')}
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {[entry.ipAddress, entry.branchName, entry.userAgent || entry.summary].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function UserDetails({
  user,
  open,
  onOpenChange,
  loginLogs = [],
  isLoadingLogs = false,
  canReadLogs = false,
}: {
  user: UserRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loginLogs?: readonly UserLoginLogEntry[];
  isLoadingLogs?: boolean;
  canReadLogs?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('users.detailsTitle')}</DialogTitle>
          <DialogDescription>{t('users.detailsDescription')}</DialogDescription>
        </DialogHeader>
        {user && (
          <UserDetailsContent
            user={user}
            loginLogs={loginLogs}
            isLoadingLogs={isLoadingLogs}
            canReadLogs={canReadLogs}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
