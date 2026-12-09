import type { ReportAssetLoader, ReportExportTemplate } from './types';

export type {
  ReportAssetLoader,
  ReportCellAlign,
  ReportColumnTotalsRow,
  ReportExportColumn,
  ReportExportHeader,
  ReportExportOrientation,
  ReportExportTemplate,
  ReportHeaderMetaPair,
  ReportPdfLayoutOptions,
  ReportSummaryBox,
  ReportTotalsCell,
} from './types';

export { generateReportExcelBytes, exportReportExcel } from './excel-engine';

export async function generateReportPdfBytes<TRow>(
  template: ReportExportTemplate<TRow>,
  rows: TRow[],
  options: { loadAsset?: ReportAssetLoader } = {},
): Promise<Uint8Array> {
  const { generateReportPdfBytes: renderPdfBytes } = await import('./pdf-engine');
  return renderPdfBytes(template, rows, options);
}

export async function exportReportPdf<TRow>(
  template: ReportExportTemplate<TRow>,
  rows: TRow[],
  options: { openInNewTab?: boolean; loadAsset?: ReportAssetLoader } = {},
): Promise<void> {
  const { exportReportPdf: exportPdf } = await import('./pdf-engine');
  return exportPdf(template, rows, options);
}
