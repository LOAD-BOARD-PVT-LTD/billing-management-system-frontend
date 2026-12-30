'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowRightLeft } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TqmsVehicleTypeSelector } from '@/features/vehicle/mappings/tqms-vehicle-type/components/TqmsVehicleTypeSelector';
import type {
  VehicleTypeDraft,
  VehicleTypeFormSubmission,
  VehicleTypeRecord,
} from '@/features/vehicle/type/types/vehicle-type.types';
import {
  findExactVehicleCategoryByName,
  normalizeVehicleCategoryName,
  validateVehicleTypeForm,
} from '@/features/vehicle/type/schemas/vehicle-type.schema';

const EMPTY_CATEGORIES: VehicleTypeRecord[] = [];

export function VehicleTypeForm({
  mode,
  initialValue,
  existingCategories = EMPTY_CATEGORIES,
  editingCategoryId = null,
  assignedTypeCategories,
  enabled,
  isSubmitting,
  onDirtyChange,
  onSubmit,
  onCancel,
}: {
  mode: 'create' | 'edit';
  initialValue: VehicleTypeDraft;
  existingCategories?: VehicleTypeRecord[];
  editingCategoryId?: string | null;
  assignedTypeCategories: Record<string, string>;
  enabled: boolean;
  isSubmitting: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSubmit: (payload: VehicleTypeFormSubmission) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<VehicleTypeDraft>(() => initialValue);
  const [formError, setFormError] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  const matchedExistingCategory = useMemo(() => {
    if (mode === 'create') {
      return findExactVehicleCategoryByName(existingCategories, form.category);
    }

    const isRenaming =
      normalizeVehicleCategoryName(form.category) !== normalizeVehicleCategoryName(initialValue.category);
    if (!isRenaming) {
      return null;
    }

    return findExactVehicleCategoryByName(existingCategories, form.category, editingCategoryId ?? undefined);
  }, [editingCategoryId, existingCategories, form.category, initialValue.category, mode]);

  useEffect(() => {
    const base = JSON.stringify(initialValue);
    const current = JSON.stringify(form);
    onDirtyChange(base !== current);
  }, [form, initialValue, onDirtyChange]);

  const handleSubmit = async () => {
    if (isSubmittingRef.current || isSubmitting) return;

    const validation = validateVehicleTypeForm(form);
    if (!validation.isValid) {
      setFormError(
        validation.errors.category ?? validation.errors.selectedTypeIds ?? 'कृपया सबै आवश्यक जानकारी भर्नुहोस्।',
      );
      return;
    }

    if (mode === 'edit' && matchedExistingCategory) {
      setFormError(
        `"${matchedExistingCategory.category}" सवारी श्रेणी पहिले नै अवस्थित छ। डुप्लिकेट श्रेणी नाम प्रयोग गर्न मिल्दैन।`,
      );
      return;
    }

    isSubmittingRef.current = true;
    try {
      setFormError(null);
      await onSubmit({
        category: form.category.trim(),
        selectedTypeIds: form.selectedTypeIds,
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'सवारी श्रेणी सुरक्षित गर्न सकिएन।');
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5">
          <label htmlFor="vehicle-category-name" className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-foreground">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">
              १
            </span>
            बिलिङ सवारी श्रेणीको नाम
          </label>
          <Input
            id="vehicle-category-name"
            value={form.category}
            onChange={(event) => {
              setForm((previous) => ({ ...previous, category: event.target.value }));
              setFormError(null);
            }}
            placeholder="उदाहरण: Heavy Truck, Mini Truck, Tipper"
            className="bg-card text-sm"
          />
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            यो नाम बिलिङ नियम र रिपोर्टमा सवारी वर्गको रूपमा देखिन्छ।
          </p>
          {mode === 'create' && matchedExistingCategory && (
            <div
              role="status"
              className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-300/80 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <ArrowRightLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                &ldquo;{matchedExistingCategory.category}&rdquo; श्रेणी पहिले नै अवस्थित छ। डुप्लिकेट श्रेणी बनाइने छैन—चयन गरिएका TQMS प्रकारहरू सिधै अवस्थित &ldquo;{matchedExistingCategory.category}&rdquo; श्रेणीमा सारिनेछन्।
              </span>
            </div>
          )}
          {mode === 'edit' && matchedExistingCategory && (
            <div
              role="alert"
              className="mt-2.5 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                &ldquo;{matchedExistingCategory.category}&rdquo; सवारी श्रेणी पहिले नै अवस्थित छ। डुप्लिकेट श्रेणी नाम प्रयोग गर्न मिल्दैन।
              </span>
            </div>
          )}
        </div>

        <TqmsVehicleTypeSelector
          enabled={enabled}
          selectedTypeIds={form.selectedTypeIds}
          assignedTypeCategories={assignedTypeCategories}
          selectionMode="multiple"
          onSelectionChange={(selectedTypeIds) => {
            setForm((previous) => ({ ...previous, selectedTypeIds }));
            setFormError(null);
          }}
        />

        {formError && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-border/80 bg-muted/20 px-5 py-3.5">
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
          रद्द गर्नुहोस्
        </Button>
        <Button
          type="button"
          onClick={() => void handleSubmit()}
          loading={isSubmitting}
          disabled={isSubmitting || (mode === 'edit' && Boolean(matchedExistingCategory))}
          className="min-w-[160px]"
        >
          {mode === 'create'
            ? matchedExistingCategory
              ? 'अवस्थित श्रेणीमा सार्नुहोस्'
              : 'श्रेणी सुरक्षित गर्नुहोस्'
            : 'परिवर्तन सुरक्षित गर्नुहोस्'}
        </Button>
      </div>
    </div>
  );
}
