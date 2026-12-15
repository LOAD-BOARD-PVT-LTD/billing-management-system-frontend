export const FEE_HEAD_REPORT_COLUMN_OPTIONS = [
  { id: 'receiptNumber', label: 'रसिद नं.', defaultVisible: true, required: true },
  { id: 'vehicleNumber', label: 'गाडी नं.', defaultVisible: true, required: true },
  { id: 'finalDigits', label: 'अन्तिम अंक', defaultVisible: true, required: false },
  { id: 'vehicleType', label: 'सवारी प्रकार', defaultVisible: true, required: false },
  { id: 'ownerName', label: 'धनीको नाम', defaultVisible: true, required: false },
  { id: 'feeHeadAmounts', label: 'शीर्षक अनुसार रकम', defaultVisible: true, required: false },
  { id: 'total', label: 'जम्मा', defaultVisible: true, required: false },
  { id: 'note', label: 'कैफियत', defaultVisible: true, required: false },
] as const;

export type FeeHeadReportColumnId = (typeof FEE_HEAD_REPORT_COLUMN_OPTIONS)[number]['id'];

export const DEFAULT_FEE_HEAD_REPORT_COLUMNS: FeeHeadReportColumnId[] =
  FEE_HEAD_REPORT_COLUMN_OPTIONS.map((column) => column.id);

export const REQUIRED_FEE_HEAD_REPORT_COLUMNS: FeeHeadReportColumnId[] =
  FEE_HEAD_REPORT_COLUMN_OPTIONS
    .filter((column) => column.required)
    .map((column) => column.id);
