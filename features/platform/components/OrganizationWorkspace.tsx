'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Edit3,
  GitBranch,
  Link2,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { useOrganization } from '@/contexts/organization-context';
import type { BillingEntityFields } from '@/features/administration/billing-entities/types/billing-entity.types';
import { AuditLogsConsole } from '@/features/audit/components/AuditLogsConsole';
import { PermissionManagementConsole } from '@/features/permissions';
import { OrganizationFormPanel } from '@/features/platform/components/OrganizationFormPanel';
import { LodbodFeeHeadsControl } from '@/features/platform/components/LodbodFeeHeadsControl';
import { PlatformFeatureManagement } from '@/features/platform/components/PlatformFeatureManagement';
import { ReceiptTemplateControl } from '@/features/platform/components/ReceiptTemplateControl';
import { TenantSanghCodeControl } from '@/features/platform/components/TenantSanghCodeControl';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';
import { usePlatformOverview } from '@/features/platform/hooks/usePlatformOverview';
import type {
  PlatformFeatureFlag,
  PlatformOrganizationSummary,
} from '@/features/platform/types/platform.types';
import {
  normalizeScopedSanghBranch,
  type GroupedSettingsContent,
} from '@/features/settings/api/grouped-settings.api';
import { useGroupedSettingsQuery } from '@/features/settings/hooks/useGroupedSettings';
import { derivePlatformFeatures } from '@/features/platform/utils/derive-platform-tenants';
import { resolvePublicFileUrl } from '@/shared/files';
import { cn } from '@/utils/cn';

const organizationSections = [
  { label: 'Overview', segment: '' },
  { label: 'Features', segment: 'features' },
  { label: 'Configuration', segment: 'configuration' },
  { label: 'Users', segment: 'users' },
  { label: 'Roles', segment: 'roles' },
  { label: 'Branches', segment: 'branches' },
  { label: 'Integrations', segment: 'integrations' },
  { label: 'Security', segment: 'security' },
  { label: 'Audit Logs', segment: 'audit-logs' },
] as const;

type OrganizationView =
  | 'overview'
  | 'features'
  | 'configuration'
  | 'users'
  | 'roles'
  | 'branches'
  | 'integrations'
  | 'security'
  | 'audit-logs';

function OrganizationOverview({
  organization,
  features,
  settings,
}: {
  organization: PlatformOrganizationSummary;
  features: readonly PlatformFeatureFlag[];
  settings?: GroupedSettingsContent;
}) {
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(18rem,0.8fr)]">
      <Card className="rounded-xl border-border/80 bg-white p-5 shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Organization Identity</h2>
          {organization.logoUrl ? (
            <TenantLogoAvatar
              logoUrl={organization.logoUrl}
              name={organization.name}
              size="lg"
              tone="light"
            />
          ) : null}
        </div>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Organization Name</dt>
            <dd className="mt-1 text-sm font-medium">{organization.name}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Tenant Scope (sanghBranch)</dt>
            <dd className="mt-1 text-sm font-medium">
              {organization.sanghBranch ? (
                organization.sanghBranch
              ) : (
                <span className="text-amber-700">Unassigned — edit organization to link tenant</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">PAN Number</dt>
            <dd className="mt-1 text-sm font-medium">{organization.panNumber || '—'}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Registration No.</dt>
            <dd className="mt-1 text-sm font-medium">{organization.registrationNumber || '—'}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Contact Person</dt>
            <dd className="mt-1 text-sm font-medium">{organization.contactPerson || '—'}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Email</dt>
            <dd className="mt-1 text-sm font-medium">{organization.email || '—'}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Phone / Hotline</dt>
            <dd className="mt-1 text-sm font-medium">
              {[organization.phoneNumber, organization.hotlineNumber].filter(Boolean).join(' · ') || '—'}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Address</dt>
            <dd className="mt-1 text-sm font-medium">{organization.address || '—'}</dd>
          </div>
        </dl>
      </Card>

      <Card className="rounded-xl border-border/80 bg-white p-5 shadow-none">
        <h2 className="text-sm font-semibold">Live Tenant Footprint</h2>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-[10px] text-muted-foreground">Branches</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {organization.activeBranchCount}/{organization.branchCount}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-[10px] text-muted-foreground">Users</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {organization.activeUserCount}/{organization.userCount}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-[10px] text-muted-foreground">RBAC Policies</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{organization.rolePolicies.length}</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-[10px] text-muted-foreground">Active Modules</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{organization.enabledFeatureCount}</p>
          </div>
        </div>
      </Card>

      <Card className="rounded-xl border-border/80 bg-white p-5 shadow-none xl:col-span-2">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Enabled Module Entitlements</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Live modules synced from SettingResource</p>
          </div>
          <Link href="/platform/feature-management" className="text-xs font-medium text-[#EA5A29] hover:text-[#CE4522]">
            Manage features
          </Link>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {features.map((feature) => (
            <span
              key={feature.id}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs',
                feature.enabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-border bg-slate-50 text-muted-foreground',
              )}
            >
              <CheckCircle2 className={cn('h-3.5 w-3.5', feature.enabled ? 'text-emerald-600' : 'text-slate-300')} aria-hidden="true" />
              {feature.label}
            </span>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EA5A29]/25 bg-[#FFF6F0]/60 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#111215]">Lodbod Online Payment Fee Heads</span>
            <Badge
              variant={settings?.lodbodIntegration.restrictFeeHeads ? 'default' : 'outline'}
              size="sm"
              className={settings?.lodbodIntegration.restrictFeeHeads ? 'bg-[#EA5A29] text-white' : 'bg-white'}
            >
              {settings?.lodbodIntegration.restrictFeeHeads
                ? `Restricted · ${settings.lodbodIntegration.allowedFeeHeadIds.length} selected`
                : 'All active fee heads'}
            </Badge>
          </div>
          <Link
            href={`/platform/organizations/${encodeURIComponent(organization.id)}/integrations`}
            className="font-medium text-[#EA5A29] hover:text-[#CE4522]"
          >
            Configure fee heads →
          </Link>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-slate-50/70 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#111215]">Billing Receipt Template</span>
            <Badge variant="outline" size="sm" className="bg-white">
              {settings?.receiptTemplate.layout ?? 'classic_standard'}
            </Badge>
          </div>
          <Link
            href={`/platform/organizations/${encodeURIComponent(organization.id)}/configuration`}
            className="font-medium text-[#EA5A29] hover:text-[#CE4522]"
          >
            Configure receipt template →
          </Link>
        </div>
      </Card>
    </div>
  );
}

function OrganizationBranchesSection({ organization }: { organization: PlatformOrganizationSummary }) {
  return (
    <Card className="overflow-hidden rounded-xl border-border/80 bg-white shadow-none">
      <div className="flex items-center justify-between border-b border-border p-4">
        <div className="flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
          <h2 className="text-sm font-semibold">Assigned Branches ({organization.branches.length})</h2>
        </div>
        <Button asChild size="xs" variant="outline">
          <Link href="/dashboard/branches">Open Branch Management</Link>
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">Branch</th>
              <th className="px-3 py-2.5 font-medium">Code</th>
              <th className="px-3 py-2.5 font-medium">Contact Person</th>
              <th className="px-3 py-2.5 font-medium">Phone</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {organization.branches.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  No branches assigned to this organization yet.
                </td>
              </tr>
            ) : (
              organization.branches.map((branch) => (
                <tr key={branch.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5">
                    <p className="font-medium">{branch.name}</p>
                    <p className="text-[10px] text-muted-foreground">{branch.address || '—'}</p>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">{branch.code || '—'}</td>
                  <td className="px-3 py-2.5">{branch.contactPerson || '—'}</td>
                  <td className="px-3 py-2.5">{branch.phone || '—'}</td>
                  <td className="px-3 py-2.5">
                    <Badge variant={branch.status === 'ACTIVE' ? 'default' : 'outline'} size="sm">
                      {branch.status}
                    </Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function OrganizationUsersSection({ organization }: { organization: PlatformOrganizationSummary }) {
  return (
    <Card className="overflow-hidden rounded-xl border-border/80 bg-white shadow-none">
      <div className="flex items-center justify-between border-b border-border p-4">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
          <h2 className="text-sm font-semibold">Tenant Users ({organization.users.length})</h2>
        </div>
        <Button asChild size="xs" variant="outline">
          <Link href="/dashboard/users">Manage Users</Link>
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">User</th>
              <th className="px-3 py-2.5 font-medium">Email</th>
              <th className="px-3 py-2.5 font-medium">Role</th>
              <th className="px-3 py-2.5 font-medium">Branch</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {organization.users.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  No users assigned to this organization&apos;s branches.
                </td>
              </tr>
            ) : (
              organization.users.map((user) => (
                <tr key={user.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-medium">{user.name || '—'}</td>
                  <td className="px-3 py-2.5 text-muted-foreground">{user.email}</td>
                  <td className="px-3 py-2.5">
                    <Badge variant="outline" size="sm">{user.role}</Badge>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">{user.branchName || user.branchId || 'Global'}</td>
                  <td className="px-3 py-2.5">{user.status ?? 'Active'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function OrganizationConfigSection({ settings }: { settings?: GroupedSettingsContent }) {
  return (
    <Card className="rounded-xl border-border/80 bg-white p-5 shadow-none">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Tenant Configuration Summary</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Resolved from SettingResource grouped document</p>
        </div>
        <Button asChild size="xs" variant="outline">
          <Link href="/dashboard/settings">Open Full Settings</Link>
        </Button>
      </div>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">TQMS Sangh Branch</dt>
          <dd className="mt-1 text-sm font-medium">{settings?.SanghBranch || 'Not scoped'}</dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Sangh Code</dt>
          <dd className="mt-1 font-mono text-sm font-medium">{settings?.sanghCode || 'Not configured'}</dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">VAT Configuration</dt>
          <dd className="mt-1 text-sm font-medium">
            {settings?.vat.enabled ? `Enabled (${settings.vat.rate}%)` : 'Disabled'}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Receipt Cancel Window</dt>
          <dd className="mt-1 text-sm font-medium">
            {settings?.receiptCancelWindow.enabled ? `${settings.receiptCancelWindow.hours} hours` : 'Unrestricted'}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Fiscal Year Selector</dt>
          <dd className="mt-1 text-sm font-medium">
            -{settings?.fiscalYear.selector.yearsBack ?? 4} / +{settings?.fiscalYear.selector.yearsForward ?? 1} years
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">SMS Provider</dt>
          <dd className="mt-1 text-sm font-medium">
            {settings?.smsSettings.enabled ? `${settings.smsSettings.provider.toUpperCase()} (Active)` : 'Disabled'}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Displaced Tagging</dt>
          <dd className="mt-1 text-sm font-medium">
            {settings?.displacedTagging.enabled ? 'Enabled' : 'Disabled'}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">General Billing</dt>
          <dd className="mt-1 text-sm font-medium">
            {settings?.generalBilling?.enabled ? 'Enabled' : 'Disabled'}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Lodbod API Fee Heads</dt>
          <dd className="mt-1 text-sm font-medium">
            {settings?.lodbodIntegration.restrictFeeHeads
              ? `Restricted (${settings.lodbodIntegration.allowedFeeHeadIds.length} selected)`
              : 'All active fee heads'}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

function OrganizationSecuritySection({
  organization,
  settings,
}: {
  organization: PlatformOrganizationSummary;
  settings?: GroupedSettingsContent;
}) {
  return (
    <Card className="rounded-xl border-border/80 bg-white p-5 shadow-none">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          <h2 className="text-sm font-semibold">Security & RBAC Posture</h2>
        </div>
        <Button asChild size="xs" variant="outline">
          <Link href="/platform/roles">Manage RBAC Policies</Link>
        </Button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-border/70 p-3">
          <p className="text-[11px] text-muted-foreground">Matched Role Policies</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{organization.rolePolicies.length}</p>
        </div>
        <div className="rounded-lg border border-border/70 p-3">
          <p className="text-[11px] text-muted-foreground">Audit-Required Rules</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {organization.rolePolicies.reduce((sum, policy) => sum + policy.requireAudit.length, 0)}
          </p>
        </div>
        <div className="rounded-lg border border-border/70 p-3">
          <p className="text-[11px] text-muted-foreground">Cancel Time Guard</p>
          <p className="mt-1 text-xl font-semibold">
            {settings?.receiptCancelWindow.enabled ? `${settings.receiptCancelWindow.hours}h` : 'Off'}
          </p>
        </div>
      </div>
      {organization.rolePolicies.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {organization.rolePolicies.map((policy) => (
            <Badge key={policy.id || `${policy.tenantId}:${policy.role}`} variant="outline" className="text-xs">
              {policy.role} · {policy.status}
            </Badge>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

export function OrganizationWorkspace({ view }: { view: OrganizationView }) {
  const params = useParams<{ organizationId: string }>();
  const organizationId = decodeURIComponent(params.organizationId ?? '');
  const { setActiveOrganization } = useOrganization();
  const { toast } = useToast();
  const {
    organizations,
    features,
    groupedSettings,
    isLoading,
    isRefreshing,
    isSavingOrganization,
    reloadAll,
    updateOrganization,
  } = usePlatformOverview();
  const [isEditing, setIsEditing] = useState(false);

  const organization = organizations.find((item) => item.id === organizationId);
  const organizationBranch = organization
    ? (
      normalizeScopedSanghBranch(organization.sanghBranch)
      || normalizeScopedSanghBranch(groupedSettings?.settings.SanghBranch)
      || normalizeScopedSanghBranch(organization.branches.find((b) => b.status === 'ACTIVE')?.name)
      || normalizeScopedSanghBranch(organization.branches[0]?.name)
      || undefined
    )
    : undefined;

  const organizationSettingsQuery = useGroupedSettingsQuery(undefined, {
    sanghBranch: organizationBranch,
    enabled: Boolean(organizationBranch),
    requireFullDocument: true,
  });

  const effectiveSettings = organizationBranch ? organizationSettingsQuery.data?.settings : groupedSettings?.settings;
  const effectiveFeatures = useMemo(
    () => (organizationBranch ? derivePlatformFeatures(effectiveSettings) : features),
    [effectiveSettings, features, organizationBranch],
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl bg-white" />
        <div className="h-64 animate-pulse rounded-xl bg-white" />
      </div>
    );
  }

  if (!organization) {
    return (
      <Card className="rounded-xl border-dashed border-border bg-white p-8 text-center shadow-none">
        <Building2 className="mx-auto h-8 w-8 text-muted-foreground/60" aria-hidden="true" />
        <h1 className="mt-3 text-base font-semibold">Organization not found</h1>
        <p className="mt-1 text-xs text-muted-foreground">
          No BillingEntityResource record matched ID &ldquo;{organizationId}&rdquo;.
        </p>
        <Button asChild size="sm" variant="outline" className="mt-4">
          <Link href="/platform/organizations">Back to Organizations</Link>
        </Button>
      </Card>
    );
  }

  const handleApplyContext = () => {
    setActiveOrganization(organization.id, {
      organizationId: organization.id,
      nameNepali: organization.name,
      logoUrl: organization.logoUrl ? resolvePublicFileUrl(organization.logoUrl) : undefined,
      officeAddress: organization.address || undefined,
      panNumber: organization.panNumber || undefined,
      registrationNumber: organization.registrationNumber || undefined,
      contactEmail: organization.email || undefined,
      contactPhone: organization.phoneNumber || organization.hotlineNumber || undefined,
      website: organization.website || undefined,
    });
    toast({
      title: 'Organization context switched',
      description: `${organization.name} is now active for document branding.`,
    });
  };

  const handleSaveEdit = async (fields: BillingEntityFields) => {
    await updateOrganization(organization.id, fields);
    toast({
      title: 'Organization updated',
      description: `${fields.entity} changes saved.`,
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <Link
          href="/platform/organizations"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Organizations
        </Link>
        <div className="mt-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-3">
            <TenantLogoAvatar
              logoUrl={organization.logoUrl}
              name={organization.name}
              size="md"
              tone="light"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-semibold">{organization.name}</h1>
                <Badge variant={organization.status === 'ACTIVE' ? 'default' : 'outline'} size="sm">
                  {organization.status}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {organization.identifier} · {organization.address || 'Address not set'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                void reloadAll();
                if (organizationBranch) {
                  void organizationSettingsQuery.refetch();
                }
              }}
              disabled={isRefreshing || organizationSettingsQuery.isFetching}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', (isRefreshing || organizationSettingsQuery.isFetching) && 'animate-spin')} aria-hidden="true" />
              Refresh
            </Button>
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={handleApplyContext}>
              Use Active Context
            </Button>
            <Button type="button" size="sm" className="gap-1.5" onClick={() => setIsEditing(true)}>
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Organization
            </Button>
          </div>
        </div>
      </div>

      <nav aria-label="Organization administration" className="overflow-x-auto border-b border-border">
        <div className="flex min-w-max gap-1">
          {organizationSections.map((section) => {
            const href = `/platform/organizations/${encodeURIComponent(organization.id)}${section.segment ? `/${section.segment}` : ''}`;
            const active = view === (section.segment || 'overview');
            return (
              <Link
                key={section.label}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'border-b-2 border-transparent px-3 py-2 text-xs text-muted-foreground hover:text-foreground',
                  active && 'border-[#EA5A29] font-medium text-[#EA5A29]',
                )}
              >
                {section.label}
              </Link>
            );
          })}
        </div>
      </nav>

      {isEditing ? (
        <OrganizationFormPanel
          key={`edit:${organization.id}`}
          initialValues={organization.rawEntity}
          mode="edit"
          isSaving={isSavingOrganization}
          sanghBranch={organizationBranch}
          onSubmit={handleSaveEdit}
          onSaved={() => setIsEditing(false)}
          onCancel={() => setIsEditing(false)}
        />
      ) : (
        <>
          {view === 'overview' ? (
            <OrganizationOverview
              organization={organization}
              features={effectiveFeatures}
              settings={effectiveSettings}
            />
          ) : null}
          {view === 'features' ? (
            <PlatformFeatureManagement
              compact
              sanghBranch={organizationBranch}
              organizationName={organization.name}
            />
          ) : null}
          {view === 'configuration' ? (
            <div className="space-y-4">
              <OrganizationConfigSection settings={effectiveSettings} />
              <TenantSanghCodeControl
                sanghBranch={organizationBranch}
                organizationName={organization.name}
              />
              <ReceiptTemplateControl
                organizationName={organization.name}
                officeAddress={organization.address}
                email={organization.email}
                logoUrl={organization.logoUrl}
                panNumber={organization.panNumber}
                registrationNumber={organization.registrationNumber}
                sanghBranch={organizationBranch}
              />
            </div>
          ) : null}
          {view === 'users' ? <OrganizationUsersSection organization={organization} /> : null}
          {view === 'roles' ? <PermissionManagementConsole /> : null}
          {view === 'branches' ? <OrganizationBranchesSection organization={organization} /> : null}
          {view === 'integrations' ? (
            <div className="space-y-4">
              <Card className="rounded-xl border-border/80 bg-white p-5 shadow-none">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Link2 className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
                    <h2 className="text-sm font-semibold">Tenant Integrations</h2>
                  </div>
                  <Button asChild size="xs" variant="outline">
                    <Link href="/platform/integrations">Open Integrations Console</Link>
                  </Button>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-[11px] text-muted-foreground">TQMS Sangh Branch</p>
                    <p className="mt-1 text-sm font-medium">{effectiveSettings?.SanghBranch || 'All branches'}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-[11px] text-muted-foreground">SMS Notification Gateway</p>
                    <p className="mt-1 text-sm font-medium">
                      {effectiveSettings?.smsSettings.enabled
                        ? `${effectiveSettings.smsSettings.provider.toUpperCase()} · Active`
                        : 'Disabled'}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-[11px] text-muted-foreground">Lodbod API Fee Heads</p>
                    <p className="mt-1 text-sm font-medium">
                      {effectiveSettings?.lodbodIntegration.restrictFeeHeads
                        ? `Restricted (${effectiveSettings.lodbodIntegration.allowedFeeHeadIds.length} selected)`
                        : 'All active fee heads'}
                    </p>
                  </div>
                </div>
              </Card>

              <LodbodFeeHeadsControl
                organizationName={organization.name}
                sanghBranch={organizationBranch}
              />
            </div>
          ) : null}
          {view === 'security' ? (
            <OrganizationSecuritySection organization={organization} settings={effectiveSettings} />
          ) : null}
          {view === 'audit-logs' ? <AuditLogsConsole branch={organizationBranch} /> : null}
        </>
      )}
    </div>
  );
}
