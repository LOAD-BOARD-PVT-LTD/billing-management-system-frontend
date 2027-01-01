'use client';

import { motion } from 'framer-motion';

import type { LoginTenantBranding } from '@/features/auth/api/login-tenant-branding';
import { getNepaliDateParts } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { toNepaliDigits } from '@/utils/numbers';

export interface LoginFooterProps {
  tenantBranding?: LoginTenantBranding | null;
}

export function LoginFooter({ tenantBranding = null }: LoginFooterProps) {
  if (!tenantBranding) {
    return null;
  }

  const currentYear = toNepaliDigits(getNepaliDateParts(new Date()).year);

  return (
    <motion.div
      className="min-w-0 w-full text-center"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.2, duration: 0.35 }}
    >
      <p className="truncate text-xs font-medium text-muted-foreground" title={tenantBranding.name}>
        © {currentYear} {tenantBranding.name}
      </p>
    </motion.div>
  );
}
