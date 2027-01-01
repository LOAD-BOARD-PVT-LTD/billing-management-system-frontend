'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { LoginTenantBranding } from '@/features/auth/api/login-tenant-branding';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';

export interface LoginHeaderProps {
  tenantBranding?: LoginTenantBranding | null;
  isResolvingTenant?: boolean;
}

export function LoginHeader({
  tenantBranding = null,
  isResolvingTenant = false,
}: LoginHeaderProps) {
  const reduceMotion = useReducedMotion();
  const [displayedBranding, setDisplayedBranding] = useState(tenantBranding);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDisplayedBranding(tenantBranding), 400);
    return () => window.clearTimeout(timeout);
  }, [tenantBranding]);

  const organizationName = displayedBranding?.name ?? '';

  return (
    <motion.div
      className="space-y-2"
      initial={reduceMotion ? undefined : { opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduceMotion ? undefined : { duration: 0.4, ease: 'easeOut', delay: 0.1 }}
    >
      <div className="absolute left-0 right-0 top-0 h-[3px] bg-gradient-to-r from-primary via-primary-hover to-primary" />

      <div className="flex h-[112px] w-full flex-col items-center justify-center overflow-hidden text-center">
        <AnimatePresence mode="wait" initial={false}>
          {displayedBranding ? (
            <motion.div
              key={`tenant:${organizationName}:${displayedBranding.logoUrl ?? ''}`}
              className="flex flex-col items-center justify-center gap-1.5 text-center"
              initial={reduceMotion ? undefined : { opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: -4, scale: 0.98 }}
              transition={reduceMotion ? undefined : { duration: 0.25, ease: 'easeOut' }}
            >
              <TenantLogoAvatar
                logoUrl={displayedBranding.logoUrl}
                name={organizationName}
                size="lg"
                tone="light"
                className="h-12 w-12 rounded-xl shadow-sm"
              />
              <h2
                className="text-base font-bold leading-tight tracking-tight text-primary break-words text-balance"
                title={organizationName}
              >
                {organizationName}
              </h2>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0 text-[10px] font-semibold tracking-wide text-foreground ring-1 ring-primary/20">
                सदस्यता बिलिङ प्रणाली
              </span>
            </motion.div>
          ) : isResolvingTenant ? (
            <motion.div
              key="tenant:resolving"
              className="flex items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs text-muted-foreground"
              initial={reduceMotion ? undefined : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
              role="status"
              aria-live="polite"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
              <span>Checking organization...</span>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <div className="space-y-1.5 text-center">
        <p className="text-[15px] text-muted-foreground leading-relaxed">
          Sign in to continue to your account
        </p>
      </div>
    </motion.div>
  );
}
