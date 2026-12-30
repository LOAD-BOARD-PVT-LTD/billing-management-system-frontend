'use client';

import { useMemo, useState } from 'react';
import { AlertCircle, Building2, Plus, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { organizationConfig } from '@/constants/organization';
import { useAuth } from '@/contexts/auth-context';
import { useOrganization } from '@/contexts/organization-context';
import { useVatSettings } from '@/features/settings/hooks/useVatSettings';
import { Role } from '@/types/auth';
import {
  BillingEntitiesTable,
  DEFAULT_TENANT_FALLBACK_ENTITY_ID,
  isBillingEntityVatApplied,
} from './BillingEntitiesTable';
import { BillingEntityDialog } from './BillingEntityDialog';
import { useBillingEntities } from '../hooks/useBillingEntities';
import type { BillingEntityFields, BillingEntityRecord, BillingEntityStatus } from '../types/billing-entity.types';

export function BillingEntitiesPage() {
  const { user, hasRole } = useAuth();
  const { organization } = useOrganization();
  const isSuperAdmin = hasRole(Role.SuperAdmin) || user?.role?.trim().toLowerCase() === 'superadmin';
  const { records, isLoading, isFetching, isSaving, error, create, update, reload } = useBillingEntities();
  const vatSettings = useVatSettings();
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<BillingEntityRecord | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const { toast } = useToast();
  const isRefreshing = isManualRefreshing || isFetching;

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsManualRefreshing(true);
    try {
      const [result] = await Promise.all([reload(), vatSettings.reload()]);
      if (result.error) {
        toast({
          title: 'Refresh failed',
          description: result.error instanceof Error ? result.error.message : 'Could not refresh billing entities.',
          variant: 'destructive',
        });
      } else {
        toast({ title: 'Billing entities refreshed' });
      }
    } catch (refreshError) {
      toast({
        title: 'Refresh failed',
        description: refreshError instanceof Error ? refreshError.message : 'Could not refresh billing entities.',
        variant: 'destructive',
      });
    } finally {
      setIsManualRefreshing(false);
    }
  };

  const displayRecords = useMemo(() => {
    const hasDefaultRecord = records.some((record) => record.isDefault);
    const combined = hasDefaultRecord
      ? records
      : [
          {
            id: DEFAULT_TENANT_FALLBACK_ENTITY_ID,
            entity: (
              organization.nameNepali.trim()
              && organization.nameNepali.trim() !== 'सदस्यता शुल्क व्यवस्थापन प्रणाली'
            )
              ? organization.nameNepali.trim()
              : organizationConfig.nameNepali,
            registrationNumber: organization.registrationNumber?.trim() || '—',
            panNumber: organization.panNumber?.trim() || '—',
            contactPerson: '',
            email: organization.contactEmail?.trim() || '',
            phoneNumber: organization.contactPhone?.trim() || '',
            hotlineNumber: '',
            website: organization.website?.trim() || '',
            ...(organization.logoUrl ? { logoUrl: organization.logoUrl } : {}),
            address: organization.officeAddress?.trim() || '—',
            status: 'ACTIVE' as const,
            isDefault: true,
          },
          ...records,
        ];
    return [...combined].sort((left, right) => {
      if (left.isDefault === right.isDefault) return 0;
      return left.isDefault ? -1 : 1;
    });
  }, [organization, records]);

  const filteredRecords = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return displayRecords;
    return displayRecords.filter((record) => [
      record.entity,
      record.registrationNumber,
      record.panNumber,
      record.contactPerson,
      record.email,
      record.phoneNumber,
      record.address,
      isBillingEntityVatApplied(record.id, vatSettings.settings) ? 'vat लागू' : 'non-vat vat लागू छैन',
    ].join(' ').toLowerCase().includes(query));
  }, [displayRecords, search, vatSettings.settings]);

  const openCreateDialog = () => {
    setEditingRecord(null);
    setDialogOpen(true);
  };

  const openEditDialog = (record: BillingEntityRecord) => {
    if (record.id === DEFAULT_TENANT_FALLBACK_ENTITY_ID || (record.isDefault && !isSuperAdmin)) return;
    setEditingRecord(record);
    setDialogOpen(true);
  };

  const handleSubmit = async (fields: BillingEntityFields) => {
    const savedFields = {
      ...fields,
      isDefault: isSuperAdmin && fields.status === 'ACTIVE' && fields.isDefault,
    };

    try {
      if (editingRecord) {
        await update(editingRecord.id, savedFields);
      } else {
        await create(savedFields);
      }

      if (savedFields.isDefault) {
        for (const record of records) {
          if (record.isDefault && record.id !== editingRecord?.id) {
            await update(record.id, { ...record, isDefault: false });
          }
        }
      }
    } catch (saveError) {
      await reload();
      throw saveError;
    }

    toast({
      title: editingRecord ? 'Billing entity updated' : 'Billing entity created',
      description: `${fields.entity} was saved successfully.`,
    });
    setDialogOpen(false);
    setEditingRecord(null);
  };

  const handleStatusChange = async (record: BillingEntityRecord, status: BillingEntityStatus) => {
    if (
      record.status === status
      || record.id === DEFAULT_TENANT_FALLBACK_ENTITY_ID
      || (record.isDefault && !isSuperAdmin)
    ) return;

    try {
      await update(record.id, {
        entity: record.entity,
        registrationNumber: record.registrationNumber,
        panNumber: record.panNumber,
        contactPerson: record.contactPerson,
        email: record.email,
        phoneNumber: record.phoneNumber,
        hotlineNumber: record.hotlineNumber,
        website: record.website,
        logoUrl: record.logoUrl,
        address: record.address,
        status,
        isDefault: status === 'ACTIVE' && record.isDefault,
      });
      toast({
        title: 'Billing entity status updated',
        description: `${record.entity} is now ${status === 'ACTIVE' ? 'active' : 'inactive'}.`,
      });
    } catch (statusError) {
      toast({
        title: 'Could not update billing entity status',
        description: statusError instanceof Error ? statusError.message : 'Please try again.',
        variant: 'destructive',
      });
    }
  };

  return (
    <section className="space-y-5 pb-8">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">Billing Entities</h1>
            <p className="text-sm text-muted-foreground">Manage billing organization details and status.</p>
          </div>
        </div>
        <Button onClick={openCreateDialog} className="gap-2" leftIcon={<Plus className="h-4 w-4" />}>
          Add billing entity
        </Button>
      </div>

      <Card className="rounded-2xl border border-border/80 bg-card p-4 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full md:max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search billing entities"
              className="pl-9"
            />
          </div>
          <Button type="button" variant="outline" className="gap-2" onClick={() => void handleRefresh()} disabled={isRefreshing}>
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </Button>
        </div>

        {error && (
          <div role="alert" className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="mt-4">
          {isLoading ? (
            <div className="flex min-h-[220px] items-center justify-center text-sm text-muted-foreground">
              Loading billing entities...
            </div>
          ) : filteredRecords.length ? (
            <BillingEntitiesTable
              rows={filteredRecords}
              vatSettings={vatSettings.settings}
              canManagePrimaryEntity={isSuperAdmin}
              onEdit={openEditDialog}
              onStatusChange={(record, status) => void handleStatusChange(record, status)}
              isSaving={isSaving}
            />
          ) : (
            <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-4 text-center">
              <Building2 className="mb-3 h-11 w-11 text-muted-foreground/60" />
              <h2 className="text-lg font-semibold text-foreground">No billing entities found</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {search ? 'Try a different search, or create a billing entity.' : 'Create a billing entity to get started.'}
              </p>
              {!search && (
                <Button onClick={openCreateDialog} className="mt-4 gap-2" leftIcon={<Plus className="h-4 w-4" />}>
                  Add billing entity
                </Button>
              )}
            </div>
          )}
        </div>
      </Card>

      <BillingEntityDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        record={editingRecord}
        existingEntities={records}
        allowDefaultToggle={isSuperAdmin}
        isSaving={isSaving}
        onSubmit={handleSubmit}
      />
    </section>
  );
}
