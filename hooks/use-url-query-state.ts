'use client';

import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';

export type UrlQueryStateDefaults = Record<string, string>;

export const URL_QUERY_CHANGE_EVENT = 'url-query-change';

const HISTORY_PATCHED_SYMBOL = Symbol.for('narayani.urlQueryState.historyPatched');

export function notifyUrlQueryChange(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(URL_QUERY_CHANGE_EVENT));
}

function ensureHistoryQueryListenerInstalled(): void {
  if (typeof window === 'undefined' || typeof window.history === 'undefined') {
    return;
  }
  const historyObj = window.history as History & { [HISTORY_PATCHED_SYMBOL]?: boolean };
  if (historyObj[HISTORY_PATCHED_SYMBOL]) {
    return;
  }
  historyObj[HISTORY_PATCHED_SYMBOL] = true;

  const originalPushState = historyObj.pushState.bind(historyObj);
  const originalReplaceState = historyObj.replaceState.bind(historyObj);

  historyObj.pushState = function patchedPushState(...args: Parameters<History['pushState']>) {
    const prevSearch = window.location.search;
    const result = originalPushState(...args);
    if (window.location.search !== prevSearch) {
      queueMicrotask(notifyUrlQueryChange);
    }
    return result;
  };

  historyObj.replaceState = function patchedReplaceState(...args: Parameters<History['replaceState']>) {
    const prevSearch = window.location.search;
    const result = originalReplaceState(...args);
    if (window.location.search !== prevSearch) {
      queueMicrotask(notifyUrlQueryChange);
    }
    return result;
  };
}

function readSearchParamsFromWindow<TDefaults extends UrlQueryStateDefaults>(
  defaults: TDefaults,
): TDefaults {
  if (typeof window === 'undefined') {
    return { ...defaults };
  }
  const params = new URLSearchParams(window.location.search);
  const next = { ...defaults };
  for (const key of Object.keys(defaults) as Array<keyof TDefaults>) {
    const value = params.get(String(key));
    if (value !== null) {
      next[key] = value as TDefaults[keyof TDefaults];
    }
  }
  return next;
}

function areStatesEqual<TDefaults extends UrlQueryStateDefaults>(
  left: TDefaults,
  right: TDefaults,
): boolean {
  const keys = Object.keys(left) as Array<keyof TDefaults>;
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => left[key] === right[key]);
}

/**
 * Syncs filter/pagination state cleanly with URL query parameters via
 * `window.history.replaceState` + `usePathname()` + `popstate`/`url-query-change`
 * + `useTransition`, avoiding `useSearchParams()` Suspense/prerender errors
 * during `next build` while keeping same-route query navigation reactive.
 */
export function useUrlQueryState<TDefaults extends UrlQueryStateDefaults>(defaults: TDefaults) {
  const pathname = usePathname();
  const defaultsRef = useRef(defaults);
  const [state, setState] = useState<TDefaults>(() => ({ ...defaults }));
  const stateRef = useRef(state);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    defaultsRef.current = defaults;
  }, [defaults]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    ensureHistoryQueryListenerInstalled();
    const syncFromWindow = () => {
      const next = readSearchParamsFromWindow(defaultsRef.current);
      if (!areStatesEqual(stateRef.current, next)) {
        stateRef.current = next;
        setState(next);
      }
    };
    syncFromWindow();
    window.addEventListener('popstate', syncFromWindow);
    window.addEventListener(URL_QUERY_CHANGE_EVENT, syncFromWindow);
    return () => {
      window.removeEventListener('popstate', syncFromWindow);
      window.removeEventListener(URL_QUERY_CHANGE_EVENT, syncFromWindow);
    };
  }, [pathname]);

  const setQueryValues = useCallback(
    (patch: Partial<TDefaults>) => {
      const current = stateRef.current;
      const currentDefaults = defaultsRef.current;
      const next = { ...current, ...patch };
      if (areStatesEqual(current, next)) {
        return;
      }
      stateRef.current = next;
      if (typeof window !== 'undefined') {
        ensureHistoryQueryListenerInstalled();
        const url = new URL(window.location.href);
        for (const key of Object.keys(currentDefaults) as Array<keyof TDefaults>) {
          const value = String(next[key] ?? '');
          const defaultValue = String(currentDefaults[key] ?? '');
          if (!value || value === defaultValue) {
            url.searchParams.delete(String(key));
          } else {
            url.searchParams.set(String(key), value);
          }
        }
        const relativeUrl = `${url.pathname}${url.search}${url.hash}`;
        window.history.replaceState(window.history.state, '', relativeUrl);
      }
      startTransition(() => {
        setState(next);
      });
    },
    [],
  );

  return {
    state,
    isPending,
    setQueryValues,
  };
}
