'use client';

import { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  value: number;
  formatter: (value: number) => string;
  duration?: number;
  className?: string;
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

export function AnimatedNumber({
  value,
  formatter,
  duration = 650,
  className,
}: AnimatedNumberProps) {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [displayValue, setDisplayValue] = useState<number>(safeTarget);
  const previousValueRef = useRef<number>(safeTarget);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const fromValue = hasMountedRef.current ? previousValueRef.current : 0;
    hasMountedRef.current = true;
    previousValueRef.current = safeTarget;

    if (prefersReducedMotion || duration <= 0 || fromValue === safeTarget) {
      setDisplayValue(safeTarget);
      return;
    }

    let rafId: number | null = null;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = easeOutCubic(progress);
      setDisplayValue(fromValue + (safeTarget - fromValue) * eased);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setDisplayValue(safeTarget);
      }
    };

    setDisplayValue(fromValue);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [duration, safeTarget]);

  return <span className={className}>{formatter(displayValue)}</span>;
}
