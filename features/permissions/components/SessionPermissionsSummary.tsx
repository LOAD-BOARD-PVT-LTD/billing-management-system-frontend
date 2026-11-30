'use client';

import { ShieldCheck } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { usePermissions } from '@/features/permissions/hooks/usePermissions';

export function SessionPermissionsSummary() {
  const { permissions, isLoading } = usePermissions();

  if (isLoading) {
    return (
      <Card className="border-border/80">
        <CardContent className="p-4 text-xs text-muted-foreground">
          सत्र अनुमति लोड हुँदैछ...
        </CardContent>
      </Card>
    );
  }

  const allowedEntries = Object.entries(permissions.allow);

  return (
    <Card className="border-border/80 shadow-none">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
          <CardTitle className="text-sm font-semibold">सत्र अनुमति सारांश</CardTitle>
        </div>
        <Badge variant={permissions.status === 'ACTIVE' ? 'success' : 'secondary'}>
          {permissions.status}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        <div className="grid gap-2 sm:grid-cols-3">
          <div>
            <span className="text-muted-foreground">Tenant:</span>{' '}
            <span className="font-medium">{permissions.tenantId ?? '—'}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Role:</span>{' '}
            <span className="font-medium">{permissions.role ?? '—'}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Branches:</span>{' '}
            <span className="font-medium">
              {permissions.branchIds.length ? permissions.branchIds.join(', ') : 'All'}
            </span>
          </div>
        </div>
        <div className="space-y-1.5">
          <p className="font-medium text-muted-foreground">अनुमति प्राप्त स्रोतहरू ({allowedEntries.length})</p>
          {allowedEntries.length === 0 ? (
            <p className="text-muted-foreground">कुनै अनुमति सक्रिय छैन (Deny-by-default)।</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {allowedEntries.map(([resource, actions]) => (
                <Badge key={resource} variant="outline" className="font-normal">
                  {resource}: {actions.join(', ')}
                </Badge>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
