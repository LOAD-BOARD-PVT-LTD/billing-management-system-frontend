'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Plus, RefreshCw, Shield, Sparkles, Wrench } from 'lucide-react';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useOrganization } from '@/contexts/organization-context';
import { SessionPermissionsSummary } from '@/features/permissions/components/SessionPermissionsSummary';
import { usePermissionResources } from '@/features/permissions/hooks/usePermissionResources';
import type {
  PermissionCatalogResource,
  PermissionMap,
  RolePermissionPolicy,
} from '@/features/permissions/types/permission.types';

const FALLBACK_CATALOG_RESOURCES: PermissionCatalogResource[] = [
  { resource: 'BillResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE', 'PRINT', 'ROLLBACK'] },
  { resource: 'MemberResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] },
  { resource: 'VehicleResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE', 'SYNC'] },
  { resource: 'ReportResource', actions: ['READ', 'EXPORT'] },
  { resource: 'BillingRuleResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] },
  { resource: 'BillingEntityResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] },
  { resource: 'BranchResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] },
  { resource: 'UserResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] },
  { resource: 'SettingResource', actions: ['READ', 'UPDATE', 'MANAGE'] },
  { resource: 'PermissionResource', actions: ['CREATE', 'READ', 'UPDATE', 'MANAGE'] },
  { resource: 'AuditTrailResource', actions: ['READ'] },
];

type PolicyDraft = {
  id?: string;
  tenantId: string;
  role: string;
  status: 'ACTIVE' | 'INACTIVE';
  branchIdsText: string;
  allow: PermissionMap;
  deny: PermissionMap;
  requireAuditText: string;
};

function parseCsvList(value: string): string[] {
  return Array.from(new Set(
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  ));
}

function summarizePermissionCount(map: PermissionMap): number {
  return Object.values(map).reduce((sum, actions) => sum + actions.length, 0);
}

export function PermissionManagementConsole() {
  const { user } = useAuth();
  const { organizationId } = useOrganization();
  const { toast } = useToast();
  const defaultTenant = user?.tenantId || organizationId || '';
  const [tenantFilter, setTenantFilter] = useState(defaultTenant);
  const {
    catalog,
    policies,
    isLoading,
    isFetching,
    isMutating,
    error,
    reload,
    createPolicy,
    updatePolicy,
    seedDefaults,
    repairAccess,
  } = usePermissionResources(tenantFilter.trim() || undefined);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const isRefreshing = isManualRefreshing || isFetching;

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsManualRefreshing(true);
    try {
      const results = await reload();
      const firstError = results.find((result) => result.error)?.error;
      if (firstError) {
        toast({
          title: 'अनुमति विवरण रिफ्रेस गर्न सकिएन',
          description: firstError instanceof Error ? firstError.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
          variant: 'destructive',
        });
      }
    } catch (cause) {
      toast({
        title: 'अनुमति विवरण रिफ्रेस गर्न सकिएन',
        description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    } finally {
      setIsManualRefreshing(false);
    }
  };

  const [draft, setDraft] = useState<PolicyDraft | null>(null);

  const catalogResources = useMemo(
    () => (catalog.resources.length > 0 ? catalog.resources : FALLBACK_CATALOG_RESOURCES),
    [catalog.resources],
  );

  const openCreatePanel = () => {
    setDraft({
      tenantId: tenantFilter.trim() || defaultTenant || 'default',
      role: 'Cashier',
      status: 'ACTIVE',
      branchIdsText: '',
      allow: { BillResource: ['CREATE', 'READ', 'PRINT'] },
      deny: {},
      requireAuditText: '',
    });
  };

  const openEditPanel = (policy: RolePermissionPolicy) => {
    setDraft({
      id: policy.id,
      tenantId: policy.tenantId,
      role: policy.role,
      status: policy.status,
      branchIdsText: policy.branchIds.join(', '),
      allow: structuredClone(policy.allow),
      deny: structuredClone(policy.deny),
      requireAuditText: policy.requireAudit.join(', '),
    });
  };

  const toggleMatrixAction = (
    target: 'allow' | 'deny',
    resource: string,
    action: string,
    checked: boolean,
  ) => {
    setDraft((current) => {
      if (!current) return current;
      const nextMap = { ...current[target] };
      const existing = nextMap[resource] ?? [];
      if (checked) {
        nextMap[resource] = Array.from(new Set([...existing, action]));
      } else {
        const filtered = existing.filter((item) => item !== action);
        if (filtered.length > 0) nextMap[resource] = filtered;
        else delete nextMap[resource];
      }
      return {
        ...current,
        [target]: nextMap,
      };
    });
  };

  const handleSave = async () => {
    if (!draft) return;
    const branchIds = parseCsvList(draft.branchIdsText).map((item) => (/^\d+$/u.test(item) ? Number(item) : item));
    const requireAudit = parseCsvList(draft.requireAuditText);
    try {
      if (draft.id) {
        await updatePolicy({
          id: draft.id,
          input: {
            schemaVersion: '1.0',
            tenantId: draft.tenantId.trim(),
            role: draft.role.trim(),
            status: draft.status,
            branchIds,
            allow: draft.allow,
            deny: draft.deny,
            requireAudit,
          },
        });
        toast({ title: 'अनुमति नीति अद्यावधिक गरियो' });
      } else {
        await createPolicy({
          schemaVersion: '1.0',
          tenantId: draft.tenantId.trim(),
          role: draft.role.trim(),
          status: draft.status,
          branchIds,
          allow: draft.allow,
          deny: draft.deny,
          requireAudit,
        });
        toast({ title: 'नयाँ अनुमति नीति सिर्जना गरियो' });
      }
      setDraft(null);
    } catch (cause) {
      toast({
        title: 'अनुमति नीति सुरक्षित गर्न सकिएन',
        description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const handleSeedDefaults = async () => {
    const targetTenant = tenantFilter.trim() || defaultTenant || 'default';
    try {
      await seedDefaults({ tenantId: targetTenant, cashierBranchIds: [1] });
      toast({ title: `${targetTenant} का लागि पूर्वनिर्धारित नीतिहरू सिर्जना गरियो` });
    } catch (cause) {
      toast({
        title: 'पूर्वनिर्धारित नीति सिर्जना गर्न सकिएन',
        description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const handleRepairAccess = async () => {
    try {
      await repairAccess();
      toast({ title: 'Access control मर्मत पूरा भयो' });
    } catch (cause) {
      toast({
        title: 'Access control मर्मत असफल भयो',
        description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            भूमिका र अनुमति व्यवस्थापन (Permissions v1.0)
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            प्रत्येक Tenant र Role का लागि स्रोत, कार्य, र शाखा-स्तर अनुमति नीतिहरू व्यवस्थापन गर्नुहोस्।
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void handleRefresh()} disabled={isRefreshing || isMutating} className="gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            रिफ्रेस
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void handleSeedDefaults()} disabled={isMutating} className="gap-1.5">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Seed Defaults
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void handleRepairAccess()} disabled={isMutating} className="gap-1.5">
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            Repair Access
          </Button>
          <Button type="button" size="sm" onClick={openCreatePanel} disabled={isMutating} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            नयाँ नीति थप्नुहोस्
          </Button>
        </div>
      </div>

      <SessionPermissionsSummary />

      {draft ? (
        <Card className="border-border/80 shadow-sm">
          <CardHeader className="flex flex-col gap-3 border-b bg-muted/30 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base font-semibold">
                {draft.id ? 'अनुमति नीति सम्पादन गर्नुहोस्' : 'नयाँ अनुमति नीति सिर्जना गर्नुहोस्'}
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                प्रत्येक स्रोत (Resource) र कार्य (Action) का लागि Allow / Deny नियम सेट गर्नुहोस्।
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 self-start sm:self-auto"
              onClick={() => setDraft(null)}
              disabled={isMutating}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Policies
            </Button>
          </CardHeader>
          <CardContent className="space-y-5 p-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="policy-tenant-id">Tenant ID</Label>
                <Input
                  id="policy-tenant-id"
                  value={draft.tenantId}
                  onChange={(event) => setDraft({ ...draft, tenantId: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="policy-role">Role</Label>
                <Input
                  id="policy-role"
                  value={draft.role}
                  onChange={(event) => setDraft({ ...draft, role: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="policy-status">Status</Label>
                <Select
                  value={draft.status}
                  onValueChange={(value) => setDraft({ ...draft, status: value === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE' })}
                >
                  <SelectTrigger id="policy-status"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ACTIVE">ACTIVE</SelectItem>
                    <SelectItem value="INACTIVE">INACTIVE</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="policy-branches">Branch IDs (comma-separated, blank = all)</Label>
                <Input
                  id="policy-branches"
                  value={draft.branchIdsText}
                  onChange={(event) => setDraft({ ...draft, branchIdsText: event.target.value })}
                  placeholder="उदा. 1, 2"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="policy-audit">Require Audit (comma-separated)</Label>
                <Input
                  id="policy-audit"
                  value={draft.requireAuditText}
                  onChange={(event) => setDraft({ ...draft, requireAuditText: event.target.value })}
                  placeholder="उदा. BillResource:DELETE, BillResource:ROLLBACK"
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-foreground">Resource &amp; Action Permissions</p>
              <div className="overflow-x-auto rounded-md border border-border">
                <Table stickyHeader={false} containerClassName="rounded-none border-0">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Resource</TableHead>
                      <TableHead>Allowed Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {catalogResources.map((item) => (
                      <TableRow key={item.resource}>
                        <TableCell className="align-top text-xs font-medium">{item.label || item.resource}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-3">
                            {item.actions.map((action) => {
                              const allowed = (draft.allow[item.resource] ?? []).includes(action);
                              return (
                                <label key={action} className="inline-flex items-center gap-1.5 text-xs">
                                  <Checkbox
                                    checked={allowed}
                                    onCheckedChange={(checked) => toggleMatrixAction('allow', item.resource, action, checked === true)}
                                  />
                                  <span>{action}</span>
                                </label>
                              );
                            })}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
              <Button type="button" variant="outline" onClick={() => setDraft(null)} disabled={isMutating}>
                रद्द गर्नुहोस्
              </Button>
              <Button
                type="button"
                onClick={() => void handleSave()}
                disabled={isMutating || !draft.tenantId.trim() || !draft.role.trim()}
                className="gap-1.5"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {draft.id ? 'परिवर्तन सेभ गर्नुहोस्' : 'नीति सिर्जना गर्नुहोस्'}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-border/80 shadow-sm">
        <CardHeader className="flex flex-col gap-3 border-b bg-muted/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
            <CardTitle className="text-sm font-semibold">Role Permission Policies</CardTitle>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="permission-tenant-filter" className="text-xs text-muted-foreground">
              Tenant ID:
            </Label>
            <Input
              id="permission-tenant-filter"
              value={tenantFilter}
              onChange={(event) => setTenantFilter(event.target.value)}
              placeholder="सबै tenant वा ID लेख्नुहोस्..."
              className="h-8 w-52 text-xs"
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {error ? (
            <p role="alert" className="m-4 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
              {error}
            </p>
          ) : null}
          {isLoading ? (
            <LoadingSpinner label="अनुमति नीतिहरू लोड हुँदैछन्..." className="py-12" />
          ) : (
            <Table containerClassName="rounded-none border-0">
              <TableHeader>
                <TableRow>
                  <TableHead>Role</TableHead>
                  <TableHead>Tenant</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Branches</TableHead>
                  <TableHead className="text-right">Allowed Actions</TableHead>
                  <TableHead className="text-right">Denied Actions</TableHead>
                  <TableHead className="w-28 text-right">कार्य</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {policies.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-28 text-center text-xs text-muted-foreground">
                      कुनै अनुमति नीति फेला परेन। नयाँ नीति थप्नुहोस् वा Seed Defaults प्रयोग गर्नुहोस्।
                    </TableCell>
                  </TableRow>
                ) : (
                  policies.map((policy) => (
                    <TableRow key={policy.id ?? `${policy.tenantId}:${policy.role}`}>
                      <TableCell className="font-medium">{policy.role}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{policy.tenantId}</TableCell>
                      <TableCell>
                        <Badge variant={policy.status === 'ACTIVE' ? 'success' : 'secondary'}>
                          {policy.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {policy.branchIds.length ? policy.branchIds.join(', ') : 'All (*)'}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{summarizePermissionCount(policy.allow)}</TableCell>
                      <TableCell className="text-right tabular-nums">{summarizePermissionCount(policy.deny)}</TableCell>
                      <TableCell className="text-right">
                        <Button type="button" variant="outline" size="xs" onClick={() => openEditPanel(policy)}>
                          सम्पादन
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
        </Card>
      )}
    </div>
  );
}
