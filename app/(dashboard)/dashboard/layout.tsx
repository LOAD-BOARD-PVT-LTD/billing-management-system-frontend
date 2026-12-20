import type { ReactNode } from 'react';
import { dehydrate } from '@tanstack/react-query';

import { DashboardShell } from '@/app/(dashboard)/dashboard/DashboardShell';
import {
  createServerQueryClient,
  getServerBootstrap,
  getServerSessionContext,
} from '@/lib/api/server-fetch';
import { DashboardProviders } from '@/provider/app-providers';

export const dynamic = 'force-dynamic';

export default async function DashboardRouteLayout({ children }: { children: ReactNode }) {
  const session = await getServerSessionContext();
  const bootstrap = session ? await getServerBootstrap() : null;
  const queryClient = createServerQueryClient(session, bootstrap);

  return (
    <DashboardProviders
      initialUser={session?.user ?? null}
      initialBootstrap={bootstrap}
      dehydratedState={dehydrate(queryClient)}
    >
      <DashboardShell mainEnterClassName="animate-dash-enter motion-reduce:animate-none">
        {children}
      </DashboardShell>
    </DashboardProviders>
  );
}
