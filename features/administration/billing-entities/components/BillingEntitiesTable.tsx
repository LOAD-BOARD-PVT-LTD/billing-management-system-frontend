'use client';

import { PencilLine } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';
import type { VatSettings } from '@/features/settings/api/vat-settings.api';
import { resolveVatRatePct } from '@/lib/receipts/vat-apply-rule';
import { toNepaliDigits } from '@/utils/numbers';
import type { BillingEntityRecord, BillingEntityStatus } from '../types/billing-entity.types';

export const DEFAULT_TENANT_FALLBACK_ENTITY_ID = '__organization_default_entity__';

export function isBillingEntityVatApplied(
  entityId: string,
  vatSettings?: VatSettings,
): boolean {
  if (!vatSettings?.enabled) return false;
  const vatRate = resolveVatRatePct({ rate: vatSettings.rate });
  if (vatRate <= 0) return false;
  const targetId = entityId.trim();
  if (!targetId) return false;
  return vatSettings.billingEntityIds.some((id) => id.trim() === targetId);
}

export function BillingEntitiesTable({
  rows,
  vatSettings,
  canManageEntities = true,
  canManagePrimaryEntity = true,
  onEdit,
  onStatusChange,
  isSaving,
}: {
  rows: BillingEntityRecord[];
  vatSettings?: VatSettings;
  canManageEntities?: boolean;
  canManagePrimaryEntity?: boolean;
  onEdit: (record: BillingEntityRecord) => void;
  onStatusChange: (record: BillingEntityRecord, status: BillingEntityStatus) => void;
  isSaving: boolean;
}) {
  const vatRate = resolveVatRatePct({ rate: vatSettings?.rate });
  return (
    <Table>
        <TableHeader>
          <TableRow>
            <TableHead>बिलिङ इकाइ</TableHead>
            <TableHead>दर्ता नं. / प्यान नं.</TableHead>
            <TableHead>सम्पर्क</TableHead>
            <TableHead>ठेगाना</TableHead>
            <TableHead>मुख्य</TableHead>
            <TableHead className="whitespace-nowrap">भ्याट / गैर-भ्याट</TableHead>
            <TableHead>अवस्था</TableHead>
            <TableHead className="w-16 text-right">कार्य</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((record) => {
            const isVatApplied = isBillingEntityVatApplied(record.id, vatSettings);
            const isConfigFallbackPrimary = record.id === DEFAULT_TENANT_FALLBACK_ENTITY_ID;
            const isPrimaryLocked = isConfigFallbackPrimary || (record.isDefault && (!canManageEntities || !canManagePrimaryEntity));
            const isRowLocked = !canManageEntities || isPrimaryLocked;
            const editLockedTitle = isPrimaryLocked
              ? 'मुख्य इकाइ SuperAdmin प्लेटफर्मबाट मात्र सम्पादन गर्न मिल्छ।'
              : isRowLocked
                ? 'बिलिङ इकाइ SuperAdmin प्लेटफर्मबाट मात्र सम्पादन गर्न मिल्छ।'
                : undefined;
            return (
            <TableRow
              key={record.id}
              zebra
              className={isRowLocked ? 'bg-muted/35 opacity-75' : undefined}
            >
              <TableCell>
                <div className="flex items-center gap-2.5">
                  {record.logoUrl ? (
                    <TenantLogoAvatar
                      logoUrl={record.logoUrl}
                      name={record.entity}
                      size="sm"
                      tone="light"
                    />
                  ) : null}
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">{record.entity}</div>
                    <div className="text-xs text-muted-foreground">
                      {isPrimaryLocked
                        ? 'मुख्य इकाइ SuperAdmin / संस्था सेटिङ्सबाट व्यवस्थापन हुन्छ।'
                        : record.email}
                    </div>
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <div>{record.registrationNumber}</div>
                <div className="text-xs text-muted-foreground">प्यान नं.: {record.panNumber}</div>
              </TableCell>
              <TableCell>
                <div>{record.contactPerson}</div>
                <div className="text-xs text-muted-foreground">{record.phoneNumber}</div>
              </TableCell>
              <TableCell className="max-w-52 whitespace-normal">{record.address}</TableCell>
              <TableCell>{record.isDefault ? <Badge variant="default">मुख्य</Badge> : '—'}</TableCell>
              <TableCell className="whitespace-nowrap">
                {isVatApplied ? (
                  <Badge
                    variant="outline"
                    className="whitespace-nowrap border-emerald-200 bg-emerald-50 font-medium text-emerald-700"
                    title={`VAT दर: ${toNepaliDigits(vatRate)}%`}
                  >
                    VAT लागू
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="whitespace-nowrap border-border bg-muted/40 font-normal text-muted-foreground"
                  >
                    VAT लागू छैन
                  </Badge>
                )}
              </TableCell>
              <TableCell>
                <Select
                  value={record.status}
                  disabled={isSaving || isRowLocked}
                  onValueChange={(value) => onStatusChange(
                    record,
                    value === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
                  )}
                >
                  <SelectTrigger
                    aria-label={`${record.entity} को अवस्था परिवर्तन गर्नुहोस्`}
                    className="h-8 w-32 border-0 p-0 shadow-none focus:ring-0"
                  >
                    <Badge variant={record.status === 'ACTIVE' ? 'success' : 'secondary'}>
                      <SelectValue />
                    </Badge>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ACTIVE">सक्रिय</SelectItem>
                    <SelectItem value="INACTIVE">निष्क्रिय</SelectItem>
                  </SelectContent>
                </Select>
              </TableCell>
              <TableCell>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={isRowLocked}
                    title={editLockedTitle}
                    aria-label={`${record.entity} सम्पादन गर्नुहोस्`}
                    onClick={() => onEdit(record)}
                  >
                    <PencilLine className="h-4 w-4" />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
            );
          })}
        </TableBody>
      </Table>
  );
}
