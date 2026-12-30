'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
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

const Platform3DFreightScene = dynamic(
  () => import('@/features/platform/components/Platform3DFreightScene').then((mod) => mod.Platform3DFreightScene),
  {
    ssr: false,
    loading: () => <PlatformTruckArtScene variant="banner" />,
  },
);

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
    <div className="platform-lodbod-theme flex min-h-screen items-center justify-center bg-gradient-to-br from-[#E4E9F0] via-[#EEF2F6] to-[#DDE4ED] p-4 sm:p-6 lg:p-10">
      <motion.div
        className="grid w-full max-w-[1060px] overflow-hidden rounded-[28px] bg-white shadow-[0_32px_90px_-24px_rgba(15,23,42,0.28)] ring-1 ring-slate-900/[0.06] lg:min-h-[630px] lg:grid-cols-[49%_51%]"
        initial={reduceMotion ? undefined : { opacity: 0, y: 18, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={reduceMotion ? undefined : { duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      >
        {/* Left obsidian 3D fleet showcase panel */}
        <section
          aria-label="Lodbod Super Admin Platform Overview"
          className="relative flex flex-col justify-between overflow-hidden bg-[#0B0C10] px-7 py-8 text-white sm:px-9 sm:py-9"
        >
          <Image
            src="/images/platform-login-hero.png"
            alt=""
            aria-hidden="true"
            fill
            unoptimized
            sizes="(min-width: 1024px) 520px, 100vw"
            className="pointer-events-none object-cover opacity-20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#0B0C10]/92 via-[#0B0C10]/82 to-[#140E0C]/90"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#EA5A29]/18 blur-3xl"
          />

          <div className="relative z-10 flex items-center justify-between gap-3">
            <LodbodBrandLogo variant="dark" />
          </div>

          <div className="relative z-10 my-4">
            <Platform3DFreightScene />
          </div>

          <div className="relative z-10 space-y-3">
            <h1 className="text-[26px] font-bold leading-[1.2] tracking-tight text-white sm:text-[28px]">
              Streamline your <span className="text-[#EA5A29]">freight billing</span> network today.
            </h1>
            <p className="max-w-sm text-[13px] leading-relaxed text-neutral-300/90">
              Unified multi-tenant governance for every Sangh, branch, and billing counter.
            </p>
            <p className="pt-2 text-[11px] text-neutral-500">
              © 2026 LODBOD Infrastructure · Super Admin Control Plane
            </p>
          </div>
        </section>

        {/* Right pure white auth panel */}
        <section
          aria-label="Super Admin Sign In"
          className="flex flex-col justify-center bg-white px-7 py-10 sm:px-12 lg:px-14"
        >
          <div className="mx-auto w-full max-w-[360px]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#EA5A29]">
              Super Admin Control Plane
            </p>
            <h2 className="mt-2 text-[26px] font-bold tracking-tight text-[#111215]">
              {isUnauthorizedSession ? 'Platform Access Restricted' : 'Welcome back'}
            </h2>
            <p className="mt-1.5 text-sm text-neutral-500">
              {isUnauthorizedSession
                ? 'Your current session does not hold SuperAdmin privileges.'
                : 'Enter your credentials to access your platform account.'}
            </p>

            {isUnauthorizedSession ? (
              <div className="mt-7 space-y-4">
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
                <div className="flex flex-col gap-2.5">
                  <Button
                    type="button"
                    className="h-11 w-full rounded-xl bg-[#EA5A29] font-semibold text-white shadow-[0_10px_24px_-8px_rgba(234,90,41,0.55)] hover:bg-[#CE4522]"
                    onClick={() => router.push('/dashboard')}
                  >
                    Open Tenant Billing
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full rounded-xl border-slate-200"
                    onClick={() => void Promise.resolve(logout())}
                  >
                    Sign Out &amp; Switch Account
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={(event) => void handleSubmit(event)}
                className="mt-7 space-y-4"
                aria-busy={isSubmitting}
                aria-live="polite"
                noValidate
              >
                {errors.general ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{errors.general}</span>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <label htmlFor="platform-admin-email" className="text-xs font-medium text-[#111215]">
                    Administrator Email
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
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
                      className="h-11 rounded-xl border-slate-200 bg-slate-50/50 pl-10 text-sm transition-colors focus-visible:border-[#EA5A29] focus-visible:bg-white focus-visible:ring-[#EA5A29]/20"
                    />
                  </div>
                  {errors.email ? (
                    <p className="text-xs text-red-600">{errors.email}</p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="platform-admin-password" className="text-xs font-medium text-[#111215]">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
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
                      className="h-11 rounded-xl border-slate-200 bg-slate-50/50 pl-10 pr-10 text-sm transition-colors focus-visible:border-[#EA5A29] focus-visible:bg-white focus-visible:ring-[#EA5A29]/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#111215]"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  </div>
                  {capsLockOn ? (
                    <p className="inline-flex items-center gap-1.5 rounded-full border border-[#EA5A29]/30 bg-[#FFF6F0] px-2.5 py-0.5 text-[11px] font-medium text-[#CE4522]">
                      Caps Lock is active
                    </p>
                  ) : null}
                  {errors.password ? (
                    <p className="text-xs text-red-600">{errors.password}</p>
                  ) : null}
                </div>

                <Button
                  type="submit"
                  loading={isSubmitting}
                  disabled={isSubmitting}
                  className="mt-2 h-11 w-full gap-2 rounded-xl bg-[#EA5A29] text-sm font-semibold text-white shadow-[0_10px_24px_-8px_rgba(234,90,41,0.55)] transition-all hover:bg-[#CE4522] hover:shadow-[0_14px_28px_-8px_rgba(234,90,41,0.6)] active:bg-[#B83A1A]"
                >
                  <span>{isSubmitting ? 'Signing in...' : 'Sign in'}</span>
                  {!isSubmitting ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : null}
                </Button>
              </form>
            )}

            <p className="mt-6 text-center text-xs text-neutral-500">
              Looking for tenant counter?{' '}
              <Link
                href="/login"
                className="font-semibold text-[#EA5A29] transition-colors hover:text-[#CE4522]"
              >
                Tenant Billing Login
              </Link>
            </p>

            <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-[11px] leading-relaxed text-neutral-400">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>Protected by RS512 JWT authentication and tenant-scoped RBAC policies.</span>
            </p>
          </div>
        </section>
      </motion.div>
    </div>
  );
}
