'use client';

import { PencilLine } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { VatSettings } from '@/features/settings/api/vat-settings.api';
import { resolveVatRatePct } from '@/lib/receipts/vat-apply-rule';
import { toNepaliDigits } from '@/utils/numbers';
import type { BillingEntityRecord, BillingEntityStatus } from '../types/billing-entity.types';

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
  onEdit,
  onStatusChange,
  isSaving,
}: {
  rows: BillingEntityRecord[];
  vatSettings?: VatSettings;
  onEdit: (record: BillingEntityRecord) => void;
  onStatusChange: (record: BillingEntityRecord, status: BillingEntityStatus) => void;
  isSaving: boolean;
}) {
  const vatRate = resolveVatRatePct({ rate: vatSettings?.rate });
  return (
    <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Entity</TableHead>
            <TableHead>Registration / PAN</TableHead>
            <TableHead>Contact</TableHead>
            <TableHead>Address</TableHead>
            <TableHead>Default</TableHead>
            <TableHead className="whitespace-nowrap">VAT / Non-VAT</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-16 text-right">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((record) => {
            const isVatApplied = isBillingEntityVatApplied(record.id, vatSettings);
            return (
            <TableRow key={record.id} zebra>
              <TableCell>
                <div className="font-medium text-foreground">{record.entity}</div>
                <div className="text-xs text-muted-foreground">{record.email}</div>
              </TableCell>
              <TableCell>
                <div>{record.registrationNumber}</div>
                <div className="text-xs text-muted-foreground">PAN: {record.panNumber}</div>
              </TableCell>
              <TableCell>
                <div>{record.contactPerson}</div>
                <div className="text-xs text-muted-foreground">{record.phoneNumber}</div>
              </TableCell>
              <TableCell className="max-w-52 whitespace-normal">{record.address}</TableCell>
              <TableCell>{record.isDefault ? <Badge variant="default">Default</Badge> : '—'}</TableCell>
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
                  disabled={isSaving}
                  onValueChange={(value) => onStatusChange(
                    record,
                    value === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
                  )}
                >
                  <SelectTrigger
                    aria-label={`Change ${record.entity} status`}
                    className="h-8 w-32 border-0 p-0 shadow-none focus:ring-0"
                  >
                    <Badge variant={record.status === 'ACTIVE' ? 'success' : 'secondary'}>
                      <SelectValue />
                    </Badge>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ACTIVE">Active</SelectItem>
                    <SelectItem value="INACTIVE">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </TableCell>
              <TableCell>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Edit ${record.entity}`}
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
