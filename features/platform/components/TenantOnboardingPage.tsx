'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  CircleAlert,
  FileText,
  GitBranch,
  ImagePlus,
  Layers3,
  LoaderCircle,
  Plus,
  Receipt,
  RefreshCw,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTenantContext } from '@/contexts/tenant-context';
import {
  DEFAULT_ONBOARDING_FEE_HEADS,
  DEFAULT_ONBOARDING_VEHICLE_TYPES,
  onboardSanghTenant,
  runTenantOnboardingPreFlight,
  type OnboardSanghTenantResult,
  type OnboardSanghTenantStep,
  type OnboardingContactBranch,
  type OnboardingFeeHeadInput,
  type OnboardingVehicleCategoryInput,
} from '@/features/platform/api/platform-tenants.api';
import { slugifyTenantId } from '@/features/platform/utils/platform-access';
import {
  INVALID_BILLING_ENTITY_LOGO_URL_ERROR,
  isValidBillingEntityLogoUrl,
} from '@/features/administration/billing-entities/schemas/billing-entity.schema';
import {
  INVALID_PHONE_NUMBER_ERROR_EN,
  PHONE_NUMBER_MAX_LENGTH,
  sanitizePhoneNumberInput,
  validatePhoneNumber,
} from '@/lib/validation/phone';
import { resolvePublicFileUrl, uploadFile, validateFile } from '@/shared/files';
import {
  getFiscalYearInputDateRange,
  getNepaliFiscalYear,
} from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { cn } from '@/utils/cn';

type OnboardingJourneyStepId = 1 | 2 | 3 | 4 | 5;

const JOURNEY_STEPS: ReadonlyArray<{
  id: OnboardingJourneyStepId;
  title: string;
  subtitle: string;
  icon: typeof Building2;
}> = [
  {
    id: 1,
    title: 'Organization & Identity',
    subtitle: 'Tenant key, sanghCode & Admin account',
    icon: Building2,
  },
  {
    id: 2,
    title: 'Receipt Branding & Branches',
    subtitle: 'PDF manifest, main counter & Esewa',
    icon: FileText,
  },
  {
    id: 3,
    title: 'Fiscal Year & Billing Rules',
    subtitle: 'Active FY, VAT, fee heads & base tariffs',
    icon: Receipt,
  },
  {
    id: 4,
    title: 'Policies & Vehicle Mapping',
    subtitle: 'Settings, RBAC roles & TQMS categories',
    icon: ShieldCheck,
  },
  {
    id: 5,
    title: 'Review, Deploy & Verify',
    subtitle: 'Atomic provision & bootstrap smoke test',
    icon: Rocket,
  },
];

const POSTMAN_STAGE_PREVIEW = [
  'Step 2c — Verify unique sanghCode across SettingResource',
  'Step 3 — Atomic tenant, admin, PDF manifest, entity & permissions gate',
  'Steps 4b(1)–4b(2) — Create Main & Esewa BranchResources',
  'Steps 4c(1)–4c(2) — Create Monthly & Annual Renewal BillingRules',
  'Steps 4d–4g — Wire Settings, fiscal-year-management, batch VehicleCategories & Sangh logo',
  'Steps 5a–5b — Verify new Tenant Admin login & /api/v1/bootstrap',
] as const;

function createInitialVehicleCategories(availableTqmsTypes: readonly string[]): OnboardingVehicleCategoryInput[] {
  const defaults = DEFAULT_ONBOARDING_VEHICLE_TYPES.filter((item) => (
    availableTqmsTypes.length === 0 || availableTqmsTypes.includes(item)
  ));
  const selected = defaults.length > 0 ? defaults : availableTqmsTypes.slice(0, 4);
  return [
    {
      categoryName: 'Heavy',
      vehicleTypes: selected.length > 0 ? [...selected] : [...DEFAULT_ONBOARDING_VEHICLE_TYPES],
    },
  ];
}

export function TenantOnboardingPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { registerKnownTenant } = useTenantContext();

  const defaultFiscalYear = useMemo(() => {
    try {
      return getNepaliFiscalYear(new Date());
    } catch {
      return '2083/84';
    }
  }, []);
  const defaultEffectiveDate = useMemo(() => (
    getFiscalYearInputDateRange(defaultFiscalYear)?.from ?? new Date().toISOString().slice(0, 10)
  ), [defaultFiscalYear]);

  const [currentStep, setCurrentStep] = useState<OnboardingJourneyStepId>(1);
  const [highestVisitedStep, setHighestVisitedStep] = useState<OnboardingJourneyStepId>(1);

  const preFlightQuery = useQuery({
    queryKey: ['platform', 'tenant-onboarding-preflight'],
    queryFn: runTenantOnboardingPreFlight,
  });
  const preFlight = preFlightQuery.data ?? null;
  const isLoadingPreFlight = preFlightQuery.isFetching;

  // Step 1: Organization & Admin Account
  const [organizationName, setOrganizationName] = useState('');
  const [englishName, setEnglishName] = useState('');
  const [sanghBranch, setSanghBranch] = useState('');
  const [sanghCode, setSanghCode] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [hotlineNumber, setHotlineNumber] = useState('');
  const [website, setWebsite] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewObjectUrl, setLogoPreviewObjectUrl] = useState<string | null>(null);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [logoUploadError, setLogoUploadError] = useState<string | null>(null);
  const [brokenLogoUrl, setBrokenLogoUrl] = useState<string | null>(null);
  const logoFileInputRef = useRef<HTMLInputElement | null>(null);
  const [address, setAddress] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  // Step 2: Receipt Branding & Branches
  const [regionalOfficeText, setRegionalOfficeText] = useState('');
  const [organizationPurpose, setOrganizationPurpose] = useState('सदस्यता / सदस्यता नवीकरण / हितकोष शुल्क');
  const [receiptTitle, setReceiptTitle] = useState('नगदी रसिद');
  const [receiptLayout, setReceiptLayout] = useState('narayani_a4_landscape_v1');
  const [contactBranches, setContactBranches] = useState<OnboardingContactBranch[]>([
    { name: '', phones: '' },
  ]);
  const [initialBranchName, setInitialBranchName] = useState('Mukhya sakha');
  const [initialBranchCode, setInitialBranchCode] = useState('');
  const [initialBranchAddress, setInitialBranchAddress] = useState('');
  const [initialBranchPhone, setInitialBranchPhone] = useState('');
  const [allowManualReceiptAmountOverride, setAllowManualReceiptAmountOverride] = useState(true);
  const [createEsewaBranch, setCreateEsewaBranch] = useState(true);

  // Step 3: Fiscal Year, Fee Heads & Billing Rules
  const [fiscalYear, setFiscalYear] = useState(defaultFiscalYear);
  const [effectiveDate, setEffectiveDate] = useState(defaultEffectiveDate);
  const [meetingReference, setMeetingReference] = useState(`Board Setup ${defaultFiscalYear}`);
  const [vatEnabled, setVatEnabled] = useState(true);
  const [vatRate, setVatRate] = useState('13');
  const [feeHeads, setFeeHeads] = useState<OnboardingFeeHeadInput[]>(() => [...DEFAULT_ONBOARDING_FEE_HEADS]);
  const [monthlyRuleEnabled, setMonthlyRuleEnabled] = useState(true);
  const [monthlyRuleAmount, setMonthlyRuleAmount] = useState('2000');
  const [renewalRuleEnabled, setRenewalRuleEnabled] = useState(true);
  const [renewalRuleAmount, setRenewalRuleAmount] = useState('500');

  // Step 4: Settings, RBAC Policies & Vehicle Categories
  const [arrearsMonthlyEnabled, setArrearsMonthlyEnabled] = useState(true);
  const [arrearsPaidExpiredEnabled, setArrearsPaidExpiredEnabled] = useState(true);
  const [receiptCancellationEnabled, setReceiptCancellationEnabled] = useState(false);
  const [receiptCancellationHours, setReceiptCancellationHours] = useState('24');
  const [insuranceEligibilityEnabled, setInsuranceEligibilityEnabled] = useState(false);
  const [displacedTaggingEnabled, setDisplacedTaggingEnabled] = useState(true);
  const [seedDefaultPolicies, setSeedDefaultPolicies] = useState(true);
  const [vehicleCategories, setVehicleCategories] = useState<OnboardingVehicleCategoryInput[]>(() => (
    createInitialVehicleCategories([])
  ));
  const [customVehicleTypeDrafts, setCustomVehicleTypeDrafts] = useState<Record<number, string>>({});

  // Step 5: Deployment Execution & Verification
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [liveSteps, setLiveSteps] = useState<OnboardSanghTenantStep[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OnboardSanghTenantResult | null>(null);

  useEffect(() => () => {
    if (logoPreviewObjectUrl) {
      URL.revokeObjectURL(logoPreviewObjectUrl);
    }
  }, [logoPreviewObjectUrl]);

  const phoneInlineError = validatePhoneNumber(phoneNumber, {
    required: false,
    invalidMessage: INVALID_PHONE_NUMBER_ERROR_EN,
  });
  const branchPhoneInlineError = validatePhoneNumber(initialBranchPhone, {
    required: false,
    invalidMessage: INVALID_PHONE_NUMBER_ERROR_EN,
  });
  const trimmedLogoUrl = logoUrl.trim();
  const logoUrlInlineError = trimmedLogoUrl && !isValidBillingEntityLogoUrl(trimmedLogoUrl)
    ? INVALID_BILLING_ENTITY_LOGO_URL_ERROR
    : null;
  const resolvedLogoPreviewUrl = logoPreviewObjectUrl
    || (!logoUrlInlineError && trimmedLogoUrl ? resolvePublicFileUrl(trimmedLogoUrl) : '');
  const showLogoPreview = Boolean(resolvedLogoPreviewUrl) && brokenLogoUrl !== resolvedLogoPreviewUrl;

  const handleLogoFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLogoUploadError(null);
    const validationError = validateFile(file, {
      allowedMimeTypes: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'],
      allowedExtensions: ['.png', '.jpg', '.jpeg', '.gif', '.webp'],
      maxSizeBytes: 5 * 1024 * 1024,
    });
    if (validationError) {
      setLogoUploadError(validationError.message || 'Unable to select tenant logo.');
      return;
    }

    setBrokenLogoUrl(null);
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const nextPreviewUrl = URL.createObjectURL(file);
      setLogoPreviewObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextPreviewUrl;
      });
      setLogoFile(file);
      return;
    }

    setIsUploadingLogo(true);
    try {
      const uploaded = await uploadFile(file, {
        validation: {
          allowedMimeTypes: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'],
          allowedExtensions: ['.png', '.jpg', '.jpeg', '.gif', '.webp'],
          maxSizeBytes: 5 * 1024 * 1024,
        },
      });
      setLogoFile(null);
      setLogoUrl(uploaded.url);
    } catch (uploadErr) {
      setLogoUploadError(uploadErr instanceof Error ? uploadErr.message : 'Unable to upload tenant logo.');
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const normalizedSanghCode = sanghCode.trim().toUpperCase();
  const isDuplicateSanghCode = Boolean(
    normalizedSanghCode && preFlight?.existingSanghCodes.includes(normalizedSanghCode),
  );
  const isInvalidSanghCode = Boolean(
    normalizedSanghCode && !/^[A-Z0-9-]{2,16}$/u.test(normalizedSanghCode),
  );

  const previewSlug = sanghBranch.trim() ? slugifyTenantId(sanghBranch) : '';
  const allTqmsTypes = preFlight?.tqmsVehicleTypes.length
    ? preFlight.tqmsVehicleTypes
    : [...DEFAULT_ONBOARDING_VEHICLE_TYPES];

  const resetJourney = () => {
    setCurrentStep(1);
    setHighestVisitedStep(1);
    setOrganizationName('');
    setEnglishName('');
    setSanghBranch('');
    setSanghCode('');
    setPanNumber('');
    setRegistrationNumber('');
    setContactPerson('');
    setEmail('');
    setPhoneNumber('');
    setHotlineNumber('');
    setWebsite('');
    setLogoUrl('');
    setLogoFile(null);
    setLogoPreviewObjectUrl(null);
    setLogoUploadError(null);
    setBrokenLogoUrl(null);
    setAddress('');
    setAdminName('');
    setAdminEmail('');
    setAdminPassword('');
    setRegionalOfficeText('');
    setOrganizationPurpose('सदस्यता / सदस्यता नवीकरण / हितकोष शुल्क');
    setReceiptTitle('नगदी रसिद');
    setReceiptLayout('narayani_a4_landscape_v1');
    setContactBranches([{ name: '', phones: '' }]);
    setInitialBranchName('Mukhya sakha');
    setInitialBranchCode('');
    setInitialBranchAddress('');
    setInitialBranchPhone('');
    setAllowManualReceiptAmountOverride(true);
    setCreateEsewaBranch(true);
    setFiscalYear(defaultFiscalYear);
    setEffectiveDate(defaultEffectiveDate);
    setMeetingReference(`Board Setup ${defaultFiscalYear}`);
    setVatEnabled(true);
    setVatRate('13');
    setFeeHeads([...DEFAULT_ONBOARDING_FEE_HEADS]);
    setMonthlyRuleEnabled(true);
    setMonthlyRuleAmount('2000');
    setRenewalRuleEnabled(true);
    setRenewalRuleAmount('500');
    setArrearsMonthlyEnabled(true);
    setArrearsPaidExpiredEnabled(true);
    setReceiptCancellationEnabled(false);
    setReceiptCancellationHours('24');
    setInsuranceEligibilityEnabled(false);
    setDisplacedTaggingEnabled(true);
    setSeedDefaultPolicies(true);
    setVehicleCategories(createInitialVehicleCategories(preFlight?.tqmsVehicleTypes ?? []));
    setCustomVehicleTypeDrafts({});
    setLiveSteps([]);
    setError(null);
    setResult(null);
  };

  const validateStep1 = (): string | null => {
    if (!organizationName.trim()) {
      return 'Organization Display Name is required.';
    }
    if (!sanghBranch.trim()) {
      return 'Sangh Branch Key (X-Sangh-Branch / X-Tenant-Id) is required.';
    }
    if (!/^[\x00-\xff]+$/u.test(sanghBranch.trim())) {
      return 'Sangh Branch Key must use ASCII characters (e.g. "Pokhara Sangh"); enter नेपाली नाम in Organization Display Name.';
    }
    if (!normalizedSanghCode) {
      return 'Unique Sangh Code is required (e.g. PKR).';
    }
    if (!/^[A-Z0-9-]{2,16}$/u.test(normalizedSanghCode)) {
      return 'Sangh Code must be 2–16 uppercase letters, digits, or hyphens (e.g. PKR).';
    }
    if (isDuplicateSanghCode) {
      return `Sangh Code "${normalizedSanghCode}" is already registered in SettingResource.`;
    }
    if (phoneInlineError) {
      return phoneInlineError;
    }
    if (logoUrlInlineError) {
      return logoUrlInlineError;
    }
    if (!adminEmail.trim()) {
      return 'Tenant Admin Email is required for atomic provisioning.';
    }
    if (!adminPassword.trim() || adminPassword.trim().length < 6) {
      return 'Tenant Admin Password must be at least 6 characters.';
    }
    return null;
  };

  const validateStep2 = (): string | null => {
    if (!initialBranchName.trim()) {
      return 'Main Branch Name is required.';
    }
    if (branchPhoneInlineError) {
      return branchPhoneInlineError;
    }
    return null;
  };

  const validateStep3 = (): string | null => {
    if (!fiscalYear.trim()) {
      return 'Active Fiscal Year is required (e.g. 2083/84).';
    }
    const validHeads = feeHeads.filter((fh) => fh.code.trim() && fh.name.trim());
    if (validHeads.length === 0) {
      return 'Define at least one initial Fee Head (e.g. SADAHITKOSH).';
    }
    return null;
  };

  const goToStep = (target: OnboardingJourneyStepId) => {
    if (isSubmitting) return;
    if (target > 1) {
      const err1 = validateStep1();
      if (err1) {
        setError(err1);
        setCurrentStep(1);
        return;
      }
    }
    if (target > 2) {
      const err2 = validateStep2();
      if (err2) {
        setError(err2);
        setCurrentStep(2);
        return;
      }
    }
    if (target > 3) {
      const err3 = validateStep3();
      if (err3) {
        setError(err3);
        setCurrentStep(3);
        return;
      }
    }
    setError(null);
    setCurrentStep(target);
    setHighestVisitedStep((prev) => (target > prev ? target : prev));
  };

  const deployTenant = async () => {
    const err1 = validateStep1();
    if (err1) {
      setError(err1);
      setCurrentStep(1);
      return;
    }
    const err2 = validateStep2();
    if (err2) {
      setError(err2);
      setCurrentStep(2);
      return;
    }
    const err3 = validateStep3();
    if (err3) {
      setError(err3);
      setCurrentStep(3);
      return;
    }

    const cleanedFeeHeads = feeHeads
      .map((fh, index) => ({
        code: fh.code.trim().toUpperCase(),
        name: fh.name.trim(),
        displayOrder: fh.displayOrder ?? index + 1,
      }))
      .filter((fh) => fh.code && fh.name);

    setError(null);
    setLiveSteps([]);
    setIsSubmitting(true);
    try {
      const created = await onboardSanghTenant(
        {
          sanghBranch: sanghBranch.trim(),
          sanghCode: normalizedSanghCode,
          organizationName: organizationName.trim(),
          englishName: englishName.trim() || sanghBranch.trim(),
          registrationNumber,
          panNumber,
          contactPerson,
          email: email.trim() || adminEmail.trim(),
          phoneNumber,
          hotlineNumber,
          website,
          logoUrl: trimmedLogoUrl || undefined,
          logoFile,
          address,
          regionalOfficeText,
          organizationPurpose,
          receiptTitle,
          receiptLayout,
          contactBranches,
          initialBranchName,
          initialBranchCode: initialBranchCode.trim() || `${normalizedSanghCode}-01`,
          initialBranchAddress,
          initialBranchPhone,
          allowManualReceiptAmountOverride,
          createEsewaBranch,
          seedDefaultPolicies,
          adminName,
          adminEmail: adminEmail.trim(),
          adminPassword: adminPassword.trim(),
          fiscalYear,
          vatEnabled,
          vatRate: Number(vatRate) || 13,
          feeHeads: cleanedFeeHeads,
          monthlyRuleEnabled,
          monthlyRuleAmount: Number(monthlyRuleAmount) || 0,
          renewalRuleEnabled,
          renewalRuleAmount: Number(renewalRuleAmount) || 0,
          effectiveDate,
          meetingReference,
          arrearsMonthlyEnabled,
          arrearsPaidExpiredEnabled,
          receiptCancellationEnabled,
          receiptCancellationHours: Number(receiptCancellationHours) || 24,
          insuranceEligibilityEnabled,
          displacedTaggingEnabled,
          vehicleCategories,
        },
        {
          onStepUpdate: setLiveSteps,
          preFlightSanghCodes: preFlight?.existingSanghCodes,
        },
      );
      setResult(created);
      registerKnownTenant(created.sanghBranch);
      await queryClient.invalidateQueries({ queryKey: ['platform'] });
      void preFlightQuery.refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to deploy Sangh tenant.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (currentStep < 5) {
      goToStep((currentStep + 1) as OnboardingJourneyStepId);
      return;
    }
    void deployTenant();
  };

  const progressPercentage = result ? 100 : currentStep * 20;
  const completedDeploySteps = liveSteps.filter((s) => s.status !== 'running').length;
  const totalDeployStages = 11;
  const activeStepMeta = JOURNEY_STEPS.find((step) => step.id === currentStep) ?? JOURNEY_STEPS[0];

  const stepSummary = (stepId: OnboardingJourneyStepId): string => {
    switch (stepId) {
      case 1:
        return normalizedSanghCode || sanghBranch.trim()
          ? `${sanghBranch.trim() || 'Tenant'} (${normalizedSanghCode || '—'})`
          : 'Not configured';
      case 2:
        return `${initialBranchName.trim() || 'Main'}${createEsewaBranch ? ' + Esewa' : ''}`;
      case 3:
        return `FY ${fiscalYear || '—'} · ${feeHeads.filter((f) => f.code && f.name).length} fee heads`;
      case 4: {
        const mappedCount = vehicleCategories.reduce((sum, cat) => sum + cat.vehicleTypes.length, 0);
        return `${vehicleCategories.length} cat · ${mappedCount} TQMS types`;
      }
      case 5:
        return result
          ? (result.deploymentVerified ? 'Deployed & Verified' : 'Deployed (Warnings)')
          : isSubmitting
            ? `Deploying (${completedDeploySteps}/${totalDeployStages})`
            : 'Ready to deploy';
    }
  };

  return (
    <div className="space-y-5">
      {/* Top SaaS Journey Progress Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-[#111215]/10 bg-[#0B0B0D] p-5 text-white shadow-sm">
        <div className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full bg-[#EA5A29]/20 blur-3xl" />
        <div className="relative z-10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/platform/organizations"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-300 transition-colors hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Organizations
            </Link>
            <div className="flex items-center gap-2">
              <Badge variant="outline" size="sm" className="border-[#EA5A29]/40 bg-[#EA5A29]/15 text-[11px] text-orange-200">
                {result ? '100% Deployed' : `Step ${currentStep} of ${JOURNEY_STEPS.length} · ${progressPercentage}%`}
              </Badge>
              {normalizedSanghCode ? (
                <Badge variant="outline" size="sm" className="border-white/15 bg-white/10 font-mono text-[11px] text-white">
                  {normalizedSanghCode}
                </Badge>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#F78254]">
                SuperAdmin SaaS Provisioning Workflow
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
                SaaS Tenant Onboarding Journey
              </h1>
              <p className="mt-1 max-w-2xl text-xs text-neutral-300 sm:text-sm">
                Guided full-stack provisioning for a new transport Sangh application: identity &amp; admin, receipt PDF branding, branches, fiscal year rules, RBAC policies, and bootstrap verification.
              </p>
            </div>
            <div className="w-full max-w-xs space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-neutral-300">
                <span>Journey Progress</span>
                <span className="font-mono font-semibold text-white">{progressPercentage}%</span>
              </div>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercentage}
                aria-label="Tenant onboarding journey progress"
                className="h-2 overflow-hidden rounded-full bg-white/15"
              >
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    result?.deploymentVerified
                      ? 'bg-emerald-400'
                      : 'bg-gradient-to-r from-[#EA5A29] to-[#F78254]',
                  )}
                  style={{ width: `${progressPercentage}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Split Workspace: Left Sticky Journey Rail + Right Interactive Step Canvas */}
      <div className="grid items-start gap-5 lg:grid-cols-[310px_minmax(0,1fr)]">
        {/* Left Sticky Stepper & Pre-Flight Readiness */}
        <aside className="space-y-4 lg:sticky lg:top-20">
          <Card className="rounded-xl border-border/80 bg-white p-4 shadow-none">
            <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
              Onboarding Stages
            </p>
            <ol className="mt-3 space-y-1">
              {JOURNEY_STEPS.map((step, index) => {
                const Icon = step.icon;
                const isActive = !result && currentStep === step.id;
                const isDone = Boolean(result) || currentStep > step.id;
                const isReachable = !isSubmitting && !result && step.id <= highestVisitedStep + 1;
                return (
                  <li key={step.id} className="relative">
                    {index < JOURNEY_STEPS.length - 1 ? (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'absolute left-[19px] top-10 h-5 w-0.5',
                          isDone ? 'bg-emerald-400' : 'bg-border',
                        )}
                      />
                    ) : null}
                    <button
                      type="button"
                      disabled={!isReachable}
                      onClick={() => goToStep(step.id)}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-lg border px-2.5 py-2.5 text-left transition-colors',
                        isActive
                          ? 'border-[#EA5A29] bg-[#FFF6F0]'
                          : isDone
                            ? 'border-emerald-200/80 bg-emerald-50/40 hover:bg-emerald-50/70'
                            : 'border-transparent hover:bg-slate-50',
                        !isReachable && 'cursor-default opacity-75',
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                          isActive
                            ? 'bg-[#EA5A29] text-white'
                            : isDone
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 text-slate-600',
                        )}
                      >
                        {isDone ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-[#111215]">
                          {step.id}. {step.title}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {stepSummary(step.id)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </Card>

          <Card className="rounded-xl border-border/80 bg-white p-4 shadow-none">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#111215]">Pre-Flight Readiness</p>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6 gap-1 px-2 text-[11px]"
                disabled={isLoadingPreFlight || isSubmitting}
                onClick={() => void preFlightQuery.refetch()}
              >
                <RefreshCw className={cn('h-3 w-3', isLoadingPreFlight && 'animate-spin')} aria-hidden="true" />
                {isLoadingPreFlight ? 'Checking...' : 'Re-check'}
              </Button>
            </div>
            {preFlight ? (
              <div className="mt-2.5 space-y-2 text-[11px]">
                {[
                  { label: 'Overview (2a)', item: preFlight.platformOverview },
                  { label: 'RBAC Catalog (2b)', item: preFlight.permissionCatalog },
                  { label: 'Sangh Codes (2c)', item: preFlight.settingsScan },
                  { label: 'TQMS Types (4f)', item: preFlight.tqmsVehicleTypesCheck },
                ].map(({ label, item }) => (
                  <div key={label} className="flex items-start gap-2 rounded-md border border-border/70 bg-slate-50/70 px-2.5 py-1.5">
                    {item.ok ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground">{label}</p>
                      <p className="truncate text-muted-foreground">{item.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">Running SuperAdmin pre-flight checks...</p>
            )}
          </Card>
        </aside>

        {/* Right Interactive Canvas */}
        <Card className="min-w-0 rounded-xl border-border/80 bg-white shadow-none">
          <CardContent className="p-5 sm:p-6">
            {result ? (
              <div className="space-y-6">
                <div
                  className={cn(
                    'rounded-xl border p-5 text-xs',
                    result.deploymentVerified
                      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
                      : 'border-amber-200 bg-amber-50/80 text-amber-950',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white">
                        <Rocket className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div>
                        <h2 className="text-base font-bold">
                          {result.deploymentVerified
                            ? 'Tenant Application Deployed & Verified'
                            : 'Tenant Provisioned (With Verification Warnings)'}
                        </h2>
                        <p className="mt-0.5 text-xs">
                          <strong>{result.sanghBranch}</strong> ({result.sanghCode} · <code className="font-mono">{result.tenantSlug}</code>) is live.
                        </p>
                      </div>
                    </div>
                    <Badge variant="outline" size="sm" className="bg-white font-mono">
                      Setting #{result.settingId ?? '—'}
                    </Badge>
                  </div>

                  {result.bootstrapSummary ? (
                    <p className="mt-3 rounded-lg border border-emerald-200/80 bg-white/80 px-3 py-2 text-xs text-emerald-950">
                      Bootstrap smoke test passed as <strong>{result.bootstrapSummary.userName}</strong> ({result.adminEmail}):{' '}
                      <strong>{result.bootstrapSummary.branchCount}</strong> branch(es),{' '}
                      <strong>{result.bootstrapSummary.billingEntityCount}</strong> billing entity(ies), settings resolved:{' '}
                      <strong>{result.bootstrapSummary.hasSettings ? 'Yes' : 'No'}</strong>.
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    { label: 'Tenant Key (X-Tenant-Id)', value: result.sanghBranch },
                    { label: 'Admin User ID', value: String(result.adminUserId ?? '—') },
                    { label: 'Billing Entity ID', value: String(result.entityId ?? '—') },
                    { label: 'Main / Esewa Branch IDs', value: `${result.branchId ?? '—'} / ${result.esewaBranchId ?? '—'}` },
                    { label: 'Monthly / Renewal Rules', value: `${result.monthlyRuleId ?? '—'} / ${result.renewalRuleId ?? '—'}` },
                    { label: 'Vehicle Categories', value: result.vehicleCategoryIds.length ? result.vehicleCategoryIds.join(', ') : 'None' },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg border border-border bg-slate-50/70 p-3 text-xs">
                      <p className="text-[11px] text-muted-foreground">{item.label}</p>
                      <p className="mt-1 truncate font-mono font-semibold text-foreground">{item.value}</p>
                    </div>
                  ))}
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Provisioning &amp; Verification Log
                  </h3>
                  <div className="space-y-1.5">
                    {result.steps.map((step) => (
                      <div
                        key={step.key}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-xs"
                      >
                        <span className="flex items-center gap-2">
                          {step.status === 'skipped' ? (
                            <span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />
                          ) : step.ok ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <CircleAlert className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                          )}
                          <span className="font-medium text-foreground">{step.label}</span>
                        </span>
                        {step.detail ? (
                          <span className="max-w-[18rem] truncate text-right text-muted-foreground">{step.detail}</span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" className="gap-1.5" onClick={resetJourney}>
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Onboard Another Tenant
                    </Button>
                    <Button asChild type="button" variant="outline">
                      <Link href="/platform/organizations">Back to Organizations</Link>
                    </Button>
                  </div>
                  <Button
                    type="button"
                    className="gap-1.5 bg-[#EA5A29] text-white hover:bg-[#CE4522]"
                    onClick={() => router.push('/dashboard')}
                  >
                    <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                    Launch Tenant Billing App
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleFormSubmit} className="space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#EA5A29]">
                      Stage {activeStepMeta.id} of {JOURNEY_STEPS.length}
                    </p>
                    <h2 className="mt-0.5 text-lg font-semibold text-[#111215]">
                      {activeStepMeta.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">{activeStepMeta.subtitle}</p>
                  </div>
                </div>

                {error ? (
                  <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive">
                    {error}
                  </p>
                ) : null}

                {/* STEP 1: Organization & Identity + Required Admin */}
                {currentStep === 1 ? (
                  <div className="space-y-5">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="onboard-org-name">Organization Display Name (नेपाली / English) *</Label>
                        <Input
                          id="onboard-org-name"
                          value={organizationName}
                          onChange={(event) => {
                            setOrganizationName(event.target.value);
                            if (error) setError(null);
                          }}
                          placeholder="जस्तै: पोखरा यातायात व्यवसायी संघ"
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="onboard-english-name">Organization English Name</Label>
                        <Input
                          id="onboard-english-name"
                          value={englishName}
                          onChange={(event) => setEnglishName(event.target.value)}
                          placeholder="e.g. Pokhara Yatayat Sangh"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="onboard-sangh-branch">Sangh Branch Key (X-Sangh-Branch, ASCII) *</Label>
                        <Input
                          id="onboard-sangh-branch"
                          value={sanghBranch}
                          onChange={(event) => {
                            setSanghBranch(event.target.value);
                            if (error) setError(null);
                          }}
                          placeholder="e.g. Pokhara Sangh"
                          required
                        />
                        {previewSlug ? (
                          <p className="text-[11px] text-muted-foreground">
                            RBAC slug: <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">{previewSlug}</code>
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="onboard-sangh-code">Unique Sangh Code *</Label>
                        <Input
                          id="onboard-sangh-code"
                          value={sanghCode}
                          aria-invalid={isDuplicateSanghCode || isInvalidSanghCode}
                          onChange={(event) => {
                            const next = event.target.value.toUpperCase().replace(/[^A-Z0-9-]/gu, '').slice(0, 16);
                            setSanghCode(next);
                            if (error) setError(null);
                          }}
                          placeholder="e.g. PKR"
                          required
                        />
                        {isDuplicateSanghCode ? (
                          <p role="alert" className="text-[11px] text-destructive">
                            Code &ldquo;{normalizedSanghCode}&rdquo; already exists in SettingResource.
                          </p>
                        ) : isInvalidSanghCode ? (
                          <p className="text-[11px] text-destructive">Use 2–16 uppercase letters, digits, or hyphens.</p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="onboard-pan">PAN Number</Label>
                        <Input
                          id="onboard-pan"
                          value={panNumber}
                          onChange={(event) => setPanNumber(event.target.value)}
                          placeholder="e.g. 601234567"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="onboard-reg">Registration No.</Label>
                        <Input
                          id="onboard-reg"
                          value={registrationNumber}
                          onChange={(event) => setRegistrationNumber(event.target.value)}
                          placeholder="e.g. 12/083.084"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="onboard-contact">Contact Person</Label>
                        <Input
                          id="onboard-contact"
                          value={contactPerson}
                          onChange={(event) => setContactPerson(event.target.value)}
                          placeholder="Pokhara Admin"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="onboard-email">Organization Email</Label>
                        <Input
                          id="onboard-email"
                          type="email"
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                          placeholder="accounts@pokhara.narayani.com"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="onboard-phone">Phone / Mobile</Label>
                        <Input
                          id="onboard-phone"
                          type="tel"
                          inputMode="tel"
                          maxLength={PHONE_NUMBER_MAX_LENGTH}
                          value={phoneNumber}
                          aria-invalid={Boolean(phoneInlineError)}
                          onChange={(event) => {
                            setPhoneNumber(sanitizePhoneNumberInput(event.target.value));
                            if (error) setError(null);
                          }}
                          placeholder="9841234567"
                        />
                        {phoneInlineError ? (
                          <p role="alert" className="text-xs text-destructive">{phoneInlineError}</p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="onboard-hotline">Hotline &amp; Website (Optional)</Label>
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            id="onboard-hotline"
                            value={hotlineNumber}
                            onChange={(event) => setHotlineNumber(event.target.value)}
                            placeholder="Hotline"
                            aria-label="Hotline number"
                          />
                          <Input
                            id="onboard-website"
                            value={website}
                            onChange={(event) => setWebsite(event.target.value)}
                            placeholder="https://..."
                            aria-label="Organization website"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5 sm:col-span-2">
                        <Label htmlFor="onboard-address">Office Address</Label>
                        <Input
                          id="onboard-address"
                          value={address}
                          onChange={(event) => setAddress(event.target.value)}
                          placeholder="पृथ्वीचोक, पोखरा - ९, कास्की"
                        />
                      </div>

                      <div className="space-y-2 rounded-xl border border-border/80 bg-slate-50/70 p-3.5 sm:col-span-2">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/80 bg-white">
                            {showLogoPreview ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={resolvedLogoPreviewUrl}
                                alt="Tenant logo preview"
                                className="h-full w-full object-contain p-1"
                                onError={() => setBrokenLogoUrl(resolvedLogoPreviewUrl)}
                              />
                            ) : (
                              <Building2 className="h-6 w-6 text-slate-400" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-xs font-semibold text-[#111215]">Tenant Logo (Optional)</p>
                                <p className="text-[11px] text-muted-foreground">PNG, JPG, or WebP (max 5 MB).</p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  ref={logoFileInputRef}
                                  type="file"
                                  accept="image/png,image/jpeg,image/gif,image/webp"
                                  className="sr-only"
                                  aria-label="Upload tenant logo file"
                                  onChange={(event) => void handleLogoFileChange(event)}
                                />
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  className="gap-1.5 bg-white"
                                  loading={isUploadingLogo}
                                  disabled={isSubmitting || isUploadingLogo}
                                  onClick={() => logoFileInputRef.current?.click()}
                                >
                                  <ImagePlus className="h-3.5 w-3.5 text-[#EA5A29]" aria-hidden="true" />
                                  {trimmedLogoUrl || logoFile ? 'Change Logo' : 'Upload Logo'}
                                </Button>
                                {trimmedLogoUrl || logoFile ? (
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    className="gap-1 text-destructive hover:bg-destructive/5 hover:text-destructive"
                                    disabled={isSubmitting || isUploadingLogo}
                                    onClick={() => {
                                      setBrokenLogoUrl(null);
                                      setLogoUploadError(null);
                                      setLogoFile(null);
                                      setLogoPreviewObjectUrl(null);
                                      setLogoUrl('');
                                    }}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    Remove
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                            {logoFile ? (
                              <p className="text-[11px] font-medium text-[#EA5A29]">
                                Selected file: {logoFile.name} (uploads in Step 4g via /api/v1/platform/tenants/logo)
                              </p>
                            ) : null}
                            <Input
                              id="onboard-logo-url"
                              value={logoUrl}
                              aria-invalid={Boolean(logoUrlInlineError)}
                              onChange={(event) => {
                                setBrokenLogoUrl(null);
                                setLogoUploadError(null);
                                if (event.target.value.trim()) {
                                  setLogoFile(null);
                                  setLogoPreviewObjectUrl(null);
                                }
                                setLogoUrl(event.target.value);
                              }}
                              placeholder="/files/tenant-logo.png or https://..."
                              aria-label="Tenant logo URL"
                              className="h-8 bg-white text-xs"
                            />
                            {logoUrlInlineError ? (
                              <p role="alert" className="text-xs text-destructive">{logoUrlInlineError}</p>
                            ) : null}
                            {logoUploadError ? (
                              <p role="alert" className="text-xs text-destructive">{logoUploadError}</p>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3 rounded-xl border border-border/80 bg-[#F7F8FB] p-4">
                      <p className="text-xs font-semibold text-[#111215]">
                        Tenant Admin Account (Required for Atomic Provisioning &amp; Bootstrap Verification) *
                      </p>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="space-y-1">
                          <Label htmlFor="onboard-admin-name" className="text-xs">Name</Label>
                          <Input
                            id="onboard-admin-name"
                            value={adminName}
                            onChange={(event) => setAdminName(event.target.value)}
                            placeholder="Pokhara Admin"
                            className="bg-white"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="onboard-admin-email" className="text-xs">Admin Email *</Label>
                          <Input
                            id="onboard-admin-email"
                            type="email"
                            value={adminEmail}
                            onChange={(event) => {
                              setAdminEmail(event.target.value);
                              if (error) setError(null);
                            }}
                            placeholder="admin@pokhara.narayani.com"
                            className="bg-white"
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="onboard-admin-password" className="text-xs">Password (min 6 chars) *</Label>
                          <Input
                            id="onboard-admin-password"
                            type="password"
                            value={adminPassword}
                            onChange={(event) => {
                              setAdminPassword(event.target.value);
                              if (error) setError(null);
                            }}
                            placeholder="Minimum 6 chars"
                            className="bg-white"
                            required
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* STEP 2: Receipt PDF Manifest & Counter / Online Branches */}
                {currentStep === 2 ? (
                  <div className="space-y-5">
                    <div className="space-y-3 rounded-xl border border-border/80 bg-[#F7F8FB] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#111215]">Receipt PDF Template &amp; Branding Manifest</p>
                        <Badge variant="outline" size="sm" className="bg-white font-mono text-[10px]">
                          {receiptLayout || 'narayani_a4_landscape_v1'}
                        </Badge>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor="onboard-regional-office" className="text-xs">Regional Office Subtitle</Label>
                          <Input
                            id="onboard-regional-office"
                            value={regionalOfficeText}
                            onChange={(event) => setRegionalOfficeText(event.target.value)}
                            placeholder="(गण्डकी प्रदेश अन्तर्गत)"
                            className="bg-white"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="onboard-receipt-title" className="text-xs">Receipt Title</Label>
                          <Input
                            id="onboard-receipt-title"
                            value={receiptTitle}
                            onChange={(event) => setReceiptTitle(event.target.value)}
                            placeholder="नगदी रसिद"
                            className="bg-white"
                          />
                        </div>
                        <div className="space-y-1 sm:col-span-2">
                          <Label htmlFor="onboard-org-purpose" className="text-xs">Organization Purpose Line</Label>
                          <Input
                            id="onboard-org-purpose"
                            value={organizationPurpose}
                            onChange={(event) => setOrganizationPurpose(event.target.value)}
                            placeholder="सदस्यता / सदस्यता नवीकरण / हितकोष शुल्क"
                            className="bg-white"
                          />
                        </div>
                      </div>

                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs">Receipt Footer Contact Branches</Label>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            className="h-7 gap-1 bg-white text-[11px]"
                            onClick={() => setContactBranches((prev) => [...prev, { name: '', phones: '' }])}
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            Add Contact
                          </Button>
                        </div>
                        {contactBranches.map((branch, index) => (
                          <div key={index} className="flex items-center gap-2">
                            <Input
                              value={branch.name}
                              onChange={(event) => {
                                const value = event.target.value;
                                setContactBranches((prev) => prev.map((row, idx) => (idx === index ? { ...row, name: value } : row)));
                              }}
                              placeholder="पोखरा"
                              aria-label={`Contact branch name ${index + 1}`}
                              className="h-8 bg-white text-xs"
                            />
                            <Input
                              value={branch.phones}
                              onChange={(event) => {
                                const value = event.target.value;
                                setContactBranches((prev) => prev.map((row, idx) => (idx === index ? { ...row, phones: value } : row)));
                              }}
                              placeholder="०६१-५५५१११"
                              aria-label={`Contact branch phone ${index + 1}`}
                              className="h-8 bg-white text-xs"
                            />
                            {contactBranches.length > 1 ? (
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Remove contact branch ${index + 1}`}
                                onClick={() => setContactBranches((prev) => prev.filter((_, idx) => idx !== index))}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                              </Button>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-3 rounded-xl border border-border/80 bg-white p-4">
                      <div className="flex items-center gap-2">
                        <GitBranch className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
                        <p className="text-xs font-semibold text-[#111215]">Counter &amp; Online Channel Branches (Steps 4b(1)–4b(2))</p>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor="onboard-branch-name" className="text-xs">Main Branch Name *</Label>
                          <Input
                            id="onboard-branch-name"
                            value={initialBranchName}
                            onChange={(event) => setInitialBranchName(event.target.value)}
                            placeholder="Mukhya sakha"
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="onboard-branch-code" className="text-xs">Main Branch Code</Label>
                          <Input
                            id="onboard-branch-code"
                            value={initialBranchCode}
                            onChange={(event) => setInitialBranchCode(event.target.value)}
                            placeholder={normalizedSanghCode ? `${normalizedSanghCode}-01` : 'PKR-01'}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="onboard-branch-phone" className="text-xs">Branch Phone / Mobile</Label>
                          <Input
                            id="onboard-branch-phone"
                            type="tel"
                            inputMode="tel"
                            maxLength={PHONE_NUMBER_MAX_LENGTH}
                            value={initialBranchPhone}
                            aria-invalid={Boolean(branchPhoneInlineError)}
                            onChange={(event) => setInitialBranchPhone(sanitizePhoneNumberInput(event.target.value))}
                            placeholder={phoneNumber || '9841234567'}
                          />
                          {branchPhoneInlineError ? (
                            <p role="alert" className="text-xs text-destructive">{branchPhoneInlineError}</p>
                          ) : null}
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="onboard-branch-address" className="text-xs">Branch Address</Label>
                          <Input
                            id="onboard-branch-address"
                            value={initialBranchAddress}
                            onChange={(event) => setInitialBranchAddress(event.target.value)}
                            placeholder={address || 'Branch address'}
                          />
                        </div>
                      </div>

                      <div className="flex flex-col gap-2.5 pt-2">
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                          <Checkbox
                            checked={allowManualReceiptAmountOverride}
                            onCheckedChange={(checked) => setAllowManualReceiptAmountOverride(checked === true)}
                          />
                          <span>Allow manual receipt amount override on main counter branch</span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                          <Checkbox
                            checked={createEsewaBranch}
                            onCheckedChange={(checked) => setCreateEsewaBranch(checked === true)}
                          />
                          <span>Provision ESEWA online payment channel branch (LODBOD integration)</span>
                        </label>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* STEP 3: Fiscal Year, VAT, Fee Heads & Base Rules */}
                {currentStep === 3 ? (
                  <div className="space-y-5">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="space-y-1">
                        <Label htmlFor="onboard-fy" className="text-xs">Active Fiscal Year *</Label>
                        <Input
                          id="onboard-fy"
                          value={fiscalYear}
                          onChange={(event) => setFiscalYear(event.target.value)}
                          placeholder="2083/84"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="onboard-effective-date" className="text-xs">Rule Effective Date (AD)</Label>
                        <Input
                          id="onboard-effective-date"
                          type="date"
                          value={effectiveDate}
                          onChange={(event) => setEffectiveDate(event.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="onboard-meeting-ref" className="text-xs">Meeting Reference</Label>
                        <Input
                          id="onboard-meeting-ref"
                          value={meetingReference}
                          onChange={(event) => setMeetingReference(event.target.value)}
                          placeholder="Board Setup 2083/84"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-white p-3.5 text-xs">
                      <label className="flex cursor-pointer items-center gap-2 font-medium">
                        <Checkbox
                          checked={vatEnabled}
                          onCheckedChange={(checked) => setVatEnabled(checked === true)}
                        />
                        <span>Enable Organization VAT &amp; wire Primary BillingEntity automatically</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <Label htmlFor="onboard-vat-rate" className="text-xs text-muted-foreground">VAT %</Label>
                        <Input
                          id="onboard-vat-rate"
                          type="number"
                          min={0}
                          max={100}
                          value={vatRate}
                          onChange={(event) => setVatRate(event.target.value)}
                          disabled={!vatEnabled}
                          className="h-8 w-20 text-xs"
                        />
                      </div>
                    </div>

                    <div className="space-y-3 rounded-xl border border-border/80 bg-[#F7F8FB] p-4">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-[#111215]">Initial Fee Heads (Step 3) &amp; Default Billing Rules (Step 4c)</p>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="h-7 gap-1 bg-white text-[11px]"
                          onClick={() => setFeeHeads((prev) => [
                            ...prev,
                            { code: '', name: '', displayOrder: prev.length + 1 },
                          ])}
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          Add Fee Head
                        </Button>
                      </div>
                      <div className="space-y-2">
                        {feeHeads.map((head, index) => (
                          <div key={index} className="grid grid-cols-[135px_1fr_auto] items-center gap-2">
                            <Input
                              value={head.code}
                              onChange={(event) => {
                                const code = event.target.value.toUpperCase();
                                setFeeHeads((prev) => prev.map((row, idx) => (idx === index ? { ...row, code } : row)));
                              }}
                              placeholder="CODE"
                              aria-label={`Fee head code ${index + 1}`}
                              className="h-8 bg-white font-mono text-xs"
                            />
                            <Input
                              value={head.name}
                              onChange={(event) => {
                                const name = event.target.value;
                                setFeeHeads((prev) => prev.map((row, idx) => (idx === index ? { ...row, name } : row)));
                              }}
                              placeholder="Fee head name"
                              aria-label={`Fee head name ${index + 1}`}
                              className="h-8 bg-white text-xs"
                            />
                            {feeHeads.length > 1 ? (
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Remove fee head ${index + 1}`}
                                onClick={() => setFeeHeads((prev) => prev.filter((_, idx) => idx !== index))}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                              </Button>
                            ) : <span />}
                          </div>
                        ))}
                      </div>

                      <div className="grid gap-3 pt-1 sm:grid-cols-2">
                        <div className="space-y-2 rounded-lg border border-border/70 bg-white p-3">
                          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                            <Checkbox
                              checked={monthlyRuleEnabled}
                              onCheckedChange={(checked) => setMonthlyRuleEnabled(checked === true)}
                            />
                            <span>Monthly Periodic Rule ({feeHeads[0]?.code || 'Head 1'})</span>
                          </label>
                          <Input
                            type="number"
                            min={0}
                            value={monthlyRuleAmount}
                            onChange={(event) => setMonthlyRuleAmount(event.target.value)}
                            disabled={!monthlyRuleEnabled}
                            placeholder="2000"
                            aria-label="Monthly fee rule amount"
                            className="h-8 text-xs"
                          />
                        </div>
                        <div className="space-y-2 rounded-lg border border-border/70 bg-white p-3">
                          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                            <Checkbox
                              checked={renewalRuleEnabled}
                              onCheckedChange={(checked) => setRenewalRuleEnabled(checked === true)}
                            />
                            <span>Annual Renewal Rule ({feeHeads[1]?.code || 'Head 2'})</span>
                          </label>
                          <Input
                            type="number"
                            min={0}
                            value={renewalRuleAmount}
                            onChange={(event) => setRenewalRuleAmount(event.target.value)}
                            disabled={!renewalRuleEnabled}
                            placeholder="500"
                            aria-label="Annual renewal rule amount"
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* STEP 4: Operational Policies, RBAC & Vehicle Category Mapping */}
                {currentStep === 4 ? (
                  <div className="space-y-5">
                    <div className="space-y-3 rounded-xl border border-border/80 bg-white p-4 text-xs">
                      <p className="font-semibold text-[#111215]">Tenant Policies &amp; RBAC Entitlements (Steps 3, 4d &amp; 4e)</p>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border/60 p-2.5">
                          <Checkbox
                            checked={arrearsMonthlyEnabled}
                            onCheckedChange={(checked) => setArrearsMonthlyEnabled(checked === true)}
                          />
                          <span>Wire Monthly Paid Arrears Rule automatically</span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border/60 p-2.5">
                          <Checkbox
                            checked={arrearsPaidExpiredEnabled}
                            onCheckedChange={(checked) => setArrearsPaidExpiredEnabled(checked === true)}
                          />
                          <span>Wire Paid Expired Renewal Rule automatically</span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border/60 p-2.5">
                          <Checkbox
                            checked={displacedTaggingEnabled}
                            onCheckedChange={(checked) => setDisplacedTaggingEnabled(checked === true)}
                          />
                          <span>Enable Displaced Vehicle Tagging</span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border/60 p-2.5">
                          <Checkbox
                            checked={insuranceEligibilityEnabled}
                            onCheckedChange={(checked) => setInsuranceEligibilityEnabled(checked === true)}
                          />
                          <span>Enable Insurance Eligibility Gate</span>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 p-2.5">
                        <label className="flex cursor-pointer items-center gap-2 font-medium">
                          <Checkbox
                            checked={receiptCancellationEnabled}
                            onCheckedChange={(checked) => setReceiptCancellationEnabled(checked === true)}
                          />
                          <span>Enforce Receipt Cancellation Time Window (hours)</span>
                        </label>
                        <Input
                          type="number"
                          min={1}
                          value={receiptCancellationHours}
                          onChange={(event) => setReceiptCancellationHours(event.target.value)}
                          disabled={!receiptCancellationEnabled}
                          aria-label="Receipt cancellation hours"
                          className="h-7 w-20 text-xs"
                        />
                      </div>

                      <label className="flex cursor-pointer items-center gap-2 rounded-md border border-[#EA5A29]/25 bg-[#FFF6F0]/60 p-3 font-medium">
                        <Checkbox
                          checked={seedDefaultPolicies}
                          onCheckedChange={(checked) => setSeedDefaultPolicies(checked === true)}
                        />
                        <ShieldCheck className="h-4 w-4 shrink-0 text-[#EA5A29]" aria-hidden="true" />
                        <span>
                          Seed Admin (*:*), Cashier (Bill/Member/Report/Vehicle), and Viewer (READ) RBAC policies ({preFlight?.permissionCatalog.resources.length ?? 11} catalog scopes)
                        </span>
                      </label>
                    </div>

                    <div className="space-y-3 rounded-xl border border-border/80 bg-[#F7F8FB] p-4 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Layers3 className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
                          <p className="font-semibold text-[#111215]">Initial VehicleCategoryResource Mappings (Step 4f)</p>
                        </div>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="h-7 gap-1 bg-white text-[11px]"
                          onClick={() => setVehicleCategories((prev) => [
                            ...prev,
                            { categoryName: '', vehicleTypes: [] },
                          ])}
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          Add Category
                        </Button>
                      </div>
                      {vehicleCategories.map((category, categoryIndex) => (
                        <div key={categoryIndex} className="space-y-2.5 rounded-lg border border-border/70 bg-white p-3">
                          <div className="flex items-center gap-2">
                            <Input
                              value={category.categoryName}
                              onChange={(event) => {
                                const nextName = event.target.value;
                                setVehicleCategories((prev) => prev.map((row, idx) => (
                                  idx === categoryIndex ? { ...row, categoryName: nextName } : row
                                )));
                              }}
                              placeholder="Category name (e.g. Heavy, Bus)"
                              aria-label={`Vehicle category name ${categoryIndex + 1}`}
                              className="h-8 text-xs font-medium"
                            />
                            {vehicleCategories.length > 1 ? (
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Remove vehicle category ${categoryIndex + 1}`}
                                onClick={() => setVehicleCategories((prev) => prev.filter((_, idx) => idx !== categoryIndex))}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                              </Button>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {allTqmsTypes.slice(0, 14).map((tqmsType) => {
                              const selected = category.vehicleTypes.includes(tqmsType);
                              return (
                                <button
                                  key={tqmsType}
                                  type="button"
                                  onClick={() => {
                                    setVehicleCategories((prev) => prev.map((row, idx) => {
                                      if (idx !== categoryIndex) return row;
                                      const nextTypes = selected
                                        ? row.vehicleTypes.filter((item) => item !== tqmsType)
                                        : [...row.vehicleTypes, tqmsType];
                                      return { ...row, vehicleTypes: nextTypes };
                                    }));
                                  }}
                                  className={cn(
                                    'rounded-full border px-2.5 py-0.5 text-[11px] transition-colors',
                                    selected
                                      ? 'border-[#EA5A29] bg-[#FFF6F0] font-medium text-[#EA5A29]'
                                      : 'border-border bg-slate-50 text-muted-foreground hover:bg-slate-100',
                                  )}
                                >
                                  {tqmsType}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex items-center gap-2">
                            <Input
                              value={customVehicleTypeDrafts[categoryIndex] ?? ''}
                              onChange={(event) => setCustomVehicleTypeDrafts((prev) => ({
                                ...prev,
                                [categoryIndex]: event.target.value,
                              }))}
                              placeholder="Add custom TQMS vehicle type..."
                              aria-label={`Custom TQMS type for category ${categoryIndex + 1}`}
                              className="h-7 text-[11px]"
                            />
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => {
                                const draft = (customVehicleTypeDrafts[categoryIndex] ?? '').trim();
                                if (!draft) return;
                                setVehicleCategories((prev) => prev.map((row, idx) => (
                                  idx === categoryIndex && !row.vehicleTypes.includes(draft)
                                    ? { ...row, vehicleTypes: [...row.vehicleTypes, draft] }
                                    : row
                                )));
                                setCustomVehicleTypeDrafts((prev) => ({ ...prev, [categoryIndex]: '' }));
                              }}
                            >
                              Add
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* STEP 5: Review Blueprint & Live Provisioning Execution Console */}
                {currentStep === 5 ? (
                  <div className="space-y-5">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-border/80 bg-[#F7F8FB] p-4 text-xs">
                        <p className="font-semibold text-[#111215]">1. Tenant Identity &amp; Admin</p>
                        <dl className="mt-2 space-y-1">
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Display Name:</dt><dd className="font-medium text-right">{organizationName}</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">X-Sangh-Branch:</dt><dd className="font-mono text-right">{sanghBranch}</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Sangh Code / Slug:</dt><dd className="font-mono text-right">{normalizedSanghCode} · {previewSlug}</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Admin Login:</dt><dd className="font-mono text-right">{adminEmail}</dd></div>
                        </dl>
                      </div>
                      <div className="rounded-xl border border-border/80 bg-[#F7F8FB] p-4 text-xs">
                        <p className="font-semibold text-[#111215]">2. Branches &amp; Receipt Branding</p>
                        <dl className="mt-2 space-y-1">
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Main Branch:</dt><dd className="font-medium text-right">{initialBranchName} ({initialBranchCode || `${normalizedSanghCode}-01`})</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Esewa Branch:</dt><dd className="text-right">{createEsewaBranch ? 'Enabled (ESEWA)' : 'Skipped'}</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Receipt Layout:</dt><dd className="font-mono text-right">{receiptLayout}</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Contact Lines:</dt><dd className="text-right">{contactBranches.filter((b) => b.name || b.phones).length}</dd></div>
                        </dl>
                      </div>
                      <div className="rounded-xl border border-border/80 bg-[#F7F8FB] p-4 text-xs">
                        <p className="font-semibold text-[#111215]">3. Fiscal Year &amp; Billing Rules</p>
                        <dl className="mt-2 space-y-1">
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Active FY:</dt><dd className="font-mono text-right">{fiscalYear}</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">VAT:</dt><dd className="text-right">{vatEnabled ? `${vatRate}%` : 'Disabled'}</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Fee Heads:</dt><dd className="font-mono text-right">{feeHeads.map((f) => f.code).filter(Boolean).join(', ')}</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Base Rules:</dt><dd className="text-right">Monthly {monthlyRuleEnabled ? `Rs. ${monthlyRuleAmount}` : 'Off'} / Renewal {renewalRuleEnabled ? `Rs. ${renewalRuleAmount}` : 'Off'}</dd></div>
                        </dl>
                      </div>
                      <div className="rounded-xl border border-border/80 bg-[#F7F8FB] p-4 text-xs">
                        <p className="font-semibold text-[#111215]">4. Policies &amp; Vehicle Mapping</p>
                        <dl className="mt-2 space-y-1">
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">RBAC Seed:</dt><dd className="text-right">{seedDefaultPolicies ? 'Admin, Cashier, Viewer' : 'Disabled'}</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Arrears Wiring:</dt><dd className="text-right">{arrearsMonthlyEnabled || arrearsPaidExpiredEnabled ? 'Enabled' : 'Disabled'}</dd></div>
                          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Categories:</dt><dd className="text-right">{vehicleCategories.map((c) => `${c.categoryName} (${c.vehicleTypes.length})`).join(', ')}</dd></div>
                        </dl>
                      </div>
                    </div>

                    {isSubmitting || liveSteps.length > 0 ? (
                      <div className="space-y-2 rounded-xl border border-[#EA5A29]/30 bg-[#FFF6F0]/60 p-4">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#111215]">Live Provisioning Progress</span>
                          <span className="font-mono text-[#EA5A29]">{completedDeploySteps} / {totalDeployStages} steps</span>
                        </div>
                        <div className="space-y-1.5">
                          {liveSteps.map((step) => (
                            <div key={step.key} className="flex items-center justify-between gap-2 rounded bg-white/90 px-2.5 py-1.5 text-xs border border-border/60">
                              <span className="flex items-center gap-2">
                                {step.status === 'running' ? (
                                  <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#EA5A29]" aria-hidden="true" />
                                ) : step.ok ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                                ) : (
                                  <CircleAlert className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                                )}
                                <span className="font-medium">{step.label}</span>
                              </span>
                              {step.detail ? <span className="max-w-[16rem] truncate text-muted-foreground">{step.detail}</span> : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 rounded-xl border border-border/80 bg-white p-4 text-xs">
                        <p className="font-semibold text-[#111215]">Execution Plan (Postman Tenant Onboarding Pipeline)</p>
                        <ul className="space-y-1 text-muted-foreground">
                          {POSTMAN_STAGE_PREVIEW.map((stage) => (
                            <li key={stage} className="flex items-center gap-2">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#EA5A29]" aria-hidden="true" />
                              <span>{stage}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : null}

                {/* Step Footer Navigation */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSubmitting || currentStep === 1}
                    onClick={() => goToStep((currentStep - 1) as OnboardingJourneyStepId)}
                    className="gap-1.5"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Previous Step
                  </Button>

                  {currentStep < 5 ? (
                    <Button
                      type="submit"
                      className="gap-1.5 bg-[#EA5A29] text-white hover:bg-[#CE4522]"
                      disabled={
                        isSubmitting
                        || (currentStep === 1 && (Boolean(phoneInlineError) || isDuplicateSanghCode || isInvalidSanghCode))
                        || (currentStep === 2 && Boolean(branchPhoneInlineError))
                      }
                    >
                      Continue to Step {currentStep + 1}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      className="gap-1.5 bg-[#EA5A29] text-white hover:bg-[#CE4522]"
                      disabled={isSubmitting || Boolean(phoneInlineError) || Boolean(branchPhoneInlineError)}
                    >
                      {isSubmitting ? (
                        <>
                          <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          Deploying Tenant Application...
                        </>
                      ) : (
                        <>
                          <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                          Deploy Tenant Application
                        </>
                      )}
                    </Button>
                  )}
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
