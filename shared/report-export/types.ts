export type ReportExportOrientation = 'landscape' | 'portrait';
export type ReportCellAlign = 'left' | 'center' | 'right';

export interface ReportHeaderMetaPair {
  label: string;
  value: string;
}

export interface ReportExportHeader {
  organizationName: string;
  subtitle?: string;
  title: string;
  leftMeta?: string;
  rightMeta?: string;
  continuationLine?: string;
  metaAlign?: 'left' | 'center';
  metaPairs?: ReportHeaderMetaPair[];
}

export interface ReportSummaryBox {
  label: string;
  value?: string;
  widthWeight?: number;
}

export interface ReportFooterLegend {
  title: string;
  items: string[];
  columns?: number;
}

export interface ReportTotalsCell {
  pdfValue: string;
  excelValue?: string | number;
  align?: ReportCellAlign;
}

export interface ReportColumnTotalsRow {
  label: string;
  labelAlign?: ReportCellAlign;
  cells: Record<string, ReportTotalsCell>;
}

export interface ReportExportColumn<TRow> {
  id: string;
  label: string;
  group?: string;
  width: number;
  align?: ReportCellAlign;
  pdfHidden?: boolean;
  excelNumFmt?: 'currency' | 'integer';
  pdfValue: (row: TRow, index: number) => string | string[];
  excelValue?: (row: TRow, index: number) => string | number;
}

export interface ReportPdfLayoutOptions {
  marginX?: number;
  marginTop?: number;
  marginBottom?: number;
  cellFontSize?: number;
  cellLineHeight?: number;
  cellPaddingX?: number;
  cellPaddingY?: number;
  minRowHeight?: number;
  headerFontSize?: number;
  headerLineHeight?: number;
  groupHeaderHeight?: number;
  minSubHeaderHeight?: number;
  rowBorders?: 'grid' | 'vertical-only';
  headerFill?: 'tinted' | 'none';
  compactHeader?: boolean;
  pageNumbers?: boolean;
}

export interface ReportExportTemplate<TRow> {
  id: string;
  filename: string;
  sheetName?: string;
  orientation?: ReportExportOrientation;
  header: ReportExportHeader;
  includeHeader?: boolean;
  columns: ReportExportColumn<TRow>[];
  totalsRow?: (rows: TRow[]) => ReportColumnTotalsRow | null;
  summaryFooter?: (rows: TRow[]) => ReportSummaryBox[];
  footerLegend?: ReportFooterLegend;
  pdfLayout?: ReportPdfLayoutOptions;
  emptyMessage?: string;
}

export type ReportAssetLoader = (assetPath: string, name: string) => Promise<Uint8Array>;
