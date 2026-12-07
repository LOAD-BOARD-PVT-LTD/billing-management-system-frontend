'use client';

import Link from 'next/link';
import type { CSSProperties } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Ban,
  CarFront,
  CircleDollarSign,
  MapPinOff,
  UserRoundCheck,
  UserRoundPlus,
  UserRoundX,
  Users,
  WalletCards,
} from 'lucide-react';
import { AnimatedNumber } from '@/components/common/AnimatedNumber';
import { formatCurrency, formatNumber } from '@/utils/numbers';
import type { DashboardMetric } from '@/features/dashboard/data/dashboard-data';

const metricIcons = {
  members: Users,
  activeMembers: UserRoundCheck,
  newSubscriptions: UserRoundPlus,
  inactiveMembers: UserRoundX,
  blacklistedMembers: Ban,
  displacedMembers: MapPinOff,
  vehicles: CarFront,
  income: CircleDollarSign,
  pending: WalletCards,
};

const metricTones = {
  members: 'bg-blue-50 text-blue-700 ring-blue-100',
  activeMembers: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  newSubscriptions: 'bg-violet-50 text-violet-700 ring-violet-100',
  inactiveMembers: 'bg-amber-50 text-amber-700 ring-amber-100',
  blacklistedMembers: 'bg-rose-50 text-rose-700 ring-rose-100',
  displacedMembers: 'bg-cyan-50 text-cyan-700 ring-cyan-100',
  vehicles: 'bg-sky-50 text-sky-700 ring-sky-100',
  income: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  pending: 'bg-rose-50 text-rose-700 ring-rose-100',
};

export function DashboardMetricCard({ metric, index = 0 }: { metric: DashboardMetric; index?: number }) {
  const Icon = metricIcons[metric.icon];
  const isPositive = (metric.change ?? 0) >= 0;
  const ChangeIcon = isPositive ? ArrowUpRight : ArrowDownRight;
  const content = (
    <article
      className="group animate-dash-card dash-card-interactive h-full min-w-0 rounded-xl border border-border/80 bg-card p-4 shadow-sm hover:border-primary/30 hover:shadow-md"
      style={{ '--dash-delay': `${index * 45}ms` } as CSSProperties}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-muted-foreground">{metric.title}</p>
          <p className="mt-2 truncate text-xl font-semibold tracking-tight tabular-nums text-foreground">
            <AnimatedNumber
              value={metric.value}
              formatter={(n) => (
                metric.icon === 'income'
                  ? `रु ${formatCurrency(Math.round(n))}`
                  : formatNumber(Math.round(n))
              )}
            />
          </p>
        </div>
        <span className={`grid size-10 shrink-0 place-items-center rounded-lg ring-1 transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-3 ${metricTones[metric.icon]}`}>
          <Icon aria-hidden="true" className="size-5" />
        </span>
      </div>
      {metric.change !== undefined ? (
        <div className={`animate-dash-badge mt-3 flex items-center gap-1 text-xs font-medium ${isPositive ? 'text-emerald-700' : 'text-rose-700'}`}>
          <ChangeIcon aria-hidden="true" className="size-3.5" />
          <AnimatedNumber
            value={Math.abs(metric.change)}
            formatter={(n) => `${Math.round(n)}%`}
          />
          <span className="font-normal text-muted-foreground">अघिल्लो महिनाको तुलनामा</span>
        </div>
      ) : null}
    </article>
  );

  if (metric.href) {
    return (
      <Link href={metric.href} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl">
        {content}
      </Link>
    );
  }

  return content;
}
