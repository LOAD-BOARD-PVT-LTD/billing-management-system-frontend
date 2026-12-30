import { formatVehicleTagLabel } from '@/features/billing/api/vehicle-resource.api';
import type { MemberListRecord } from '@/features/members/model/member';
import { STATUS_LABELS } from '@/features/members/components/MemberStatusBadge';
import { organizationConfig } from '@/constants/organization';
import { resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import { formatDocumentNepaliDate } from '@/shared/document-generation/utils/format-date';
import { exportReportExcel, type ReportExportTemplate } from '@/shared/report-export';
import { toNepaliDigits } from '@/utils/numbers';

export function createMembersExportTemplate(
  organizationName: string = organizationConfig.nameNepali,
): ReportExportTemplate<MemberListRecord> {
  return {
    id: 'members-list',
    filename: 'members',
    sheetName: 'सदस्य सूची',
    orientation: 'landscape',
    header: {
      organizationName,
      title: 'सदस्य सूची',
    },
    columns: [
      { id: 'serial', label: 'सि.नं.', width: 30, align: 'center', pdfValue: (_r, i) => toNepaliDigits(i + 1), excelValue: (_r, i) => i + 1 },
      { id: 'memberNumber', label: 'सदस्य नं.', width: 55, pdfValue: (r) => r.memberNumber || '-' },
      { id: 'sanchalakName', label: 'संचालक', width: 90, pdfValue: (r) => r.sanchalakName || '-' },
      { id: 'sawariDhaniName', label: 'सवारी धनी', width: 95, pdfValue: (r) => r.sawariDhaniName || '-' },
      { id: 'vehicleId', label: 'सवारी ID', width: 50, pdfValue: (r) => r.vehicleId || '-' },
      { id: 'vehicleNumber', label: 'सवारी नं.', width: 75, pdfValue: (r) => r.vehicleNumber || '-' },
      {
        id: 'finalDigits',
        label: 'अन्तिम अंक',
        width: 44,
        align: 'center',
        pdfValue: (r) => resolveVehicleFinalDigits(r.vehicleNumber) || '-',
        excelValue: (r) => resolveVehicleFinalDigits(r.vehicleNumber) || '-',
      },
      { id: 'tqmsVehicleType', label: 'TQMS सवारी प्रकार', width: 65, pdfValue: (r) => r.tqmsVehicleType || '-' },
      { id: 'vehicleType', label: 'सवारी प्रकार', width: 65, pdfValue: (r) => r.vehicleType || '-' },
      { id: 'status', label: 'स्थिति', width: 45, align: 'center', pdfValue: (r) => STATUS_LABELS[r.status] },
      { id: 'tags', label: 'ट्याग', width: 65, pdfValue: (r) => r.tags?.map(formatVehicleTagLabel).join(', ') || '-' },
      { id: 'fiscalYearName', label: 'आर्थिक वर्ष', width: 50, align: 'center', pdfValue: (r) => r.fiscalYearName || '-' },
      { id: 'phone', label: 'फोन नम्बर', width: 60, pdfValue: (r) => r.phone || '-' },
      { id: 'address', label: 'ठेगाना', width: 85, pdfValue: (r) => r.address || '-' },
      {
        id: 'registrationDate',
        label: 'दर्ता मिति',
        width: 55,
        align: 'center',
        pdfValue: (r) => (r.registrationDate ? toNepaliDigits(formatDocumentNepaliDate(r.registrationDate).replaceAll('/', '-')) : '-'),
      },
    ],
    summaryFooter: (rows) => [{ label: `जम्मा सदस्य: ${toNepaliDigits(rows.length)} वटा` }],
  };
}

export function exportMembers(records: MemberListRecord[], organizationName?: string): void {
  exportReportExcel(createMembersExportTemplate(organizationName), records);
}
