'use client';

import { useState } from 'react';
import { FileText, Plus, Trash2 } from 'lucide-react';

import { SearchableCombobox } from '@/components/ui/SearchableCombobox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { useFiscalYearManagement } from '@/features/settings/hooks/useFiscalYearManagement';
import { useVatSettings } from '@/features/settings/hooks/useVatSettings';
import { useCreateBill } from '@/features/billing/hooks/useCreateBill';
import { filterBranchesByAssignedBranch, isBillingBranchAllowed } from '@/features/billing/utils/billing-branch-access';
import type { BillCustomer, BillDetails, SavedBill } from '@/features/billing/model/bill.types';
import { PrintableBillReceipt } from '@/features/receipts/components/PrintableBillReceipt';
import { useBillsList } from '@/features/receipts/hooks/use-bills-list';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';
import { calculateConfiguredVat } from '@/lib/receipts/vat-apply-rule';
import { BillingTotalsSummary } from '@/features/billing/components/create-bill/BillingTotalsSummary';
import { formatFiscalYearForDisplay } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { PHONE_NUMBER_MAX_LENGTH, sanitizePhoneNumberInput, validatePhoneNumber } from '@/lib/validation/phone';

type ChargeDraft = {
  id: string;
  description: string;
  amount: string;
  note: string;
};

function dateToIso(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function GeneralBillingWorkspace() {
  const { user: authUser } = useAuth();
  const { organization } = useOrganization();
  const { bootstrap, isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const rawBootstrapBranchId = bootstrap?.user?.branchId ?? bootstrap?.user?.branch_id;
  const bootstrapBranchId = typeof rawBootstrapBranchId === 'string' || typeof rawBootstrapBranchId === 'number'
    ? String(rawBootstrapBranchId).trim()
    : '';
  const { records: users } = useUsers({
    enabled: !bootstrapLoading && !bootstrap && !authUser?.branchId?.trim(),
  });
  const fiscalYearManagement = useFiscalYearManagement();
  const vatSettings = useVatSettings();
  const { records: branches, isLoading: isLoadingBranches, loadError: branchError } = useBranches();
  const { records: billingEntities, isLoading: isLoadingEntities, error: entityError } = useBillingEntities();
  const createBill = useCreateBill();
  const [customerSearch, setCustomerSearch] = useState('');
  const [isCustomerSearchOpen, setIsCustomerSearchOpen] = useState(false);
  const debouncedCustomerSearch = useDebouncedValue(customerSearch, 250);
  const customerLookupEnabled = isCustomerSearchOpen || customerSearch.trim().length > 0;
  const projectedCustomerBillsQuery = useBillsList(
    {
      page: 1,
      pageSize: 15,
      search: debouncedCustomerSearch.trim() || undefined,
      includeFilterOptions: false,
    },
    isProjectedApiEnabled && customerLookupEnabled,
  );
  const shouldRunLegacyReceipts = !bootstrapLoading && customerLookupEnabled && (
    !isProjectedApiEnabled || (!projectedCustomerBillsQuery.isLoading && !projectedCustomerBillsQuery.data)
  );
  const {
    records: legacyReceiptRecords,
    isLoading: isLoadingLegacyReceipts,
    error: legacyReceiptError,
  } = useReceipts({
    enabled: shouldRunLegacyReceipts,
  });
  const useProjectedCustomerLookup = Boolean(isProjectedApiEnabled && projectedCustomerBillsQuery.data);
  const receiptRecords = useProjectedCustomerLookup
    ? (projectedCustomerBillsQuery.data?.rows ?? [])
    : legacyReceiptRecords;
  const isLoadingReceipts = useProjectedCustomerLookup
    ? (projectedCustomerBillsQuery.isLoading || projectedCustomerBillsQuery.isFetching)
    : ((isProjectedApiEnabled && customerLookupEnabled && projectedCustomerBillsQuery.isLoading) || isLoadingLegacyReceipts);
  const receiptError = useProjectedCustomerLookup
    ? (projectedCustomerBillsQuery.error instanceof Error ? projectedCustomerBillsQuery.error.message : null)
    : legacyReceiptError;

  const activeBranches = branches.filter((branch) => branch.status === 'ACTIVE');
  const activeEntities = billingEntities.filter((entity) => entity.status === 'ACTIVE');
  const openBillingFiscalYears = fiscalYearManagement.billingFiscalYears;
  const defaultFiscalYear = openBillingFiscalYears.find((year) => year.isDefault) ?? openBillingFiscalYears[0];
  const currentUser = users.find((item) => item.email.toLowerCase() === authUser?.email.toLowerCase());

  const [customer, setCustomer] = useState<BillCustomer>({
    name: '',
    phone: '',
    address: '',
    panNumber: '',
  });
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedFiscalYearId, setSelectedFiscalYearId] = useState('');
  const [selectedEntityId, setSelectedEntityId] = useState('');
  const selectedFiscalYear = openBillingFiscalYears.find((year) => year.id === selectedFiscalYearId)
    ?? defaultFiscalYear;
  const [billingDate] = useState<Date>(() => new Date());
  const [charges, setCharges] = useState<ChargeDraft[]>([
    { id: 'general-charge-1', description: '', amount: '', note: '' },
  ]);
  const [paymentMethod, setPaymentMethod] = useState('नगद');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savedBill, setSavedBill] = useState<SavedBill | null>(null);

  const assignedBranchId = authUser?.branchId?.trim() || bootstrapBranchId || currentUser?.branchId?.trim() || '';
  const billingBranches = filterBranchesByAssignedBranch(activeBranches, assignedBranchId);
  const assignedBranch = billingBranches[0];
  const effectiveBranchId = assignedBranchId
    ? assignedBranch?.id ?? ''
    : billingBranches.some((branch) => branch.id === selectedBranchId)
      ? selectedBranchId
      : billingBranches[0]?.id ?? '';
  const selectedBranch = billingBranches.find((branch) => branch.id === effectiveBranchId);
  const branchMatchedEntities = selectedBranch?.billingEntityIds.length
    ? activeEntities.filter((entity) => selectedBranch.billingEntityIds.includes(entity.id))
    : [];
  const availableEntities = branchMatchedEntities.length > 0
    ? branchMatchedEntities
    : activeEntities;
  const resolvedEntityId = availableEntities.some((entity) => entity.id === selectedEntityId)
    ? selectedEntityId
    : availableEntities.find((entity) => entity.isDefault)?.id
      ?? (availableEntities.length === 1 ? availableEntities[0].id : '');
  const subtotal = charges.reduce((sum, charge) => sum + (Number(charge.amount) || 0), 0);
  const vat = calculateConfiguredVat({
    items: charges.map((charge) => ({ entityId: resolvedEntityId, amount: Number(charge.amount) || 0 })),
    subtotal,
    discount: 0,
    enabled: vatSettings.settings?.enabled ?? false,
    rate: vatSettings.settings?.rate ?? 0,
    billingEntityIds: vatSettings.settings?.billingEntityIds ?? [],
  });

  if (savedBill) {
    return (
      <PrintableBillReceipt
        bill={savedBill}
        branding={resolveBillBranding(savedBill, billingEntities, organization)}
        branches={organization.branches}
        backLabel="अर्को सामान्य बिल"
        onBack={() => {
          setSavedBill(null);
          setCustomer({ name: '', phone: '', address: '', panNumber: '' });
          setCustomerSearch('');
          setCharges([{ id: 'general-charge-1', description: '', amount: '', note: '' }]);
          setNote('');
          setFormError(null);
        }}
      />
    );
  }

  const customerPhoneError = validatePhoneNumber(customer.phone, { required: false });

  const updateCustomer = (field: keyof BillCustomer, value: string) => {
    setCustomer((current) => ({ ...current, [field]: value }));
    setFormError(null);
  };

  const selectPreviousCustomer = (receipt: ReceiptRecord) => {
    setCustomer({
      name: receipt.customerName === '—' ? '' : receipt.customerName,
      phone: receipt.customerPhone ?? receipt.bill.content.vehicle.phone,
      address: receipt.bill.content.customer?.address ?? receipt.bill.content.vehicle.address,
      panNumber: receipt.customerPanNumber ?? '',
    });
    setCustomerSearch(receipt.customerName);
    setIsCustomerSearchOpen(false);
    setFormError(null);
  };

  const updateCharge = (id: string, changes: Partial<ChargeDraft>) => {
    setCharges((current) => current.map((charge) => charge.id === id ? { ...charge, ...changes } : charge));
    setFormError(null);
  };

  const handleCreateBill = async () => {
    const name = customer.name.trim();
    if (!isBillingBranchAllowed(effectiveBranchId, assignedBranchId)) {
      setFormError('तपाईंलाई तोकिएको शाखाबाट मात्र बिल बनाउन मिल्छ।');
      return;
    }

    const branch = billingBranches.find((item) => item.id === effectiveBranchId);
    const entity = availableEntities.find((item) => item.id === resolvedEntityId);
    const validCharges = charges.map((charge) => ({
      ...charge,
      description: charge.description.trim(),
      amount: Number(charge.amount),
      note: charge.note.trim(),
    }));

    if (!name) {
      setFormError('ग्राहकको नाम आवश्यक छ।');
      return;
    }
    if (customerPhoneError) {
      setFormError(customerPhoneError);
      return;
    }
    if (!branch?.code.trim()) {
      setFormError(branch ? 'चयन गरिएको शाखाको कोड उपलब्ध छैन।' : 'बिलिङ शाखा छान्नुहोस्।');
      return;
    }
    if (!entity) {
      setFormError(entityError ?? 'बिलिङ इकाइ छान्नुहोस्।');
      return;
    }
    if (vatSettings.isLoading || vatSettings.error) {
      setFormError(vatSettings.isLoading ? 'VAT सेटिङ लोड हुँदैछ।' : `VAT सेटिङ लोड गर्न सकिएन: ${vatSettings.error}`);
      return;
    }
    if (!selectedFiscalYear) {
      setFormError(fiscalYearManagement.error ?? 'सक्रिय आर्थिक वर्ष उपलब्ध छैन।');
      return;
    }
    if (validCharges.length === 0 || validCharges.some((charge) => (
      !charge.description || !Number.isFinite(charge.amount) || charge.amount < 0
    )) || charges.some((charge) => !charge.amount.trim())) {
      setFormError('हरेक शुल्क विवरण लेख्नुहोस् र मान्य रकम प्रविष्ट गर्नुहोस्।');
      return;
    }

    const billingDateValue = dateToIso(billingDate);
    const details: BillDetails = {
      branchId: branch.id,
      branchName: branch.name,
      branchCode: branch.code,
      branchAddress: branch.address,
      branchPhone: branch.phone,
      branchContactPerson: branch.contactPerson,
      allowManualReceiptAmountOverride: false,
      fiscalYear: selectedFiscalYear.name,
      fiscalYearName: selectedFiscalYear.name,
      billingDate: billingDateValue,
      periodStart: '',
      periodEnd: '',
      billingMonths: 0,
    };
    const billCustomer = { ...customer, name };
    try {
      const bill = await createBill.create({
        billingType: 'GENERAL',
        customer: billCustomer,
        ...(authUser ? {
          createdBy: {
            id: currentUser?.id ?? authUser.id,
            name: currentUser?.name.trim() || authUser.name?.trim() || authUser.email,
            username: currentUser?.email || authUser.email,
          },
        } : {}),
        details,
        items: validCharges.map((charge) => ({
          id: charge.id,
          title: charge.description,
          amount: charge.amount,
          entity: entity.entity,
          entityId: entity.id,
          feeHeadId: '',
          ...(charge.note ? { note: charge.note } : {}),
          isManual: true,
        })),
        subtotal,
        discount: 0,
        vatAmount: vat.vatAmount,
        vatRatePct: vat.vatRatePct,
        vatBillingEntityIds: vat.billingEntityIds,
        paymentMethod,
        note,
      });
      setSavedBill(bill);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'सामान्य बिल बनाउन सकिएन।');
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <header className="flex items-center gap-4">
        <span className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
          <FileText aria-hidden="true" className="size-6" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold">सामान्य नगद बिलिङ</h1>
          <p className="text-sm text-muted-foreground">ग्राहक विवरण र शुल्क प्रविष्ट गरी बिल बनाउनुहोस्।</p>
        </div>
      </header>

      <section className="space-y-5 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-6">
        <div className="space-y-3 rounded-lg border border-border/70 bg-muted/20 p-4">
          <h2 className="text-base font-semibold">ग्राहक विवरण</h2>
          <label htmlFor="general-billing-customer-search" className="block space-y-1 text-sm font-medium">
            ग्राहक खोज्नुहोस्
            <SearchableCombobox
              id="general-billing-customer-search"
              value={customerSearch}
              open={isCustomerSearchOpen}
              items={receiptRecords}
              isLoading={isLoadingReceipts}
              errorMessage={receiptError}
              filterItems
              placeholder="नाम, सम्पर्क वा PAN बाट खोज्नुहोस्..."
              emptyMessage="अघिल्लो रसिदमा ग्राहक भेटिएन। तल नयाँ ग्राहक विवरण भर्नुहोस्।"
              getKey={(receipt) => receipt.id}
              getSearchText={(receipt) => `${receipt.customerName} ${receipt.customerPhone ?? ''} ${receipt.customerPanNumber ?? ''}`}
              onValueChange={(value) => {
                setCustomerSearch(value);
                setIsCustomerSearchOpen(true);
              }}
              onOpenChange={setIsCustomerSearchOpen}
              onSelect={selectPreviousCustomer}
              renderItem={(receipt) => (
                <span className="min-w-0">
                  <span className="block truncate font-medium">{receipt.customerName}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[receipt.customerPhone, receipt.customerPanNumber].filter(Boolean).join(' · ') || receipt.organizationName}
                  </span>
                </span>
              )}
            />
          </label>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1 text-sm font-medium">
              ग्राहकको नाम <span className="text-destructive">*</span>
              <Input value={customer.name} onChange={(event) => updateCustomer('name', event.target.value)} placeholder="ग्राहकको नाम लेख्नुहोस्" maxLength={150} />
            </label>
            <label className="space-y-1 text-sm font-medium">
              सम्पर्क नम्बर
              <Input
                type="tel"
                inputMode="tel"
                value={customer.phone}
                aria-invalid={Boolean(customerPhoneError)}
                onChange={(event) => updateCustomer('phone', sanitizePhoneNumberInput(event.target.value))}
                placeholder="9841234567 / 057-522338"
                maxLength={PHONE_NUMBER_MAX_LENGTH}
              />
              {customerPhoneError ? (
                <p role="alert" className="text-xs font-normal text-destructive">
                  {customerPhoneError}
                </p>
              ) : null}
            </label>
            <label className="space-y-1 text-sm font-medium">
              पान नम्बर
              <Input value={customer.panNumber} onChange={(event) => updateCustomer('panNumber', event.target.value)} placeholder="पान नम्बर (ऐच्छिक)" maxLength={30} />
            </label>
            <label className="space-y-1 text-sm font-medium">
              ठेगाना
              <Input value={customer.address} onChange={(event) => updateCustomer('address', event.target.value)} placeholder="ठेगाना (ऐच्छिक)" maxLength={250} />
            </label>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="space-y-1 text-sm font-medium">
            शाखा <span className="text-destructive">*</span>
            <Select value={effectiveBranchId} onValueChange={(value) => { setSelectedBranchId(value); setSelectedEntityId(''); setFormError(null); }} disabled={isLoadingBranches || Boolean(branchError) || billingBranches.length === 0 || Boolean(assignedBranchId)}>
              <SelectTrigger><SelectValue placeholder={isLoadingBranches ? 'शाखा लोड हुँदैछ...' : 'बिलिङ शाखा छान्नुहोस्'} /></SelectTrigger>
              <SelectContent>
                {billingBranches.map((branch) => <SelectItem key={branch.id} value={branch.id}>{branch.name} ({branch.code})</SelectItem>)}
              </SelectContent>
            </Select>
            {branchError ? <span role="alert" className="block text-xs text-destructive">{branchError}</span> : null}
            {!branchError && !isLoadingBranches && assignedBranchId && billingBranches.length === 0
              ? <span role="alert" className="block text-xs text-destructive">तपाईंलाई तोकिएको सक्रिय शाखा उपलब्ध छैन। बिलिङ गर्न प्रशासकसँग सम्पर्क गर्नुहोस्।</span>
              : null}
          </label>
          <label className="space-y-1 text-sm font-medium">
            वित्तीय वर्ष <span className="text-destructive">*</span>
            <Select
              value={selectedFiscalYear?.id ?? ''}
              onValueChange={(value) => { setSelectedFiscalYearId(value); setFormError(null); }}
              disabled={fiscalYearManagement.isLoading || openBillingFiscalYears.length <= 1}
            >
              <SelectTrigger aria-label="वित्तीय वर्ष छान्नुहोस्">
                <SelectValue placeholder={fiscalYearManagement.isLoading ? 'वित्तीय वर्ष लोड हुँदैछ...' : 'वित्तीय वर्ष छान्नुहोस्'}>
                  {selectedFiscalYear ? formatFiscalYearForDisplay(selectedFiscalYear.name) : null}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {openBillingFiscalYears.map((year) => (
                  <SelectItem key={year.id} value={year.id}>{formatFiscalYearForDisplay(year.name)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="space-y-1 text-sm font-medium">
            भुक्तानी मिति <span className="text-destructive">*</span>
            <NepaliDatePicker value={billingDate} isDisabled />
          </label>
        </div>

        <div className="space-y-4 rounded-lg border border-border/70 p-4">
          <label className="block max-w-xl space-y-1 text-sm font-medium">
            बिलिङ इकाइ <span className="text-destructive">*</span>
            <Select value={resolvedEntityId} onValueChange={(value) => { setSelectedEntityId(value); setFormError(null); }} disabled={isLoadingEntities || Boolean(entityError) || availableEntities.length === 0}>
              <SelectTrigger><SelectValue placeholder={isLoadingEntities ? 'बिलिङ इकाइ लोड हुँदैछ...' : 'बिलिङ इकाइ छान्नुहोस्'} /></SelectTrigger>
              <SelectContent>
                {availableEntities.map((entity) => <SelectItem key={entity.id} value={entity.id}>{entity.entity}</SelectItem>)}
              </SelectContent>
            </Select>
            {entityError ? <span role="alert" className="block text-xs text-destructive">{entityError}</span> : null}
          </label>

          <div className="space-y-3">
            <div className="hidden gap-2 text-sm font-medium text-muted-foreground md:grid md:grid-cols-[minmax(0,1.2fr)_minmax(9rem,0.55fr)_minmax(0,1.1fr)_2.5rem]">
              <span>शुल्क विवरण</span><span>रकम (रु.)</span><span>टिप्पणी</span><span className="sr-only">कार्य</span>
            </div>
            {charges.map((charge) => (
              <div key={charge.id} className="grid items-start gap-2 md:grid-cols-[minmax(0,1.2fr)_minmax(9rem,0.55fr)_minmax(0,1.1fr)_2.5rem]">
                <Input aria-label="शुल्क विवरण" value={charge.description} onChange={(event) => updateCharge(charge.id, { description: event.target.value })} placeholder="शुल्क विवरण लेख्नुहोस्" maxLength={200} />
                <Input aria-label="शुल्क रकम" type="number" min="0" step="0.01" value={charge.amount} onChange={(event) => updateCharge(charge.id, { amount: event.target.value })} placeholder="रकम लेख्नुहोस्" />
                <Input aria-label="टिप्पणी" value={charge.note} onChange={(event) => updateCharge(charge.id, { note: event.target.value })} placeholder="टिप्पणी लेख्नुहोस् (ऐच्छिक)" maxLength={300} />
                <Button type="button" variant="outline" size="icon" aria-label="शुल्क हटाउनुहोस्" disabled={charges.length === 1} onClick={() => setCharges((current) => current.filter((item) => item.id !== charge.id))}>
                  <Trash2 aria-hidden="true" className="size-4" />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" onClick={() => setCharges((current) => [
              ...current,
              { id: crypto.randomUUID(), description: '', amount: '', note: '' },
            ])} leftIcon={<Plus className="size-4" />}>
              शुल्क थप्नुहोस्
            </Button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(12rem,0.4fr)]">
          <label className="space-y-1 text-sm font-medium">
            कैफियत
            <Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="कैफियत (ऐच्छिक)" maxLength={500} />
          </label>
          <label className="space-y-1 text-sm font-medium">
            भुक्तानी विधि
            <Select value={paymentMethod} onValueChange={setPaymentMethod}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="नगद">नगद</SelectItem>
                <SelectItem value="अनलाइन">अनलाइन</SelectItem>
                <SelectItem value="QR">QR</SelectItem>
              </SelectContent>
            </Select>
          </label>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <BillingTotalsSummary
            subtotal={subtotal}
            discount={0}
            vatAmount={vat.vatAmount}
            vatRatePct={vat.vatRatePct}
            vatEnabled={vatSettings.settings?.enabled === true}
            vatApplicable={vat.vatApplicable}
          />
          <Button type="button" onClick={() => void handleCreateBill()} disabled={createBill.isSaving || isLoadingBranches || billingBranches.length === 0 || isLoadingEntities || fiscalYearManagement.isLoading || vatSettings.isLoading || Boolean(vatSettings.error)} loading={createBill.isSaving} leftIcon={<FileText className="size-4" />}>
            बिल बनाउनुहोस्
          </Button>
        </footer>
        {vatSettings.isLoading ? <p role="status" className="text-sm text-muted-foreground">VAT सेटिङ लोड हुँदैछ...</p> : null}
        {vatSettings.error ? <p role="alert" className="text-sm text-destructive">VAT सेटिङ लोड गर्न सकिएन: {vatSettings.error}</p> : null}
        {formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
      </section>
    </div>
  );
}
