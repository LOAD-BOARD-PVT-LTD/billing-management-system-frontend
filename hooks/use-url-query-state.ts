'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';

export type UrlQueryStateDefaults = Record<string, string>;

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
 * `window.history.replaceState` + `useTransition`, avoiding Suspense/prerender
 * errors during `next build` while preserving instant Back/Forward and reload state.
 */
export function useUrlQueryState<TDefaults extends UrlQueryStateDefaults>(defaults: TDefaults) {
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
    const syncFromWindow = () => {
      const next = readSearchParamsFromWindow(defaultsRef.current);
      if (!areStatesEqual(stateRef.current, next)) {
        stateRef.current = next;
        setState(next);
      }
    };
    syncFromWindow();
    window.addEventListener('popstate', syncFromWindow);
    return () => window.removeEventListener('popstate', syncFromWindow);
  }, []);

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
