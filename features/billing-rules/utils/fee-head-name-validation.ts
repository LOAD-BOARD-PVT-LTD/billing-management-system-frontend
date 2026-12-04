import type { FeeHead, FiscalYear } from '@/features/billing-rules/model/types';
import { formatNepaliFiscalYearLabel } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

export type FiscalYearIdentityResolver = (value: string | null) => string;

export function normalizeFeeHeadName(name: string): string {
  return name
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/gu, '')
    .replace(/[०-९]/gu, (digit) => String('०१२३४५६७८९'.indexOf(digit)))
    .trim()
    .replace(/\s+/gu, ' ')
    .toLocaleLowerCase();
}

function canonicalizeFiscalYearText(value: string): string | null {
  const digitsNormalized = value
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/gu, '')
    .trim()
    .replace(/[०-९]/gu, (digit) => String('०१२३४५६७८९'.indexOf(digit)));
  const match = /^(\d{4})\s*[/\-]\s*(\d{2,4})$/u.exec(digitsNormalized);
  if (!match) return null;
  const startYear = Number.parseInt(match[1], 10);
  const trailingRaw = match[2];
  const expectedTwoDigit = (startYear + 1) % 100;
  if (trailingRaw.length === 2) {
    if (Number.parseInt(trailingRaw, 10) !== expectedTwoDigit) return null;
  } else if (trailingRaw.length === 4) {
    if (Number.parseInt(trailingRaw, 10) !== startYear + 1) return null;
  } else {
    return null;
  }
  return formatNepaliFiscalYearLabel(startYear);
}

export function normalizeFiscalYear(
  fiscalYear: string | null | undefined,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): string {
  if (!fiscalYear) return '';
  const resolved = resolveFiscalYearIdentity ? resolveFiscalYearIdentity(fiscalYear) : fiscalYear;
  const trimmed = resolved.trim();
  if (!trimmed) return '';
  return canonicalizeFiscalYearText(trimmed) ?? trimmed;
}

export function buildFiscalYearIdentityResolver(
  fiscalYears: readonly FiscalYear[],
): FiscalYearIdentityResolver {
  const identityByAlias = new Map<string, string>();
  for (const year of fiscalYears) {
    const codeIdentity = year.code ? canonicalizeFiscalYearText(year.code) : null;
    const nameIdentity = year.name ? canonicalizeFiscalYearText(year.name) : null;
    const idIdentity = year.id ? canonicalizeFiscalYearText(year.id) : null;
    const identity = codeIdentity ?? nameIdentity ?? idIdentity ?? year.id;
    for (const alias of [year.id, year.code, year.name, identity]) {
      if (alias) {
        identityByAlias.set(String(alias).trim(), identity);
      }
    }
  }

  return (value: string | null): string => {
    if (!value) return '';
    const trimmed = String(value).trim();
    return identityByAlias.get(trimmed)
      ?? canonicalizeFiscalYearText(trimmed)
      ?? trimmed;
  };
}

export function buildFeeHeadIdentityKey(
  feeHead: Pick<FeeHead, 'name' | 'fiscalYear'>,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): string {
  return `${normalizeFiscalYear(feeHead.fiscalYear, resolveFiscalYearIdentity)}\u0000${normalizeFeeHeadName(feeHead.name)}`;
}

export function findDuplicateFeeHead(
  feeHeads: readonly FeeHead[],
  candidate: Pick<FeeHead, 'id' | 'name' | 'fiscalYear'>,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): FeeHead | undefined {
  const candidateName = normalizeFeeHeadName(candidate.name);
  if (!candidateName) return undefined;
  const candidateYear = normalizeFiscalYear(candidate.fiscalYear, resolveFiscalYearIdentity);

  return feeHeads.find((other) => (
    other.id !== candidate.id
    && normalizeFiscalYear(other.fiscalYear, resolveFiscalYearIdentity) === candidateYear
    && normalizeFeeHeadName(other.name) === candidateName
  ));
}

function isFeeHeadIdentityChanged(
  current: FeeHead,
  previous: FeeHead | undefined,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): boolean {
  if (!previous) return true;
  return (
    normalizeFeeHeadName(current.name) !== normalizeFeeHeadName(previous.name)
    || normalizeFiscalYear(current.fiscalYear, resolveFiscalYearIdentity)
      !== normalizeFiscalYear(previous.fiscalYear, resolveFiscalYearIdentity)
  );
}

export function assertUniqueFeeHeadNames(
  feeHeads: FeeHead[],
  previousFeeHeads?: FeeHead[],
  resolveFiscalYearId?: FiscalYearIdentityResolver,
): void {
  if (!previousFeeHeads) {
    const feeHeadByYearAndName = new Map<string, FeeHead>();

    for (const feeHead of feeHeads) {
      const normalizedName = normalizeFeeHeadName(feeHead.name);
      if (!normalizedName) continue;

      const uniqueKey = buildFeeHeadIdentityKey(feeHead, resolveFiscalYearId);
      const existing = feeHeadByYearAndName.get(uniqueKey);
      if (existing && existing.id !== feeHead.id) {
        throw new Error(`"${feeHead.name.trim()}" नामको शुल्क शीर्षक यो आर्थिक वर्षमा पहिले नै छ।`);
      }
      feeHeadByYearAndName.set(uniqueKey, feeHead);
    }
    return;
  }

  const previousById = new Map(previousFeeHeads.map((item) => [item.id, item]));
  for (const candidate of feeHeads) {
    const previous = previousById.get(candidate.id);
    if (isFeeHeadIdentityChanged(candidate, previous, resolveFiscalYearId)) {
      if (findDuplicateFeeHead(feeHeads, candidate, resolveFiscalYearId)) {
        throw new Error(`"${candidate.name.trim()}" नामको शुल्क शीर्षक यो आर्थिक वर्षमा पहिले नै छ।`);
      }
      continue;
    }

    if (previous?.status === 'INACTIVE' && candidate.status === 'ACTIVE') {
      const activeFeeHeads = feeHeads.filter((other) => other.status === 'ACTIVE');
      if (findDuplicateFeeHead(activeFeeHeads, candidate, resolveFiscalYearId)) {
        throw new Error(`"${candidate.name.trim()}" नामको शुल्क शीर्षक यो आर्थिक वर्षमा पहिले नै छ।`);
      }
    }
  }
}
