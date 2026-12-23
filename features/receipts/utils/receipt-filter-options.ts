import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { UserRecord } from '@/features/administration/users/types/user.types';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';

function normalizeOptionKey(value: string | null | undefined): string {
  return String(value ?? '').trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

function isDisplayableOption(value: string): boolean {
  const trimmed = value.trim();
  return Boolean(trimmed) && trimmed !== '—';
}

function collectUniqueOptions(
  primaryValues: readonly string[],
  secondaryValues: readonly string[],
  skipKeys: ReadonlySet<string> = new Set(),
): string[] {
  const optionByKey = new Map<string, string>();

  for (const raw of primaryValues) {
    if (!isDisplayableOption(raw)) continue;
    const trimmed = raw.trim();
    const key = normalizeOptionKey(trimmed);
    if (!optionByKey.has(key)) {
      optionByKey.set(key, trimmed);
    }
  }

  for (const raw of secondaryValues) {
    if (!isDisplayableOption(raw)) continue;
    const trimmed = raw.trim();
    const key = normalizeOptionKey(trimmed);
    if (skipKeys.has(key)) continue;
    if (!optionByKey.has(key)) {
      optionByKey.set(key, trimmed);
    }
  }

  return Array.from(optionByKey.values()).sort((left, right) => left.localeCompare(right, 'ne'));
}

export interface ReceiptServerFilterOptions {
  branches?: readonly string[];
  users?: readonly string[];
}

export function formatReceiptBranchOptionLabel(
  branchName: string,
  branches: readonly (Pick<BranchRecord, 'name'> & { status?: BranchRecord['status'] })[] = [],
): string {
  const targetKey = normalizeOptionKey(branchName);
  const isInactive = Boolean(
    targetKey && branches.some((branch) => normalizeOptionKey(branch.name) === targetKey && branch.status === 'INACTIVE'),
  );
  return isInactive ? `${branchName} (निष्क्रिय)` : branchName;
}

export function buildReceiptFilterOptions(
  records: readonly Pick<ReceiptRecord, 'branchName' | 'userName'>[],
  systemBranches: readonly (Pick<BranchRecord, 'name'> & { id?: string; code?: string; status?: BranchRecord['status']; isActive?: boolean })[] = [],
  systemUsers: readonly (Pick<UserRecord, 'name' | 'email'> & { branchId?: string | null; branchName?: string | null })[] = [],
  selectedBranch = 'all',
  serverFilterOptions?: ReceiptServerFilterOptions,
): { branches: string[]; users: string[] } {
  const activeSystemBranches = systemBranches.filter(
    (branch) => branch.isActive !== false && branch.status !== 'INACTIVE',
  );
  const canonicalizeBranchName = (rawName: string | null | undefined): string => {
    const trimmed = String(rawName ?? '').trim();
    if (!trimmed) return '';
    const key = normalizeOptionKey(trimmed);
    const matched = (
      activeSystemBranches.find((branch) => (
        [branch.id, branch.code, branch.name].some((token) => token && normalizeOptionKey(token) === key)
      ))
      ?? systemBranches.find((branch) => (
        [branch.id, branch.code, branch.name].some((token) => token && normalizeOptionKey(token) === key)
      ))
    );
    return matched ? matched.name.trim() : trimmed;
  };
  const branches = collectUniqueOptions(
    activeSystemBranches.map((branch) => branch.name),
    [
      ...(serverFilterOptions?.branches ?? []).map(canonicalizeBranchName),
      ...records.map((record) => canonicalizeBranchName(record.branchName)),
    ],
  );

  const isBranchScoped = Boolean(selectedBranch && selectedBranch !== 'all');
  const branchKey = normalizeOptionKey(selectedBranch);
  const matchingBranchIds = new Set(
    isBranchScoped
      ? systemBranches
        .filter((branch) => normalizeOptionKey(branch.name) === branchKey)
        .map((branch) => String(branch.id ?? '').trim())
        .filter(Boolean)
      : [],
  );

  const serverUsers = (serverFilterOptions?.users ?? []).filter(isDisplayableOption);
  const serverUserKeySet = new Set(serverUsers.map(normalizeOptionKey));

  const primaryUserLabels: string[] = [];
  const aliasedEmailKeys = new Set<string>();

  for (const user of systemUsers) {
    const displayName = user.name.trim();
    const email = user.email.trim();
    const primary = displayName || email;
    if (!isDisplayableOption(primary)) continue;

    const emailKey = email ? normalizeOptionKey(email) : '';
    const displayKey = displayName ? normalizeOptionKey(displayName) : '';
    const emailInServerUsers = Boolean(emailKey && serverUserKeySet.has(emailKey));
    const displayInServerUsers = Boolean(displayKey && serverUserKeySet.has(displayKey));

    if (
      displayName
      && email
      && emailKey !== displayKey
      && !emailInServerUsers
    ) {
      aliasedEmailKeys.add(emailKey);
    }

    if (isBranchScoped) {
      const matchesBranchName = Boolean(user.branchName && normalizeOptionKey(user.branchName) === branchKey);
      const matchesBranchId = Boolean(user.branchId && matchingBranchIds.has(user.branchId.trim()));
      if (!matchesBranchName && !matchesBranchId) continue;
    }

    // When backend filterOptions lists the email (e.g. "nabina@gmail.com") and not the
    // display name ("nabina"), avoid emitting the unmatched display name as a dead filter.
    if (serverUsers.length > 0 && emailInServerUsers && !displayInServerUsers) {
      continue;
    }

    primaryUserLabels.push(primary);
  }

  const scopedRecords = isBranchScoped
    ? records.filter((record) => normalizeOptionKey(record.branchName) === branchKey)
    : records;

  const users = collectUniqueOptions(
    [
      ...(isBranchScoped ? [] : serverUsers),
      ...primaryUserLabels,
    ],
    [
      ...(isBranchScoped ? serverUsers.filter((candidate) => (
        scopedRecords.some((record) => normalizeOptionKey(record.userName) === normalizeOptionKey(candidate))
        || systemUsers.some((user) => {
          const matchesBranchName = Boolean(user.branchName && normalizeOptionKey(user.branchName) === branchKey);
          const matchesBranchId = Boolean(user.branchId && matchingBranchIds.has(user.branchId.trim()));
          if (!matchesBranchName && !matchesBranchId) return false;
          const key = normalizeOptionKey(candidate);
          return normalizeOptionKey(user.email) === key || normalizeOptionKey(user.name) === key;
        })
      )) : []),
      ...scopedRecords.map((record) => record.userName),
    ],
    aliasedEmailKeys,
  );

  return { branches, users };
}

export function resolveReceiptApiUserFilter(
  selectedUser: string,
  systemUsers: readonly Pick<UserRecord, 'name' | 'email'>[] = [],
  serverUsers: readonly string[] = [],
): string | undefined {
  const trimmed = selectedUser.trim();
  if (!trimmed || trimmed === 'all') return undefined;

  const targetKey = normalizeOptionKey(trimmed);
  const directServerMatch = serverUsers.find((entry) => normalizeOptionKey(entry) === targetKey);
  if (directServerMatch) return directServerMatch.trim();

  const matchedUser = systemUsers.find((user) => (
    normalizeOptionKey(user.name) === targetKey
    || normalizeOptionKey(user.email) === targetKey
  ));
  if (matchedUser) {
    const emailKey = normalizeOptionKey(matchedUser.email);
    const serverEmailMatch = emailKey
      ? serverUsers.find((entry) => normalizeOptionKey(entry) === emailKey)
      : undefined;
    if (serverEmailMatch) return serverEmailMatch.trim();
  }

  return trimmed;
}

export function matchesReceiptBranchFilter(
  receiptBranchName: string,
  selectedBranch: string,
): boolean {
  if (!selectedBranch || selectedBranch === 'all') return true;
  return normalizeOptionKey(receiptBranchName) === normalizeOptionKey(selectedBranch);
}

export function matchesReceiptUserFilter(
  receipt: Pick<ReceiptRecord, 'userName' | 'bill'>,
  selectedUser: string,
  systemUsers: readonly Pick<UserRecord, 'name' | 'email'>[] = [],
): boolean {
  if (!selectedUser || selectedUser === 'all') return true;
  const targetKey = normalizeOptionKey(selectedUser);

  const acceptedKeys = new Set<string>([targetKey]);
  for (const user of systemUsers) {
    const nameKey = normalizeOptionKey(user.name);
    const emailKey = normalizeOptionKey(user.email);
    if ((nameKey && nameKey === targetKey) || (emailKey && emailKey === targetKey)) {
      if (nameKey) acceptedKeys.add(nameKey);
      if (emailKey) acceptedKeys.add(emailKey);
    }
  }

  const candidates = [
    receipt.userName,
    receipt.bill?.content?.createdBy?.name,
    receipt.bill?.content?.createdBy?.username,
  ];
  return candidates.some((candidate) => {
    const key = normalizeOptionKey(candidate);
    return Boolean(key) && acceptedKeys.has(key);
  });
}
