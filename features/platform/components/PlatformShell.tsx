'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { useAuth } from '@/contexts/auth-context';
import { RoutePermissionGuard } from '@/features/permissions';
import { PlatformHeader } from '@/features/platform/components/PlatformHeader';
import { PlatformSidebar } from '@/features/platform/components/PlatformSidebar';
import { useTranslations } from '@/utils/translations';

export function PlatformShell({ children }: { children: ReactNode }) {
	const [collapsed, setCollapsed] = useState(false);
	const [mobileOpen, setMobileOpen] = useState(false);
	const { isAuthenticated, isLoading, authReady } = useAuth();
	const { t } = useTranslations();
	const router = useRouter();
	const pathname = usePathname();
	const isLoginRoute = pathname === '/platform/login';

	useEffect(() => {
		if (isLoginRoute || !authReady || isLoading) return;
		if (!isAuthenticated) {
			router.replace('/platform/login');
		}
	}, [authReady, isAuthenticated, isLoading, isLoginRoute, router]);

	if (isLoginRoute) {
		return (
			<div className="platform-lodbod-theme min-h-screen bg-[#F7F8FB] text-[#111215]">
				{children}
			</div>
		);
	}

	if (!authReady || isLoading || !isAuthenticated) {
		return (
			<div className="platform-lodbod-theme min-h-screen bg-[#F7F8FB] text-[#111215]">
				<LoadingSpinner
					fullScreen
					size="lg"
					label={t('system.loading')}
					description={t('system.loadingSubtitle')}
				/>
			</div>
		);
	}

	return (
		<div className="platform-lodbod-theme min-h-screen bg-[#F7F8FB] text-[#111215]">
			<div className="flex min-h-screen">
				<PlatformSidebar collapsed={collapsed} mobileOpen={mobileOpen} onToggleCollapsed={() => setCollapsed((value) => !value)} onCloseMobile={() => setMobileOpen(false)} />
				<div className="min-w-0 flex-1">
					<PlatformHeader onOpenMobileNavigation={() => setMobileOpen(true)} />
					<main key={pathname} className="mx-auto w-full max-w-[1600px] p-3 sm:p-5 lg:p-6 animate-dash-enter motion-reduce:animate-none">
						<RoutePermissionGuard pathname={pathname} backHref="/dashboard">
							{children}
						</RoutePermissionGuard>
					</main>
				</div>
			</div>
		</div>
	);
}
