import { toEnglishDigits } from '@/utils/numbers';

export type ReportHighlightMatchKind = 'none' | 'partial' | 'exact';

export interface ReportHighlightSegment {
  text: string;
  match: ReportHighlightMatchKind;
}

export interface ReportRowMatchResult {
  matched: boolean;
  isExactMatch: boolean;
}

export function normalizeReportSearchText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return toEnglishDigits(String(value))
    .trim()
    .replace(/\s+/gu, ' ')
    .toLocaleLowerCase();
}

export function normalizeNumericComparable(text: string): string | null {
  const normalized = normalizeReportSearchText(text)
    .replace(/^(?:रु\.?|rs\.?|npr)\s*/iu, '')
    .replace(/[,\s]/gu, '');
  if (!/^-?\d+(?:\.\d+)?$/u.test(normalized)) return null;
  if (!normalized.includes('.')) return normalized.replace(/^(-?)0+(?=\d)/u, '$1');
  const trimmed = normalized
    .replace(/(\.\d*?[1-9])0+$/u, '$1')
    .replace(/\.0+$/u, '');
  return trimmed.replace(/^(-?)0+(?=\d)/u, '$1');
}

function isEmptyPlaceholder(normalized: string): boolean {
  return !normalized || normalized === '-' || normalized === '—';
}

function normalizeDateSlashDash(normalized: string): string {
  return /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/u.test(normalized)
    ? normalized.replaceAll('/', '-')
    : normalized;
}

export function isExactReportCellMatch(
  cellValue: string | number | null | undefined,
  query: string,
): boolean {
  const normalizedQuery = normalizeReportSearchText(query);
  const normalizedCell = normalizeReportSearchText(cellValue);
  if (isEmptyPlaceholder(normalizedQuery) || isEmptyPlaceholder(normalizedCell)) {
    return false;
  }
  if (normalizedCell === normalizedQuery) {
    return true;
  }
  if (normalizeDateSlashDash(normalizedCell) === normalizeDateSlashDash(normalizedQuery)) {
    return true;
  }
  const numericQuery = normalizeNumericComparable(normalizedQuery);
  const numericCell = normalizeNumericComparable(normalizedCell);
  return numericQuery !== null && numericCell !== null && numericQuery === numericCell;
}

export function matchReportRow(
  fields: readonly (string | number | null | undefined)[],
  query: string,
): ReportRowMatchResult {
  const normalizedQuery = normalizeReportSearchText(query);
  if (!normalizedQuery) {
    return { matched: true, isExactMatch: false };
  }

  for (const field of fields) {
    if (isExactReportCellMatch(field, query)) {
      return { matched: true, isExactMatch: true };
    }
  }

  const normalizedFields = fields
    .map((field) => normalizeReportSearchText(field))
    .filter((value) => !isEmptyPlaceholder(value));
  const combined = normalizedFields.join(' ');
  const slashNormalizedQuery = normalizeDateSlashDash(normalizedQuery);
  const combinedWithNormalizedDates = normalizedFields
    .map((value) => normalizeDateSlashDash(value))
    .join(' ');

  if (
    combined.includes(normalizedQuery)
    || combinedWithNormalizedDates.includes(slashNormalizedQuery)
  ) {
    return { matched: true, isExactMatch: false };
  }

  const tokens = normalizedQuery.split(' ').filter(Boolean);
  if (tokens.length > 1) {
    const allTokensMatch = tokens.every((token) => {
      if (combined.includes(token)) return true;
      const numericToken = normalizeNumericComparable(token);
      if (numericToken && combined.replace(/,/gu, '').includes(numericToken)) return true;
      const normalizedDateToken = normalizeDateSlashDash(token);
      return combinedWithNormalizedDates.includes(normalizedDateToken);
    });
    if (allTokensMatch) {
      return { matched: true, isExactMatch: false };
    }
  }

  return { matched: false, isExactMatch: false };
}

export function splitHighlightSegments(
  text: string,
  query: string,
): ReportHighlightSegment[] {
  if (!text) return [{ text: '', match: 'none' }];
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return [{ text, match: 'none' }];
  }
  if (isExactReportCellMatch(text, trimmedQuery)) {
    return [{ text, match: 'exact' }];
  }

  const foldedText = toEnglishDigits(text).toLowerCase();
  const foldedQuery = toEnglishDigits(trimmedQuery).toLowerCase();
  if (!foldedQuery || foldedText.length !== text.length) {
    return [{ text, match: 'none' }];
  }

  const segments: ReportHighlightSegment[] = [];
  let cursor = 0;
  let matchIndex = foldedText.indexOf(foldedQuery, cursor);

  while (matchIndex !== -1) {
    if (matchIndex > cursor) {
      segments.push({ text: text.slice(cursor, matchIndex), match: 'none' });
    }
    const endIndex = matchIndex + foldedQuery.length;
    segments.push({ text: text.slice(matchIndex, endIndex), match: 'partial' });
    cursor = endIndex;
    matchIndex = foldedText.indexOf(foldedQuery, cursor);
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), match: 'none' });
  }

  return segments.length > 0 ? segments : [{ text, match: 'none' }];
}
