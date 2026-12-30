'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { Eye, EyeOff, ShieldCheck, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import { normalizePhoneInput, sanitizePhoneNumberInput } from '@/lib/validation/phone';
import type {
  PermissionCatalogResource,
  RolePermissionPolicy,
  UserPermissionResolution,
} from '@/features/permissions/types/permission.types';
import { Role } from '@/types/auth';
import { userFormSchema, userUpdateSchema } from '../schemas/user.schema';
import { DUPLICATE_USER_EMAIL_ERROR } from '../services/users.service';
import type {
  UserFields,
  UserPermissionPolicyUpdate,
  UserRecord,
  UserUpdateFields,
} from '../types/user.types';
import {
  buildPolicyInputFromAccessDraft,
  buildUserOverrideInputFromAccessDraft,
  extractUserAccessPermissionsDraft,
  findRolePermissionPolicy,
  UserPermissionConfigPanel,
  type UserAccessPermissionsDraft,
} from './UserPermissionConfigPanel';
import { t } from '@/utils/translations';

type UserFormValues = UserFields & { confirmPassword: string };
type UserFormField = keyof UserFormValues;
type UserFormErrors = Partial<Record<UserFormField, string>>;
type UserFormTab = 'profile' | 'access';

const EMPTY_USER: UserFormValues = {
  name: '',
  email: '',
  phone: '',
  password: '',
  confirmPassword: '',
  role: Role.User,
  branchId: '',
  status: 'Active',
};

export function clearUserFormFieldError(
  current: UserFormErrors,
  key: UserFormField,
): UserFormErrors {
  if (!(key in current)) return current;
  const next = { ...current };
  delete next[key];
  return next;
}

export function getUserFormErrorMessages(errors: UserFormErrors): string[] {
  return Object.values(errors).filter((message): message is string => Boolean(message));
}

export function buildInitialUserFormValues(user?: UserRecord): UserFormValues {
  if (!user) return EMPTY_USER;
  const normalizedRole = user.role.trim().toLowerCase();
  const knownRole = [Role.SuperAdmin, Role.Admin, Role.User, Role.Operator, Role.Cashier].find(
    (role) => role.toLowerCase() === normalizedRole,
  );
  return {
    ...EMPTY_USER,
    name: user.name,
    email: user.email,
    phone: user.phone?.trim() ?? '',
    role: knownRole ?? (user.role as UserFields['role']),
    branchId: user.branchId ? String(user.branchId) : '',
    status: user.status?.toLowerCase() === 'inactive' ? 'Inactive' : 'Active',
  };
}

function errorsFromIssues(issues: Array<{ path: PropertyKey[]; message: string }>): UserFormErrors {
  return issues.reduce<UserFormErrors>((errors, issue) => {
    const field = issue.path[0];
    if (typeof field === 'string' && field in EMPTY_USER && !errors[field as UserFormField]) {
      errors[field as UserFormField] = issue.message;
    }
    return errors;
  }, {});
}

const EMPTY_POLICIES: readonly RolePermissionPolicy[] = [];

export function UserForm({
  user,
  existingUsers = [],
  isSaving,
  branches,
  isLoadingBranches,
  branchesError,
  tenantId = 'default',
  permissionPolicies = EMPTY_POLICIES,
  userPermissionResolution = null,
  isLoadingPermissions = false,
  isResettingPermissions = false,
  permissionsError = null,
  canManagePermissions = true,
  defaultTab = 'profile',
  onRoleChange,
  onResetPermissions,
  onSubmit,
  onUpdate,
  onCancel,
}: {
  user?: UserRecord;
  existingUsers?: readonly Pick<UserRecord, 'id' | 'email'>[];
  isSaving: boolean;
  branches: BranchRecord[];
  isLoadingBranches: boolean;
  branchesError: string | null;
  tenantId?: string;
  permissionCatalog?: readonly PermissionCatalogResource[];
  permissionPolicies?: readonly RolePermissionPolicy[];
  userPermissionResolution?: UserPermissionResolution | null;
  isLoadingPermissions?: boolean;
  isResettingPermissions?: boolean;
  permissionsError?: string | null;
  canManagePermissions?: boolean;
  defaultTab?: UserFormTab;
  onRoleChange?: (role: string) => void;
  onResetPermissions?: () => Promise<void> | void;
  onSubmit: (fields: UserFields, permissionUpdate?: UserPermissionPolicyUpdate) => Promise<void>;
  onUpdate?: (fields: UserUpdateFields, permissionUpdate?: UserPermissionPolicyUpdate) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<UserFormValues>(() => buildInitialUserFormValues(user));
  const [errors, setErrors] = useState<UserFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [activeTab, setActiveTab] = useState<UserFormTab>(defaultTab === 'access' ? 'access' : 'profile');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [accessDraftOverride, setAccessDraftOverride] = useState<{
    role: string;
    draft: UserAccessPermissionsDraft;
  } | null>(null);

  const availableBranches = branches.filter((branch) => (
    branch.status === 'ACTIVE' || String(branch.id) === String(user?.branchId ?? '')
  ));

  const roleOptions = useMemo(() => {
    const base = [
      { value: Role.Admin as string, label: t('roles.admin') },
      { value: Role.User as string, label: t('roles.operator') },
    ];
    if (form.role && !base.some((option) => option.value === form.role)) {
      return [...base, { value: form.role, label: form.role }];
    }
    return base;
  }, [form.role]);

  const selectedRoleLabel = useMemo(
    () => roleOptions.find((option) => option.value === form.role)?.label ?? form.role,
    [form.role, roleOptions],
  );

  const activeExistingPolicy = useMemo(
    () => findRolePermissionPolicy(permissionPolicies, form.role, tenantId),
    [form.role, permissionPolicies, tenantId],
  );

  const baselinePolicyForUser = useMemo(
    () => userPermissionResolution?.rolePolicy ?? activeExistingPolicy,
    [activeExistingPolicy, userPermissionResolution?.rolePolicy],
  );

  const effectivePolicyForUser = useMemo(() => {
    const sameRoleSelected = !userPermissionResolution
      || userPermissionResolution.role.trim().toLowerCase() === form.role.trim().toLowerCase();
    if (sameRoleSelected && userPermissionResolution?.effectivePolicy) {
      return userPermissionResolution.effectivePolicy;
    }
    return baselinePolicyForUser;
  }, [baselinePolicyForUser, form.role, userPermissionResolution]);

  const resolvedFallbackBranchId = form.branchId || userPermissionResolution?.assignedBranchId || '';

  const accessDraft = useMemo(
    () => (
      accessDraftOverride && accessDraftOverride.role === form.role
        ? accessDraftOverride.draft
        : extractUserAccessPermissionsDraft(effectivePolicyForUser, resolvedFallbackBranchId)
    ),
    [accessDraftOverride, effectivePolicyForUser, form.role, resolvedFallbackBranchId],
  );

  const activeAccessCount =
    (accessDraft.invoiceRepair.read ? 1 : 0)
    + (accessDraft.vehicleChange.confirmNumberChange ? 1 : 0);

  const normalizedEmail = form.email.trim().toLowerCase();
  const duplicateEmailUser = useMemo(() => {
    if (!normalizedEmail) return null;
    return existingUsers.find(
      (candidate) => candidate.id !== user?.id && candidate.email.trim().toLowerCase() === normalizedEmail,
    ) ?? null;
  }, [existingUsers, normalizedEmail, user?.id]);
  const duplicateEmailError = duplicateEmailUser ? DUPLICATE_USER_EMAIL_ERROR : null;

  const update = <K extends UserFormField>(key: K, value: UserFormValues[K]) => {
    const next = { ...form, [key]: value };
    setForm(next);
    setSubmitError(null);
    if (hasSubmitted) {
      const result = user ? userUpdateSchema.safeParse(next) : userFormSchema.safeParse(next);
      setErrors(errorsFromIssues(result.success ? [] : result.error.issues));
    } else {
      setErrors((current) => clearUserFormFieldError(current, key));
    }
  };

  const buildPermissionUpdate = (): UserPermissionPolicyUpdate | undefined => {
    if (!canManagePermissions || !accessDraft.dirty) return undefined;
    return {
      policyId: accessDraft.policyId ?? activeExistingPolicy?.id,
      input: buildPolicyInputFromAccessDraft(baselinePolicyForUser, accessDraft, {
        tenantId,
        role: form.role,
        fallbackBranchId: resolvedFallbackBranchId,
      }),
      userOverrideInput: buildUserOverrideInputFromAccessDraft(
        baselinePolicyForUser,
        userPermissionResolution?.userOverride ?? null,
        accessDraft,
        {
          assignedBranchId: resolvedFallbackBranchId,
          role: form.role,
        },
      ),
    };
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setHasSubmitted(true);
    setSubmitError(null);
    try {
      const permissionUpdate = buildPermissionUpdate();
      if (user) {
        const result = userUpdateSchema.safeParse(form);
        const nextErrors = errorsFromIssues(result.success ? [] : result.error.issues);
        if (duplicateEmailError && !nextErrors.email) {
          nextErrors.email = duplicateEmailError;
        }
        if (!result.success || duplicateEmailError) {
          setErrors(nextErrors);
          setActiveTab('profile');
          return;
        }
        if (!onUpdate) throw new Error('User update is not available.');
        await onUpdate({
          name: result.data.name,
          email: result.data.email,
          phone: normalizePhoneInput(result.data.phone ?? ''),
          ...(result.data.password ? { password: result.data.password } : {}),
          role: result.data.role,
          branchId: result.data.branchId,
          status: result.data.status,
        }, permissionUpdate);
      } else {
        const result = userFormSchema.safeParse(form);
        const nextErrors = errorsFromIssues(result.success ? [] : result.error.issues);
        if (duplicateEmailError && !nextErrors.email) {
          nextErrors.email = duplicateEmailError;
        }
        if (!result.success || duplicateEmailError) {
          setErrors(nextErrors);
          setActiveTab('profile');
          return;
        }
        await onSubmit({
          name: result.data.name,
          email: result.data.email,
          phone: normalizePhoneInput(result.data.phone ?? ''),
          password: result.data.password,
          role: result.data.role,
          branchId: result.data.branchId,
          status: result.data.status,
        }, permissionUpdate);
      }
    } catch (cause) {
      setSubmitError(cause instanceof Error ? cause.message : t(user ? 'users.updateFailed' : 'users.createFailed'));
    }
  };

  const fieldError = (field: UserFormField) => errors[field]
    ? <p id={`user-${field}-error`} className="text-xs text-destructive">{errors[field]}</p>
    : null;
  const errorMessages = getUserFormErrorMessages(errors);
  const canSubmit = !isSaving && !isLoadingBranches && !branchesError && availableBranches.length > 0;

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
        <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value === 'access' ? 'access' : 'profile')}>
          <TabsList className="h-auto w-full justify-start gap-1 rounded-none border-b border-border bg-transparent p-0">
            <TabsTrigger value="profile" className="gap-2 rounded-b-none px-4 py-2.5 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none">
              <UserRound className="h-4 w-4" aria-hidden="true" />{t('users.tabs.profile')}
            </TabsTrigger>
            <TabsTrigger value="access" className="gap-2 rounded-b-none px-4 py-2.5 data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{t('users.tabs.access')}</span>
              {activeAccessCount > 0 ? (
                <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold text-primary">
                  {activeAccessCount}
                </span>
              ) : null}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="profile" className="mt-4 rounded-xl border border-border/80 bg-card p-4 sm:p-5">
            <div className="mb-5 border-b border-border/70 pb-4">
              <h2 className="text-sm font-semibold">{t('users.profilePanelTitle')}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {t('users.profilePanelDesc')}
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="user-email">{t('users.fields.email')}</Label>
                <Input
                  id="user-email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  value={form.email}
                  aria-invalid={Boolean(errors.email || duplicateEmailError)}
                  aria-describedby={errors.email || duplicateEmailError ? 'user-email-error' : undefined}
                  onChange={(event) => update('email', event.target.value)}
                />
                {errors.email
                  ? fieldError('email')
                  : duplicateEmailError
                    ? <p id="user-email-error" role="alert" className="text-xs text-destructive">{duplicateEmailError}</p>
                    : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="user-name">{t('users.fields.name')}</Label>
                <Input
                  id="user-name"
                  autoComplete="name"
                  maxLength={100}
                  value={form.name}
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? 'user-name-error' : undefined}
                  onChange={(event) => update('name', event.target.value)}
                />
                {fieldError('name')}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="user-phone">फोन नम्बर (ऐच्छिक)</Label>
                <Input
                  id="user-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={form.phone ?? ''}
                  placeholder="9841234567"
                  aria-invalid={Boolean(errors.phone)}
                  aria-describedby={errors.phone ? 'user-phone-error' : undefined}
                  onChange={(event) => update('phone', sanitizePhoneNumberInput(event.target.value))}
                />
                {fieldError('phone')}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="user-password">{user ? t('users.newPassword') : t('users.fields.password')}</Label>
                <div className="relative">
                  <Input
                    id="user-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={user && !form.password ? undefined : 8}
                    maxLength={128}
                    placeholder={user ? t('users.passwordUnchanged') : undefined}
                    value={form.password}
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={errors.password ? 'user-password-error' : 'user-password-hint'}
                    onChange={(event) => update('password', event.target.value)}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                    aria-label={t(showPassword ? 'auth.hidePassword' : 'auth.showPassword')}
                    aria-pressed={showPassword}
                  >
                    {showPassword
                      ? <EyeOff className="h-4 w-4" aria-hidden="true" />
                      : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
                {errors.password ? fieldError('password') : <p id="user-password-hint" className="text-xs text-muted-foreground">{user ? t('users.passwordUpdateHint') : t('users.passwordHint')}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="user-confirm-password">पासवर्ड पुष्टि</Label>
                <div className="relative">
                  <Input
                    id="user-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    maxLength={128}
                    value={form.confirmPassword}
                    aria-invalid={Boolean(errors.confirmPassword)}
                    aria-describedby={errors.confirmPassword ? 'user-confirmPassword-error' : undefined}
                    onChange={(event) => update('confirmPassword', event.target.value)}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((visible) => !visible)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                    aria-label={t(showConfirmPassword ? 'auth.hidePassword' : 'auth.showPassword')}
                    aria-pressed={showConfirmPassword}
                  >
                    {showConfirmPassword
                      ? <EyeOff className="h-4 w-4" aria-hidden="true" />
                      : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
                {fieldError('confirmPassword')}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="user-role">{t('users.fields.role')}</Label>
                <Select
                  value={form.role}
                  onValueChange={(value) => {
                    const role = roleOptions.find((option) => option.value === value);
                    if (role) {
                      update('role', role.value);
                      onRoleChange?.(role.value);
                    }
                  }}
                >
                  <SelectTrigger id="user-role" aria-invalid={Boolean(errors.role)} aria-describedby={errors.role ? 'user-role-error' : undefined}>
                    <SelectValue placeholder="भूमिका छान्नुहोस्" />
                  </SelectTrigger>
                  <SelectContent>
                    {roleOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                {fieldError('role')}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="user-branch">{t('users.fields.branch')}</Label>
                <Select value={form.branchId} onValueChange={(value) => update('branchId', value)} disabled={isLoadingBranches || availableBranches.length === 0}>
                  <SelectTrigger id="user-branch" aria-invalid={Boolean(errors.branchId)} aria-describedby={errors.branchId ? 'user-branchId-error' : 'user-branch-hint'}>
                    <SelectValue placeholder={isLoadingBranches ? 'शाखा लोड हुँदैछ...' : t('users.selectBranch')} />
                  </SelectTrigger>
                  <SelectContent>
                    {availableBranches.map((branch) => (
                      <SelectItem key={String(branch.id)} value={String(branch.id)}>{branch.name} ({branch.code})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldError('branchId')}
                <p id="user-branch-hint" className="text-xs text-muted-foreground">{t('users.branchHint')}</p>
                {branchesError ? <p role="alert" className="text-xs text-destructive">{branchesError}</p> : null}
                {!isLoadingBranches && !branchesError && availableBranches.length === 0
                  ? <p role="alert" className="text-xs text-destructive">{t('users.noBranches')}</p>
                  : null}
              </div>

              <label htmlFor="user-status" className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2.5 sm:col-span-2">
                <Checkbox
                  id="user-status"
                  checked={form.status === 'Active'}
                  onCheckedChange={(checked) => update('status', checked === true ? 'Active' : 'Inactive')}
                />
                <span className="text-sm font-medium">{t('users.fields.isActive')}</span>
              </label>
            </div>
          </TabsContent>

          <TabsContent value="access" className="mt-4">
            <UserPermissionConfigPanel
              tenantId={tenantId}
              selectedRole={form.role}
              selectedRoleLabel={selectedRoleLabel}
              fallbackBranchId={resolvedFallbackBranchId}
              branches={availableBranches}
              existingPolicy={effectivePolicyForUser}
              targetUser={user ? { id: user.id, name: user.name, email: user.email } : undefined}
              hasUserOverride={userPermissionResolution?.hasUserOverride}
              isResettingPermissions={isResettingPermissions}
              onResetToRoleDefault={onResetPermissions
                ? () => {
                    setAccessDraftOverride(null);
                    void onResetPermissions();
                  }
                : undefined}
              isLoadingPermissions={isLoadingPermissions}
              permissionsError={permissionsError}
              canManagePermissions={canManagePermissions}
              draft={accessDraft}
              onChangeDraft={(nextDraft) => {
                setAccessDraftOverride({ role: form.role, draft: nextDraft });
              }}
            />
          </TabsContent>
        </Tabs>

        {errorMessages.length > 0 && (
          <div role="alert" aria-live="polite" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            <p className="font-medium">{t('users.validation.createBlockedTitle')}</p>
            <ul className="mt-1 list-inside list-disc space-y-0.5">
              {errorMessages.map((message) => <li key={message}>{message}</li>)}
            </ul>
          </div>
        )}
        {submitError && (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {submitError}
          </p>
        )}
      </div>

      <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-border px-5 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="text-xs text-muted-foreground">
          {branchesError ? <p>{t('users.branchLoadFailed')}</p> : null}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={isSaving}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={isSaving} disabled={!canSubmit}>
            {t(user ? 'users.update' : 'users.create')}
          </Button>
        </div>
      </div>
    </form>
  );
}
