'use client';

import { Fragment } from 'react';
import { normalizeReportSearchText, splitHighlightSegments } from '@/features/reports/utils/report-search';
import { cn } from '@/utils/cn';

type ReportHighlightTextProps = {
  text: string | number | null | undefined;
  query?: string;
  className?: string;
};

export function ReportHighlightText({ text, query = '', className }: ReportHighlightTextProps) {
  const rawText = text === null || text === undefined ? '' : String(text);
  const trimmedQuery = query.trim();
  if (!trimmedQuery || !rawText) {
    return <>{rawText}</>;
  }

  const normalizedQuery = normalizeReportSearchText(trimmedQuery);
  const segments = splitHighlightSegments(rawText, trimmedQuery);
  if (segments.length === 1 && segments[0]?.match === 'none') {
    return <>{rawText}</>;
  }

  return (
    <>
      {segments.map((segment, index) => {
        if (segment.match === 'exact') {
          return (
            <mark
              key={`exact-${normalizedQuery}-${index}`}
              data-match-type="exact"
              className={cn(
                'report-exact-match-blink inline-block px-1 py-0.5 font-semibold text-foreground',
                className,
              )}
            >
              {segment.text}
            </mark>
          );
        }
        if (segment.match === 'partial') {
          return (
            <mark
              key={`partial-${index}`}
              data-match-type="partial"
              className={cn(
                'rounded bg-amber-100 px-0.5 text-foreground',
                className,
              )}
            >
              {segment.text}
            </mark>
          );
        }
        return <Fragment key={`text-${index}`}>{segment.text}</Fragment>;
      })}
    </>
  );
}
