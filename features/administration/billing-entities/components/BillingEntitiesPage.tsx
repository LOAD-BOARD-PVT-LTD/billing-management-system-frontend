'use client';

import { useMemo, useState } from 'react';
import { AlertCircle, Building2, Plus, RefreshCw, Search } from 'lucide-react';
import { LoadingSpinner } from '@/components/common/LoadingSpinner';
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
          title: 'पुनः लोड गर्न सकिएन',
          description: result.error instanceof Error ? result.error.message : 'बिलिङ इकाइहरू पुनः लोड गर्न सकिएन।',
          variant: 'destructive',
        });
      } else {
        toast({ title: 'बिलिङ इकाइ सूची अद्यावधिक भयो' });
      }
    } catch (refreshError) {
      toast({
        title: 'पुनः लोड गर्न सकिएन',
        description: refreshError instanceof Error ? refreshError.message : 'बिलिङ इकाइहरू पुनः लोड गर्न सकिएन।',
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
      isBillingEntityVatApplied(record.id, vatSettings.settings) ? 'vat लागू भ्याट लागू' : 'non-vat vat लागू छैन गैर-भ्याट',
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
      title: editingRecord ? 'बिलिङ इकाइ अद्यावधिक भयो' : 'बिलिङ इकाइ सिर्जना भयो',
      description: `${fields.entity} सफलतापूर्वक सुरक्षित भयो।`,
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
        title: 'बिलिङ इकाइको अवस्था अद्यावधिक भयो',
        description: `${record.entity} अब ${status === 'ACTIVE' ? 'सक्रिय' : 'निष्क्रिय'} भएको छ।`,
      });
    } catch (statusError) {
      toast({
        title: 'बिलिङ इकाइको अवस्था परिवर्तन गर्न सकिएन',
        description: statusError instanceof Error ? statusError.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  return (
    <section className="space-y-5 pb-8">
      <div className="animate-dash-enter flex flex-col gap-3 rounded-2xl border border-border/80 bg-gradient-to-r from-card via-card to-primary/[0.03] p-4 shadow-sm sm:p-5 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">बिलिङ इकाइहरू</h1>
            <p className="text-sm text-muted-foreground">बिलिङ संस्थाको विवरण र सञ्चालन अवस्था व्यवस्थापन गर्नुहोस्।</p>
          </div>
        </div>
        <Button onClick={openCreateDialog} className="gap-2" leftIcon={<Plus className="h-4 w-4" />}>
          बिलिङ इकाइ थप्नुहोस्
        </Button>
      </div>

      <Card className="rounded-2xl border border-border/80 bg-card p-4 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full md:max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="बिलिङ इकाइ खोज्नुहोस्"
              className="pl-9"
            />
          </div>
          <Button type="button" variant="outline" className="gap-2" onClick={() => void handleRefresh()} disabled={isRefreshing}>
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            पुनः लोड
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
            <LoadingSpinner
              size="md"
              label="बिलिङ इकाइहरू लोड हुँदैछन्..."
              className="min-h-[220px] justify-center"
            />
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
              <h2 className="text-lg font-semibold text-foreground">कुनै बिलिङ इकाइ भेटिएन</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {search ? 'खोजी परिवर्तन गरेर पुनः प्रयास गर्नुहोस् वा नयाँ बिलिङ इकाइ थप्नुहोस्।' : 'सुरु गर्न नयाँ बिलिङ इकाइ थप्नुहोस्।'}
              </p>
              {!search && (
                <Button onClick={openCreateDialog} className="mt-4 gap-2" leftIcon={<Plus className="h-4 w-4" />}>
                  बिलिङ इकाइ थप्नुहोस्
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
