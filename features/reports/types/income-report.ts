import type { BillingType } from '@/features/billing/model/bill.types';
import type { ReceiptStatus } from '@/features/receipts/model/receipt';

export type IncomeReportDateBasis = 'paymentDate' | 'billingDate';
export type IncomeReportBillType = 'all' | BillingType;

export type IncomeReportFilters = {
  fiscalYear: string;
  branch: string;
  user: string;
  billType: IncomeReportBillType;
  feeHead: string;
  dateFrom: string;
  dateTo: string;
  dateBasis: IncomeReportDateBasis;
};

export type IncomeReportRow = {
  id: string;
  displayNumber?: number;
  receiptId: string;
  billingType: BillingType;
  receiptNumber: string;
  paymentDate: string;
  billingDate: string;
  periodStart: string;
  periodEnd: string;
  billingMonths: number;
  customerName: string;
  customerPhone: string;
  operatorName: string;
  vehicleNumber: string;
  finalDigits: string;
  vehicleType: string;
  branchId?: string;
  branchName: string;
  userName: string;
  fiscalYear: string;
  paymentMethod: string;
  note: string;
  feeHeadId: string;
  feeTitle: string;
  billingEntity: string;
  amount: number;
  membershipIncome: number;
  otherIncome: number;
  receiptTotal: number;
  status: ReceiptStatus;
};
