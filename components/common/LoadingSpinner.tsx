import { useId } from 'react';

import { cn } from '@/utils/cn';

export interface LoadingSpinnerProps {
	label?: string;
	description?: string;
	size?: 'sm' | 'md' | 'lg';
	fullScreen?: boolean;
	className?: string;
}

const spinnerSizes = {
	sm: { svg: 'h-9 w-9', halo: 'h-8 w-8', dot: 'h-1 w-1' },
	md: { svg: 'h-12 w-12', halo: 'h-10 w-10', dot: 'h-1.5 w-1.5' },
	lg: { svg: 'h-16 w-16', halo: 'h-14 w-14', dot: 'h-1.5 w-1.5' },
} satisfies Record<NonNullable<LoadingSpinnerProps['size']>, { svg: string; halo: string; dot: string }>;

function KineticOrbitalPrism({ size }: { size: NonNullable<LoadingSpinnerProps['size']> }) {
	const rawId = useId();
	const gradId = `kinetic-arc-${rawId.replace(/[^a-zA-Z0-9_-]/gu, '')}`;

	return (
		<div className={cn('relative grid shrink-0 place-items-center text-primary', spinnerSizes[size].svg)}>
			<span
				aria-hidden="true"
				className={cn(
					'absolute rounded-full bg-primary/15 blur-md',
					spinnerSizes[size].halo,
				)}
			/>
			<svg
				viewBox="0 0 64 64"
				className="relative h-full w-full overflow-visible"
				fill="none"
				aria-hidden="true"
			>
				<defs>
					<linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
						<stop offset="0%" stopColor="currentColor" stopOpacity="1" />
						<stop offset="65%" stopColor="currentColor" stopOpacity="0.45" />
						<stop offset="100%" stopColor="currentColor" stopOpacity="0.05" />
					</linearGradient>
				</defs>

				{/* Precision dashed outer track */}
				<circle
					cx="32"
					cy="32"
					r="27"
					stroke="currentColor"
					strokeOpacity="0.16"
					strokeWidth="1.5"
					strokeDasharray="2 4"
				/>

				{/* Outer clockwise orbital arc + leading beacon */}
				<g className="animate-kinetic-orbit-cw">
					<circle
						cx="32"
						cy="32"
						r="27"
						stroke={`url(#${gradId})`}
						strokeWidth="2.8"
						strokeLinecap="round"
						strokeDasharray="62 110"
					/>
					<circle cx="59" cy="32" r="2.8" fill="currentColor" />
				</g>

				{/* Middle counter-rotating breathing arc */}
				<g className="animate-kinetic-orbit-ccw">
					<circle
						cx="32"
						cy="32"
						r="19"
						stroke="currentColor"
						strokeWidth="2.2"
						strokeLinecap="round"
						strokeDasharray="34 80"
						className="animate-kinetic-arc-breathe"
					/>
				</g>

				{/* Center morphing diamond prism */}
				<g className="animate-kinetic-core-morph">
					<rect
						x="26"
						y="26"
						width="12"
						height="12"
						rx="3"
						fill="currentColor"
						fillOpacity="0.18"
						stroke="currentColor"
						strokeWidth="1.6"
					/>
					<circle cx="32" cy="32" r="2.1" fill="currentColor" />
				</g>
			</svg>
		</div>
	);
}

export function LoadingSpinner({
	label = 'Loading...',
	description,
	size = 'md',
	fullScreen = false,
	className,
}: LoadingSpinnerProps) {
	const inner = (
		<>
			<KineticOrbitalPrism size={size} />
			<div className={cn(fullScreen ? 'max-w-md space-y-1.5 text-center' : 'min-w-0')}>
				<p
					className={cn(
						'flex items-center gap-2 font-semibold text-foreground',
						fullScreen ? 'justify-center text-base' : 'text-sm',
					)}
				>
					<span>{label}</span>
					<span className="inline-flex items-center gap-1 text-primary" aria-hidden="true">
						<span
							className={cn('rounded-full bg-current animate-kinetic-dot-wave', spinnerSizes[size].dot)}
							style={{ animationDelay: '0ms' }}
						/>
						<span
							className={cn('rounded-full bg-current animate-kinetic-dot-wave', spinnerSizes[size].dot)}
							style={{ animationDelay: '160ms' }}
						/>
						<span
							className={cn('rounded-full bg-current animate-kinetic-dot-wave', spinnerSizes[size].dot)}
							style={{ animationDelay: '320ms' }}
						/>
					</span>
				</p>
				{description ? (
					<p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
				) : null}
			</div>
			{fullScreen ? (
				<div
					className="h-1 w-44 overflow-hidden rounded-full bg-muted"
					aria-hidden="true"
				>
					<div className="h-full w-1/2 rounded-full bg-gradient-to-r from-transparent via-primary to-transparent animate-kinetic-progress-sweep" />
				</div>
			) : null}
		</>
	);

	if (fullScreen) {
		return (
			<div
				className={cn(
					'flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--primary)_8%,transparent),transparent_60%)] bg-background px-4',
					className,
				)}
				role="status"
				aria-live="polite"
				aria-busy="true"
			>
				<div className="flex flex-col items-center gap-4 rounded-2xl border border-border/80 bg-card/95 px-8 py-7 shadow-[0_20px_56px_-12px_rgba(15,23,42,0.12)] backdrop-blur-xl motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
					{inner}
				</div>
			</div>
		);
	}

	return (
		<div
			className={cn(
				'flex items-center gap-3 text-muted-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300',
				className,
			)}
			role="status"
			aria-live="polite"
			aria-busy="true"
		>
			{inner}
		</div>
	);
}