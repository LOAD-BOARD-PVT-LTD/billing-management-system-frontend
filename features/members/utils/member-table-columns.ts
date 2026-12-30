export const MEMBER_COLUMN_OPTIONS = [
  { id: 'vehicleId', label: 'सदस्य नं.', defaultVisible: true, required: true },
  { id: 'member', label: 'नाम', defaultVisible: true, required: true },
  { id: 'vehicle', label: 'सवारी नं.', defaultVisible: true, required: true },
  { id: 'vehicleType', label: 'सवारी प्रकार', defaultVisible: true, required: false },
  { id: 'status', label: 'स्थिति', defaultVisible: true, required: true },
  { id: 'tags', label: 'ट्याग', defaultVisible: true, required: false },
  { id: 'lastPayment', label: 'समाप्ति मिति', defaultVisible: true, required: true },
  { id: 'phone', label: 'फोन नं.', defaultVisible: true, required: false },
  { id: 'email', label: 'इमेल', defaultVisible: true, required: false },
  { id: 'address', label: 'ठेगाना', defaultVisible: true, required: false },
  { id: 'branchName', label: 'शाखा', defaultVisible: true, required: false },
  { id: 'registrationDate', label: 'दर्ता मिति', defaultVisible: true, required: false },
  { id: 'actions', label: 'कार्य', defaultVisible: true, required: false },
] as const;

export type MemberColumnId = (typeof MEMBER_COLUMN_OPTIONS)[number]['id'];

export const DEFAULT_MEMBER_COLUMNS: MemberColumnId[] = MEMBER_COLUMN_OPTIONS
  .filter((column) => column.defaultVisible)
  .map((column) => column.id);

export const REQUIRED_MEMBER_COLUMNS: MemberColumnId[] = MEMBER_COLUMN_OPTIONS
  .filter((column) => column.required)
  .map((column) => column.id);
