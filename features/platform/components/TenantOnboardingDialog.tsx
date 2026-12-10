'use client';

import { useState, type FormEvent } from 'react';
import { Building2, CheckCircle2, CircleAlert } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  onboardSanghTenant,
  type OnboardSanghTenantResult,
} from '@/features/platform/api/platform-tenants.api';
import { slugifyTenantId } from '@/features/platform/utils/platform-access';
import {
  INVALID_PHONE_NUMBER_ERROR_EN,
  PHONE_NUMBER_MAX_LENGTH,
  sanitizePhoneNumberInput,
  validatePhoneNumber,
} from '@/lib/validation/phone';

export interface TenantOnboardingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOnboarded?: (result: OnboardSanghTenantResult) => Promise<void> | void;
}

export function TenantOnboardingDialog({
  open,
  onOpenChange,
  onOnboarded,
}: TenantOnboardingDialogProps) {
  const [sanghBranch, setSanghBranch] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [address, setAddress] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [initialBranchName, setInitialBranchName] = useState('Main Counter');
  const [initialBranchCode, setInitialBranchCode] = useState('1');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [seedDefaultPolicies, setSeedDefaultPolicies] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OnboardSanghTenantResult | null>(null);
  const phoneInlineError = validatePhoneNumber(phoneNumber, {
    required: false,
    invalidMessage: INVALID_PHONE_NUMBER_ERROR_EN,
  });

  const resetForm = () => {
    setSanghBranch('');
    setOrganizationName('');
    setPanNumber('');
    setRegistrationNumber('');
    setAddress('');
    setContactPerson('');
    setPhoneNumber('');
    setInitialBranchName('Main Counter');
    setInitialBranchCode('1');
    setAdminName('');
    setAdminEmail('');
    setAdminPassword('');
    setSeedDefaultPolicies(true);
    setError(null);
    setResult(null);
  };

  const handleClose = (nextOpen: boolean) => {
    if (isSubmitting) return;
    if (!nextOpen) {
      resetForm();
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanedSangh = sanghBranch.trim();
    const cleanedOrg = organizationName.trim() || cleanedSangh;
    if (!cleanedSangh) {
      setError('Sangh Branch Key (X-Tenant-Id) is required (e.g. Lumbini Truck Sthaniya).');
      return;
    }
    if (!/^[\x00-\xff]+$/u.test(cleanedSangh)) {
      setError('Sangh Branch Key (X-Tenant-Id) must use ASCII characters (e.g. "Lumbini Truck Sthaniya"); enter नेपाली नाम in Organization Display Name.');
      return;
    }
    if ((adminEmail.trim() && !adminPassword.trim()) || (!adminEmail.trim() && adminPassword.trim())) {
      setError('Provide both admin email and password, or leave both blank.');
      return;
    }
    if (phoneInlineError) {
      setError(phoneInlineError);
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      const created = await onboardSanghTenant({
        sanghBranch: cleanedSangh,
        organizationName: cleanedOrg,
        panNumber,
        registrationNumber,
        address,
        contactPerson,
        phoneNumber,
        initialBranchName,
        initialBranchCode,
        seedDefaultPolicies,
        adminName,
        adminEmail,
        adminPassword,
      });
      setResult(created);
      if (onOnboarded) {
        await onOnboarded(created);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to onboard Sangh tenant.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const previewSlug = sanghBranch.trim() ? slugifyTenantId(sanghBranch) : '';

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" showCloseButton={!isSubmitting}>
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FFF6F0] text-[#EA5A29]">
              <Building2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <DialogTitle>Onboard Sangh Tenant</DialogTitle>
              <DialogDescription>
                Provision a new transport Sangh tenant with X-Tenant-Id scoping, initial counter branch, RBAC policies, and optional admin account.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {result ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
              <p className="font-semibold">
                Sangh &ldquo;{result.sanghBranch}&rdquo; provisioned (RBAC slug: <code className="font-mono">{result.tenantSlug}</code>).
              </p>
              <p className="mt-1 text-emerald-800">
                Active platform X-Tenant-Id context has been switched to this Sangh.
              </p>
            </div>

            <div className="space-y-2">
              {result.steps.map((step) => (
                <div
                  key={step.key}
                  className="flex items-start justify-between gap-3 rounded-lg border border-border px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    {step.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <CircleAlert className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                    )}
                    <span className="font-medium text-foreground">{step.label}</span>
                  </div>
                  {step.detail ? (
                    <span className="truncate text-muted-foreground">{step.detail}</span>
                  ) : null}
                </div>
              ))}
            </div>

            <DialogFooter>
              <Button
                type="button"
                className="bg-[#EA5A29] text-white hover:bg-[#CE4522]"
                onClick={() => handleClose(false)}
              >
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
            {error ? (
              <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                {error}
              </p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onboard-org-name">Organization Display Name (नेपाली / English) *</Label>
                <Input
                  id="onboard-org-name"
                  value={organizationName}
                  onChange={(event) => {
                    setOrganizationName(event.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="जस्तै: लुम्बिनी ट्रक यातायात व्यवसायी संघ"
                  required
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onboard-sangh-branch">Sangh Branch Key (X-Tenant-Id, ASCII) *</Label>
                <Input
                  id="onboard-sangh-branch"
                  value={sanghBranch}
                  onChange={(event) => {
                    setSanghBranch(event.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="e.g. Lumbini Truck Sthaniya"
                  required
                />
                {previewSlug ? (
                  <p className="text-[11px] text-muted-foreground">
                    RBAC tenant slug: <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">{previewSlug}</code>
                  </p>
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
                  placeholder="e.g. REG-2083-01"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onboard-contact">Contact Person</Label>
                <Input
                  id="onboard-contact"
                  value={contactPerson}
                  onChange={(event) => setContactPerson(event.target.value)}
                  placeholder="President / Admin name"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onboard-phone">Phone</Label>
                <Input
                  id="onboard-phone"
                  type="tel"
                  inputMode="numeric"
                  maxLength={PHONE_NUMBER_MAX_LENGTH}
                  pattern="[0-9]{10}"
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

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="onboard-address">Office Address</Label>
                <Input
                  id="onboard-address"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="Butwal, Rupandehi"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onboard-branch-name">Initial Counter Branch</Label>
                <Input
                  id="onboard-branch-name"
                  value={initialBranchName}
                  onChange={(event) => setInitialBranchName(event.target.value)}
                  placeholder="Main Counter"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onboard-branch-code">Branch Code</Label>
                <Input
                  id="onboard-branch-code"
                  value={initialBranchCode}
                  onChange={(event) => setInitialBranchCode(event.target.value)}
                  placeholder="1"
                />
              </div>
            </div>

            <div className="rounded-lg border border-border/80 bg-[#F7F8FB] p-3 space-y-3">
              <p className="text-xs font-semibold text-[#111215]">Optional Tenant Admin Account</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="onboard-admin-name" className="text-xs">Name</Label>
                  <Input
                    id="onboard-admin-name"
                    value={adminName}
                    onChange={(event) => setAdminName(event.target.value)}
                    placeholder="Admin Name"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="onboard-admin-email" className="text-xs">Email</Label>
                  <Input
                    id="onboard-admin-email"
                    type="email"
                    value={adminEmail}
                    onChange={(event) => setAdminEmail(event.target.value)}
                    placeholder="admin@lumbinitruck.com"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="onboard-admin-password" className="text-xs">Password</Label>
                  <Input
                    id="onboard-admin-password"
                    type="password"
                    value={adminPassword}
                    onChange={(event) => setAdminPassword(event.target.value)}
                    placeholder="Minimum 6 chars"
                  />
                </div>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <Checkbox
                checked={seedDefaultPolicies}
                onCheckedChange={(checked) => setSeedDefaultPolicies(checked === true)}
              />
              <span>Seed default RBAC permission policies for this Sangh automatically</span>
            </label>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleClose(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-[#EA5A29] text-white hover:bg-[#CE4522]"
                disabled={isSubmitting || Boolean(phoneInlineError)}
              >
                {isSubmitting ? 'Provisioning...' : 'Provision Sangh Tenant'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
