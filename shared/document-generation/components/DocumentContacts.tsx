import { useOrganization } from '@/contexts/organization-context';
import { fontasyFromUnicode } from '@/utils/fontasy-himali/fromUnicode';
import { resolveOrganizationBranch } from '@/features/receipts/utils/resolve-organization-branch';
import type { OrganizationBranch } from '@/constants/organization';

export function DocumentContacts({
  branchName,
  branches: branchOverride,
}: {
  branchName?: string;
  branches?: readonly OrganizationBranch[];
} = {}) {
  const { organization } = useOrganization();
  const branches = branchOverride ?? organization.branches ?? [];
  const isBranchSpecific = branchName !== undefined;
  const contacts = isBranchSpecific
    ? [resolveOrganizationBranch(branchName, branches)].filter((branch) => branch !== undefined)
    : branches;

  if (contacts.length === 0) return null;

  return (
    <aside className="document-contact-list">
      <strong>{fontasyFromUnicode(isBranchSpecific ? 'सम्पर्क नम्बर:' : 'सम्पर्क नम्बरहरू:')}</strong>
      {contacts.map(({ name, phoneNumbers }) => (
        <span key={name}>
          {fontasyFromUnicode(`${name}: ${phoneNumbers.join(', ')}`)}
        </span>
      ))}
    </aside>
  );
}
