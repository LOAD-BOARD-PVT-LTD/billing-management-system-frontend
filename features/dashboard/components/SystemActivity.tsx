import type { CSSProperties } from 'react';
import { AlertTriangle, Check, Info } from 'lucide-react';
import type { DashboardActivity } from '@/features/dashboard/data/dashboard-data';

const stateStyles = {
  success: 'bg-emerald-500 text-white',
  warning: 'bg-amber-500 text-white',
  info: 'bg-primary text-primary-foreground',
};

const stateIcons = {
  success: Check,
  warning: AlertTriangle,
  info: Info,
};

export function SystemActivity({ activities }: { activities: DashboardActivity[] }) {
  return (
    <section className="rounded-xl border border-border/80 bg-card p-4 shadow-sm" aria-labelledby="system-activity-title">
      <div className="mb-3">
        <h2 id="system-activity-title" className="text-sm font-semibold text-foreground">हालका गतिविधि</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">प्रणालीमा भएका पछिल्ला बिलिङ र सदस्य अवस्था</p>
      </div>

      {activities.length === 0 ? (
        <div className="flex h-28 items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 text-xs text-muted-foreground">
          हाल कुनै गतिविधि अभिलेख उपलब्ध छैन।
        </div>
      ) : (
        <ol className="space-y-3">
          {activities.map((activity, index) => {
            const Icon = stateIcons[activity.state];
            return (
              <li
                key={`${activity.title}-${activity.time}-${index}`}
                className="animate-dash-row group flex gap-2.5 rounded-lg p-1.5 -mx-1.5 transition-colors duration-150 hover:bg-muted/35"
                style={{ '--dash-delay': `${90 + index * 35}ms` } as CSSProperties}
              >
                <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full transition-transform duration-200 group-hover:scale-110 ${stateStyles[activity.state]}`}>
                  <Icon aria-hidden="true" className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium leading-5 text-foreground">{activity.title}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{activity.detail}</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">{activity.time}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
