'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  Activity,
} from 'lucide-react';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/auth-context';
import { usePermissions } from '@/features/permissions';
import { LodbodBrandLogo } from '@/features/platform/components/LodbodBrandLogo';
import { PlatformTruckArtScene } from '@/features/platform/components/PlatformTruckArtScene';
import { canAccessPlatformControlPlane } from '@/features/platform/utils/platform-access';
import { Role } from '@/types/auth';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

export function PlatformAdminLoginPage() {
  const { login, logout, user, isAuthenticated, isLoading, authReady } = useAuth();
  const { permissions } = usePermissions();
  const router = useRouter();
  const reduceMotion = useReducedMotion();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; general?: string }>({});

  const hasPlatformAccess = canAccessPlatformControlPlane(user, permissions);
  const isResolvingPlatformAccess = Boolean(
    authReady
    && !isLoading
    && isAuthenticated
    && user?.role !== Role.SuperAdmin
    && !permissions.loaded,
  );
  const isUnauthorizedSession = Boolean(
    authReady
    && !isLoading
    && isAuthenticated
    && permissions.loaded
    && !hasPlatformAccess,
  );

  useEffect(() => {
    if (authReady && !isLoading && isAuthenticated && hasPlatformAccess) {
      router.replace('/platform/dashboard');
    }
  }, [authReady, hasPlatformAccess, isAuthenticated, isLoading, router]);

  if ((!authReady && isLoading) || isResolvingPlatformAccess) {
    return (
      <LoadingSpinner
        fullScreen
        size="lg"
        label="Platform Control Plane"
        description="Verifying SuperAdmin tenant permissions..."
      />
    );
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    setCapsLockOn(event.getModifierState('CapsLock'));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedEmail = email.trim();
    const nextErrors: { email?: string; password?: string } = {};

    if (!trimmedEmail) {
      nextErrors.email = 'Administrator email is required.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail.toLowerCase())) {
      nextErrors.email = 'Enter a valid email address.';
    }

    if (!password.trim()) {
      nextErrors.password = 'Password is required.';
    } else if (password.length < 3) {
      nextErrors.password = 'Password must be at least 3 characters.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setIsSubmitting(true);

    try {
      const result = await login({ email: trimmedEmail, password });
      if (result.success) {
        if (result.user?.role === Role.SuperAdmin) {
          router.push('/platform/dashboard');
        }
      } else {
        setErrors({ general: result.error || 'Authentication failed. Check your credentials.' });
      }
    } catch {
      setErrors({ general: 'Could not reach the authentication server. Please try again.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="platform-lodbod-theme relative flex min-h-screen flex-col lg:flex-row">
      {/* Left dark Lodbod modern truck-art showcase */}
      <section
        aria-label="Lodbod Super Admin Platform Overview"
        className="relative flex flex-col justify-between overflow-hidden bg-[#0B0B0D] px-6 py-8 text-white sm:px-10 lg:w-[54%] lg:px-12 lg:py-10"
      >
        <div className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-[#EA5A29]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-0 h-80 w-80 rounded-full bg-[#F78254]/12 blur-3xl" />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <LodbodBrandLogo variant="dark" subtitle="Super Admin Control Plane" />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EA5A29]/40 bg-[#EA5A29]/15 px-3 py-1 text-[10px] font-semibold uppercase tracking-widest text-orange-200">
            <span className="h-1.5 w-1.5 rounded-full bg-[#EA5A29]" />
            v1 SaaS Platform
          </span>
        </div>

        <motion.div
          className="relative z-10 my-8 space-y-6"
          initial={reduceMotion ? undefined : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduceMotion ? undefined : { duration: 0.45 }}
        >
          <div className="max-w-xl space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#EA5A29]">
              Logistics &amp; Transport Billing Network
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Command every <span className="text-[#EA5A29]">Sangh</span>, fleet &amp; branch from one hub.
            </h1>
            <p className="text-sm leading-relaxed text-neutral-300">
              Centralized multi-tenant governance for नारायणी यातायात व्यवसायी संघ, लुम्बिनी ट्रक यातायात व्यवसायी संघ, and connected Sthaniyas via X-Tenant-Id isolation, RBAC orchestration, and live audit telemetry.
            </p>
          </div>

          <PlatformTruckArtScene variant="hero" />

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
              <Building2 className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-white">Multi-Tenant Control</p>
              <p className="mt-0.5 text-[11px] text-neutral-400">Organizations &amp; branch isolation</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
              <ShieldCheck className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-white">RBAC Policy Engine</p>
              <p className="mt-0.5 text-[11px] text-neutral-400">Granular PermissionResource matrix</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
              <Activity className="h-4 w-4 text-[#EA5A29]" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-white">Live Audit Stream</p>
              <p className="mt-0.5 text-[11px] text-neutral-400">Real-time operator &amp; billing trail</p>
            </div>
          </div>
        </motion.div>

        <p className="relative z-10 text-xs text-neutral-500">
          LODBOD Freight &amp; Transport SaaS Infrastructure
        </p>
      </section>

      {/* Right clean Lodbod auth form panel */}
      <section
        aria-label="Super Admin Sign In"
        className="flex flex-1 items-center justify-center bg-[#F7F8FB] px-4 py-10 sm:px-8 lg:w-[46%]"
      >
        <motion.div
          className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_18px_48px_rgba(17,18,21,0.08)]"
          initial={reduceMotion ? undefined : { opacity: 0, y: 14, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={reduceMotion ? undefined : { duration: 0.4 }}
        >
          <div className="border-b border-[#E5E7EB] bg-[#FFF6F0]/65 px-6 py-6 sm:px-8">
            <div className="flex items-center justify-between gap-2">
              <LodbodBrandLogo variant="light" />
              <span className="rounded-md bg-[#111215] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                Super Admin
              </span>
            </div>
            <h2 className="mt-4 text-xl font-bold tracking-tight text-[#111215]">
              {isUnauthorizedSession ? 'Platform Access Restricted' : 'Platform Admin Sign In'}
            </h2>
            <p className="mt-1 text-xs text-neutral-600">
              {isUnauthorizedSession
                ? 'Your current session does not hold SuperAdmin or platform management privileges.'
                : 'Sign in with an authorized SuperAdmin account to manage Sangh tenants, branches, and policies.'}
            </p>
          </div>

          {isUnauthorizedSession ? (
            <div className="space-y-4 px-6 py-6 sm:px-8">
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#EA5A29]/30 bg-[#FFF6F0] px-3.5 py-3 text-xs text-[#111215]"
              >
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#EA5A29]" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Signed in as {user?.email || 'Authenticated user'} ({user?.role || 'User'})
                  </p>
                  <p className="text-neutral-600">
                    SuperAdmin (<code className="rounded bg-white px-1 py-0.5 font-mono text-[10px]">PermissionResource / SettingResource MANAGE</code>) is required for platform-wide tenant management.
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  className="flex-1 bg-[#EA5A29] text-white hover:bg-[#CE4522]"
                  onClick={() => router.push('/dashboard')}
                >
                  Open Tenant Billing
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1 border-[#D9DCE3]"
                  onClick={() => void Promise.resolve(logout())}
                >
                  Sign Out &amp; Switch Account
                </Button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(event) => void handleSubmit(event)}
              className="space-y-4 px-6 py-6 sm:px-8"
              aria-busy={isSubmitting}
              aria-live="polite"
              noValidate
            >
            {errors.general ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errors.general}</span>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="platform-admin-email" className="text-xs font-semibold text-[#111215]">
                Administrator Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
                <Input
                  id="platform-admin-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="superadmin@lodbod.com"
                  value={email}
                  disabled={isSubmitting}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (errors.email || errors.general) {
                      setErrors((prev) => ({ ...prev, email: undefined, general: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(errors.email)}
                  className="h-10 border-[#D9DCE3] pl-9 text-sm focus-visible:border-[#EA5A29] focus-visible:ring-[#EA5A29]/25"
                />
              </div>
              {errors.email ? (
                <p className="text-xs text-red-600">{errors.email}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="platform-admin-password" className="text-xs font-semibold text-[#111215]">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
                <Input
                  id="platform-admin-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  disabled={isSubmitting}
                  onKeyDown={handleKeyDown}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (errors.password || errors.general) {
                      setErrors((prev) => ({ ...prev, password: undefined, general: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(errors.password)}
                  className="h-10 border-[#D9DCE3] pl-9 pr-10 text-sm focus-visible:border-[#EA5A29] focus-visible:ring-[#EA5A29]/25"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-500 hover:text-[#111215]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
              {capsLockOn ? (
                <p className="text-[11px] font-medium text-[#EA5A29]">Caps Lock is active</p>
              ) : null}
              {errors.password ? (
                <p className="text-xs text-red-600">{errors.password}</p>
              ) : null}
            </div>

            <Button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 h-10 w-full gap-2 bg-[#EA5A29] text-sm font-semibold text-white shadow-sm hover:bg-[#CE4522] active:bg-[#B83A1A]"
            >
              <span>{isSubmitting ? 'Signing in...' : 'Sign in to Platform'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            </form>
          )}

          <div className="flex items-center justify-between border-t border-[#E5E7EB] bg-[#FAFAFB] px-6 py-3.5 text-xs sm:px-8">
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 font-medium text-neutral-600 transition-colors hover:text-[#EA5A29]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Tenant Billing Login
            </Link>
            <span className="font-mono text-[10px] text-neutral-400">LODBOD · CONTROL</span>
          </div>
        </motion.div>
      </section>
    </div>
  );
}
