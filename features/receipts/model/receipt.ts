import type { BillingType, SavedBill } from '@/features/billing/model/bill.types';

export type ReceiptStatus = 'PAID' | 'CANCELLED' | 'PENDING';

export interface ReceiptRecord {
  id: string;
  billingType: BillingType;
  customerPhone?: string;
  customerPanNumber?: string;
  receiptNumber: string;
  memberNumber?: string;
  fiscalYear: string;
  vehicleNumber: string;
  currentVehicleNumber?: string;
  linkedVehicleNumbers?: string[];
  vehicleUid?: string;
  finalDigits: string;
  customerName: string;
  ownerNames?: string[];
  organizationName: string;
  billingDate: string;
  paymentDate: string;
  validUntil: string;
  paymentMethod: string;
  status: ReceiptStatus;
  totalAmount: number;
  branchName: string;
  userName: string;
  bill: SavedBill;
  resourceContent?: Record<string, unknown>;
  externalContent?: unknown;
  printedCopyCount: number;
  lastPrintedAt?: string;
  isRepaired?: boolean;
  lastCorrection?: { reason: string; at: string };
}

export interface ReceiptFilters {
  search: string;
  dateFrom: string;
  dateTo: string;
  branch: string;
  user: string;
  status: string;
}

export type ReceiptSortColumn = Exclude<keyof ReceiptRecord, 'bill'>;
export type ReceiptSortDirection = 'asc' | 'desc' | null;