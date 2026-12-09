import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type { IncomeReportRow } from '@/features/reports/types/income-report';
import { resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';

export function mapIncomeReportRows(receipts: ReceiptRecord[]): IncomeReportRow[] {
  return receipts.flatMap((receipt) => {
    const items = receipt.bill.content.items;
    const paymentDate = receipt.bill.content.paidAt?.slice(0, 10) || receipt.paymentDate;
    const isGeneral = receipt.billingType === 'GENERAL';
    const membershipIncome = isGeneral ? 0 : receipt.totalAmount;
    const otherIncome = isGeneral ? receipt.totalAmount : 0;

    return items.map((item, index) => ({
      id: `${receipt.id}-${index}`,
      receiptId: receipt.id,
      billingType: receipt.billingType,
      receiptNumber: receipt.receiptNumber,
      paymentDate,
      billingDate: receipt.billingDate,
      periodStart: receipt.bill.content.periodStart || '',
      periodEnd: receipt.bill.content.periodEnd || receipt.validUntil || '',
      billingMonths: receipt.bill.content.billingMonths || 0,
      customerName: receipt.customerName,
      customerPhone: receipt.customerPhone || receipt.bill.content.vehicle.smsPhone || receipt.bill.content.vehicle.phone || '',
      operatorName: receipt.bill.content.vehicle.operatorName || '',
      vehicleNumber: receipt.vehicleNumber,
      finalDigits: resolveVehicleFinalDigits(receipt.vehicleNumber, receipt.finalDigits),
      vehicleType: receipt.bill.content.vehicle.vehicleType,
      branchId: receipt.bill.content.branch?.id || undefined,
      branchName: receipt.branchName,
      userName: receipt.userName,
      fiscalYear: receipt.fiscalYear,
      paymentMethod: receipt.paymentMethod,
      note: receipt.bill.content.note?.trim() || '',
      feeHeadId: item.feeHeadId,
      feeTitle: item.title,
      billingEntity: item.billingEntity,
      amount: item.amount,
      membershipIncome,
      otherIncome,
      receiptTotal: receipt.totalAmount,
      status: receipt.status,
    }));
  });
}
