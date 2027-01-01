import fontkit from '@pdf-lib/fontkit';
import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import type { BillResourceContent, SavedBill } from '@/features/billing/model/bill.types';
import { toEnglishDigits, toNepaliDigits } from '@/utils/numbers';
import { fontasyFromUnicode } from '@/utils/fontasy-himali/fromUnicode';
import { formatAmountInNepaliWords, formatDocumentCurrency, formatReceiptSerialNumber } from '@/shared/document-generation/utils/format-currency';
import { DEFAULT_COMPANY_BRANDING } from '@/shared/document-generation/utils/resolve-bill-branding';
import type { CompanyBrandingOptions } from '@/shared/document-generation/types/document.types';
import { getDefaultReceiptPageSize, type ReceiptPageSize } from '@/features/settings/api/grouped-settings.api';
import type { OrganizationBranch } from '@/constants/organization';
import { formatDocumentNepaliDate, formatDocumentTime } from '@/shared/document-generation/utils/format-date';
import { BILL_FOOTER_LABELS, getBillFooterDetails } from '@/shared/document-generation/utils/bill-footer';
import { getBillOwnerDisplayLines } from '@/features/receipts/utils/receipt-owners';
import { resolveOrganizationBranch } from '@/features/receipts/utils/resolve-organization-branch';
import {
  formatReceiptPaymentMethod,
  formatReceiptRemarks,
} from '@/features/receipts/services/receipt-formatters';

export { formatReceiptPaymentMethod, formatReceiptRemarks };

export type ReceiptPdfItem = BillResourceContent['items'][number] & {
  periodId?: string;
  billingPeriodType?: string;
  fiscalYear?: string;
  remarks?: string;
  billingYears?: number;
  rate?: number;
  quantity?: number;
  count?: number;
  periods?: ReadonlyArray<{ periodId?: string; amount?: number }>;
};

export interface ConsolidatedReceiptRow {
  sn: string;
  baseTitle: string;
  description: string;
  units: number;
  unitsFormatted: string;
  unitRate: number;
  totalAmount: number;
  rateFormatted: string;
  amountFormatted: string;
  remarks: string;
}

type ReceiptPeriodKind = 'YEARLY' | 'MONTHLY' | 'ONE_TIME';

function canonicalizeItemFiscalYear(raw?: string | null): string {
  const trimmed = toEnglishDigits((raw ?? '').trim());
  if (!trimmed) return '';
  const fyMatch = /^(\d{4})\s*\/\s*(\d{2}|\d{4})$/u.exec(trimmed);
  if (fyMatch) {
    const startYear = fyMatch[1];
    const endPart = fyMatch[2].slice(-2);
    return `${startYear}/${endPart}`;
  }
  return trimmed;
}

function deriveFiscalYearFromPeriodId(periodId?: string | null): string {
  const trimmed = toEnglishDigits((periodId ?? '').trim());
  if (!trimmed) return '';
  const fyMatch = /^(\d{4})\s*\/\s*(\d{2}|\d{4})$/u.exec(trimmed);
  if (fyMatch) {
    return `${fyMatch[1]}/${fyMatch[2].slice(-2)}`;
  }
  const monthMatch = /^(\d{4})\s*[-/]\s*(\d{1,2})$/u.exec(trimmed);
  if (monthMatch) {
    const year = Number.parseInt(monthMatch[1], 10);
    const month = Number.parseInt(monthMatch[2], 10);
    if (Number.isFinite(year) && year >= 2050 && month >= 1 && month <= 12) {
      const startYear = month >= 4 ? year : year - 1;
      return `${startYear}/${String((startYear + 1) % 100).padStart(2, '0')}`;
    }
  }
  return '';
}

function detectReceiptPeriodKind(item: ReceiptPdfItem): ReceiptPeriodKind {
  const periodType = (item.billingPeriodType ?? '').trim().toUpperCase();
  const periodField = (item.period ?? '').toString().trim().toUpperCase();
  const frequency = (item.frequency ?? '').trim().toUpperCase();
  const billingMonths = Number.isFinite(item.billingMonths) && (item.billingMonths ?? 0) > 0
    ? Math.floor(item.billingMonths ?? 0)
    : 0;
  const billingYears = Number.isFinite(item.billingYears) && (item.billingYears ?? 0) > 0
    ? Math.floor(item.billingYears ?? 0)
    : 0;
  const hasPeriodsArr = Array.isArray(item.periods) && item.periods.length > 0;
  const periodId = toEnglishDigits((item.periodId ?? '').trim());
  const hasFyPeriodId = /^(\d{4})\s*\/\s*(\d{2}|\d{4})$/u.test(periodId);
  const hasMonthPeriodId = /^(\d{4})\s*[-/]\s*(\d{1,2})$/u.test(periodId);
  const title = item.title.trim();
  const isExplicitMonthly = periodType === 'MONTH' || periodType === 'MONTHLY' || periodField === 'MONTH' || billingMonths >= 1;

  if (
    periodType === 'YEAR'
    || periodType === 'YEARLY'
    || periodType === 'ANNUAL'
    || periodType === 'FISCAL_YEAR'
    || periodField === 'FISCAL_YEAR'
    || billingYears >= 1
    || (!isExplicitMonthly && item.validity === 'END_OF_FISCAL_YEAR' && frequency !== 'ONE_TIME')
    || (!isExplicitMonthly && hasFyPeriodId)
    || (!isExplicitMonthly && frequency !== 'ONE_TIME' && (title.includes('वार्षिक') || title.includes('बार्षिक')))
  ) {
    return 'YEARLY';
  }
  if (
    isExplicitMonthly
    || (frequency !== 'ONE_TIME' && (hasMonthPeriodId || hasPeriodsArr))
  ) {
    return 'MONTHLY';
  }
  return 'ONE_TIME';
}

export function consolidateReceiptItems(
  items: readonly ReceiptPdfItem[],
  billFiscalYear?: string,
): ConsolidatedReceiptRow[] {
  const canonicalBillFy = canonicalizeItemFiscalYear(billFiscalYear);
  const groups: Array<{
    baseTitle: string;
    kind: ReceiptPeriodKind;
    unitRate: number;
    totalUnits: number;
    totalAmount: number;
    fiscalYear: string;
    remarks: string[];
  }> = [];
  const indexByKey = new Map<string, number>();

  for (const item of items) {
    const baseTitle = item.title.trim().replace(/\s+/gu, ' ') || '—';
    const normalizedTitle = baseTitle.toLocaleLowerCase();
    const identityKey = (item.feeHeadId ?? '').trim().toLocaleLowerCase() || normalizedTitle;
    const kind = detectReceiptPeriodKind(item);
    const periodsLen = Array.isArray(item.periods) && item.periods.length > 0 ? item.periods.length : 0;
    const billingMonths = Number.isFinite(item.billingMonths) && (item.billingMonths ?? 0) > 0
      ? Math.floor(item.billingMonths ?? 0)
      : 0;
    const billingYears = Number.isFinite(item.billingYears) && (item.billingYears ?? 0) > 0
      ? Math.floor(item.billingYears ?? 0)
      : 0;
    const rawCount = item.quantity ?? item.count;
    const oneTimeCount = Number.isFinite(rawCount) && (rawCount ?? 0) >= 1
      ? Math.floor(rawCount ?? 1)
      : 1;
    const units = kind === 'MONTHLY'
      ? (billingMonths >= 1 ? billingMonths : (periodsLen >= 1 ? periodsLen : 1))
      : kind === 'YEARLY'
        ? (billingYears >= 1 ? billingYears : (periodsLen >= 1 ? periodsLen : 1))
        : oneTimeCount;

    const itemAmount = Number.isFinite(item.amount)
      ? item.amount
      : Array.isArray(item.periods)
        ? item.periods.reduce((sum, period) => sum + (Number.isFinite(period.amount) ? (period.amount ?? 0) : 0), 0)
        : 0;
    const unitRate = Number.isFinite(item.rate)
      ? (item.rate ?? 0)
      : (units > 1 ? itemAmount / units : itemAmount);
    const unitRatePaisa = Math.round(unitRate * 100);
    const itemFiscalYear = canonicalizeItemFiscalYear(item.fiscalYear)
      || deriveFiscalYearFromPeriodId(item.periodId)
      || canonicalBillFy;
    const remark = (item.remarks ?? item.note ?? '').trim();

    const key = `${identityKey}|${kind}|${unitRatePaisa}|${itemFiscalYear}`;
    const existingIndex = indexByKey.get(key);
    if (existingIndex !== undefined) {
      const existing = groups[existingIndex];
      existing.totalUnits += units;
      existing.totalAmount += itemAmount;
      if (remark && !existing.remarks.includes(remark)) {
        existing.remarks.push(remark);
      }
    } else {
      indexByKey.set(key, groups.length);
      groups.push({
        baseTitle,
        kind,
        unitRate,
        totalUnits: units,
        totalAmount: itemAmount,
        fiscalYear: itemFiscalYear,
        remarks: remark ? [remark] : [],
      });
    }
  }

  const distinctFiscalYears = new Set(groups.map((group) => group.fiscalYear).filter(Boolean));
  const hasMultipleFiscalYears = distinctFiscalYears.size > 1;

  return groups.map((group, index) => {
    const unitCountNp = toNepaliDigits(String(group.totalUnits));
    let description = group.baseTitle;
    if (group.kind === 'YEARLY') {
      if (group.totalUnits > 1) {
        const suffix = `(${unitCountNp} वर्ष)`;
        description = group.baseTitle.includes(suffix) ? group.baseTitle : `${group.baseTitle} ${suffix}`;
      } else if (!/\(\s*(?:बार्षिक|वार्षिक)\s*\)/u.test(group.baseTitle)) {
        description = `${group.baseTitle} (बार्षिक)`;
      }
    } else if (group.kind === 'MONTHLY') {
      const suffix = `(${unitCountNp} महिना)`;
      description = group.baseTitle.includes(suffix) ? group.baseTitle : `${group.baseTitle} ${suffix}`;
    } else if (group.totalUnits > 1) {
      const suffix = `(${unitCountNp})`;
      description = group.baseTitle.includes(suffix) ? group.baseTitle : `${group.baseTitle} ${suffix} (० महिना)`;
    } else if (!/\(\s*[०0]\s*महिना\s*\)/u.test(group.baseTitle)) {
      description = `${group.baseTitle} (० महिना)`;
    }

    const fyLabel = group.fiscalYear ? toNepaliDigits(group.fiscalYear) : '';
    const includeFy = Boolean(
      fyLabel
      && (group.kind === 'YEARLY' || hasMultipleFiscalYears || (canonicalBillFy && group.fiscalYear !== canonicalBillFy)),
    );
    const remarkParts: string[] = [];
    if (includeFy && !group.remarks.includes(fyLabel)) {
      remarkParts.push(fyLabel);
    }
    remarkParts.push(...group.remarks);

    return {
      sn: formatReceiptSerialNumber(index + 1),
      baseTitle: group.baseTitle,
      description,
      units: group.totalUnits,
      unitsFormatted: unitCountNp,
      unitRate: group.unitRate,
      totalAmount: group.totalAmount,
      rateFormatted: formatDocumentCurrency(group.unitRate),
      amountFormatted: formatDocumentCurrency(group.totalAmount),
      remarks: remarkParts.join(', '),
    };
  });
}

export function formatReceiptCombinedRemarks(
  paymentMethod?: string | null,
  note?: string | null,
): string {
  const paymentLabel = formatReceiptPaymentMethod(paymentMethod);
  const rawNote = formatReceiptRemarks(note);
  const notePart = rawNote === '—' ? '' : rawNote;
  if (paymentLabel && notePart) {
    return paymentLabel === notePart ? paymentLabel : `${paymentLabel} | ${notePart}`;
  }
  return paymentLabel || notePart || '—';
}

export const RECEIPT_PAGE_WIDTH_PT = 595.28;
export const RECEIPT_PAGE_HEIGHT_PT = 419.53;
export const RECEIPT_A4_PAGE_WIDTH_PT = 841.89;
export const RECEIPT_A4_PAGE_HEIGHT_PT = 595.28;
const PAGE_WIDTH = RECEIPT_PAGE_WIDTH_PT;
const PAGE_HEIGHT = RECEIPT_PAGE_HEIGHT_PT;
const MARGIN = 20;
const LUMBINI_MARGIN = 16;
const DETAIL_FONT_SIZE = 8.5;
const BODY_COLOR = rgb(0.04, 0.04, 0.04);
const LINE_COLOR = rgb(0.08, 0.08, 0.08);
const LUMBINI_PRIMARY = rgb(0.141, 0.278, 0.561);
const LUMBINI_BORDER = rgb(0.678, 0.725, 0.808);
const LUMBINI_HEADER_BG = rgb(0.929, 0.945, 0.973);
const WHITE_COLOR = rgb(1, 1, 1);
export const HEADER_RULE_THICKNESS = 1.15;
export const SUBHEADER_RULE_THICKNESS = 1.0;
export const BOX_BORDER_THICKNESS = 0.95;
export const SIGNATURE_LINE_THICKNESS = 0.65;
export const RECEIPT_CONTACTS_RIGHT_BORDER_MARGIN_PT = 1.5 * 72;
const SUMMARY_BOX_GAP = 5;
const DEVANAGARI_CHAR = /[\u0900-\u097F\u200C\u200D]/u;

export function buildReceiptPdfFilename(receiptNumber: string): string {
  const sanitized = receiptNumber.trim().replace(/[^\w.-]+/gu, '-').replace(/^-+|-+$/gu, '');
  return `receipt-${sanitized || 'bill'}.pdf`;
}

function sanitizeLatinForWinAnsi(text: string): string {
  return text
    .replace(/\u00A0/gu, ' ')
    .replace(/[\u2013\u2014]/gu, '-')
    .replace(/[\u2018\u2019]/gu, "'")
    .replace(/[\u201C\u201D]/gu, '"')
    .replace(/\u2026/gu, '...')
    .replace(/\u20B9/gu, 'Rs.')
    .replace(/[\u200B-\u200F\uFEFF]/gu, '')
    .replace(/[^\x20-\x7E\xA0-\xFF]/gu, '-');
}

export type ReceiptAssetLoader = (assetPath: string, name: string) => Promise<Uint8Array>;

export interface ReceiptPdfOptions {
  voided?: boolean;
  branding?: Partial<CompanyBrandingOptions>;
  branches?: readonly OrganizationBranch[];
  showCopyLabel?: boolean;
  copyNumberStart?: number;
  loadAsset: ReceiptAssetLoader;
}

type ReceiptFonts = {
  nepali: PDFFont;
  latin: PDFFont;
  latinBold: PDFFont;
};

type TextSegment = { text: string; font: PDFFont };

function segments(text: string, fonts: ReceiptFonts, bold = false): TextSegment[] {
  const result: TextSegment[] = [];
  let current = '';
  let devanagari: boolean | null = null;

  for (const character of text) {
    const isDevanagari = DEVANAGARI_CHAR.test(character);
    if (devanagari !== null && isDevanagari !== devanagari) {
      result.push({
        text: devanagari ? fontasyFromUnicode(current) : sanitizeLatinForWinAnsi(current),
        font: devanagari ? fonts.nepali : (bold ? fonts.latinBold : fonts.latin),
      });
      current = '';
    }
    current += character;
    devanagari = isDevanagari;
  }
  if (current) {
    result.push({
      text: devanagari ? fontasyFromUnicode(current) : sanitizeLatinForWinAnsi(current),
      font: devanagari ? fonts.nepali : (bold ? fonts.latinBold : fonts.latin),
    });
  }
  return result;
}

function textWidth(text: string, size: number, fonts: ReceiptFonts, bold = false): number {
  return segments(text, fonts, bold).reduce((width, segment) => width + segment.font.widthOfTextAtSize(segment.text, size), 0);
}

function splitTextClusters(text: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('ne', { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (part) => part.segment);
  }
  return text.match(/\P{M}\p{M}*/gu) ?? Array.from(text);
}

function appendWrappedToken(
  lines: string[],
  currentLine: string,
  token: string,
  maxWidth: number,
  size: number,
  fonts: ReceiptFonts,
  bold: boolean,
): string {
  const candidate = currentLine ? `${currentLine} ${token}` : token;
  if (textWidth(candidate, size, fonts, bold) <= maxWidth) {
    return candidate;
  }
  if (currentLine) {
    lines.push(currentLine);
  }
  if (textWidth(token, size, fonts, bold) <= maxWidth) {
    return token;
  }

  let chunk = '';
  for (const cluster of splitTextClusters(token)) {
    const nextChunk = `${chunk}${cluster}`;
    if (chunk && textWidth(nextChunk, size, fonts, bold) > maxWidth) {
      lines.push(chunk);
      chunk = cluster;
    } else {
      chunk = nextChunk;
    }
  }
  return chunk;
}

function wrapText(text: string, maxWidth: number, size: number, fonts: ReceiptFonts, bold = false): string[] {
  const words = text.trim().split(/\s+/u).filter(Boolean);
  if (!words.length) return [''];

  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    line = appendWrappedToken(lines, line, word, maxWidth, size, fonts, bold);
  }
  if (line) lines.push(line);
  return lines;
}

function drawLineText(
  page: PDFPage,
  text: string,
  x: number,
  top: number,
  size: number,
  fonts: ReceiptFonts,
  bold = false,
  color = BODY_COLOR,
): void {
  let cursorX = x;
  const y = page.getHeight() - top - size;
  for (const segment of segments(text, fonts, bold)) {
    page.drawText(segment.text, {
      x: cursorX,
      y,
      size,
      font: segment.font,
      color,
    });
    if (bold && segment.font === fonts.nepali) {
      page.drawText(segment.text, {
        x: cursorX + 0.25,
        y,
        size,
        font: segment.font,
        color,
      });
    }
    cursorX += segment.font.widthOfTextAtSize(segment.text, size);
  }
}

function drawWrappedText(
  page: PDFPage,
  text: string,
  x: number,
  top: number,
  maxWidth: number,
  size: number,
  fonts: ReceiptFonts,
  bold = false,
  color = BODY_COLOR,
): number {
  const lineHeight = Math.max(10, Math.ceil(size + 3));
  const lines = wrapText(text, maxWidth, size, fonts, bold);
  lines.forEach((line, index) => drawLineText(page, line, x, top + index * lineHeight, size, fonts, bold, color));
  return lines.length * lineHeight;
}

function drawRightText(page: PDFPage, text: string, rightX: number, top: number, size: number, fonts: ReceiptFonts, bold = false, color = BODY_COLOR): void {
  drawLineText(page, text, rightX - textWidth(text, size, fonts, bold), top, size, fonts, bold, color);
}

function drawCenteredText(page: PDFPage, text: string, centerX: number, top: number, size: number, fonts: ReceiptFonts, bold = false, color = BODY_COLOR): void {
  drawLineText(page, text, centerX - textWidth(text, size, fonts, bold) / 2, top, size, fonts, bold, color);
}

async function loadFonts(pdf: PDFDocument, loadAsset: ReceiptAssetLoader): Promise<ReceiptFonts> {
  const fontasy = await loadAsset('/fonts/Fontasy_Himali_TT.ttf', 'Fontasy Nepali font');
  pdf.registerFontkit(fontkit);
  const embeddedFontasy = await pdf.embedFont(fontasy, { subset: true });
  return {
    nepali: embeddedFontasy,
    latin: await pdf.embedFont(StandardFonts.Helvetica),
    latinBold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
}

function isPngBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 4
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47;
}

function isJpegBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 3
    && bytes[0] === 0xff
    && bytes[1] === 0xd8
    && bytes[2] === 0xff;
}

async function embedLogoBytes(pdf: PDFDocument, bytes: Uint8Array): Promise<PDFImage> {
  if (isPngBytes(bytes)) return pdf.embedPng(bytes);
  if (isJpegBytes(bytes)) return pdf.embedJpg(bytes);
  throw new Error('Unsupported logo image format for PDF embedding.');
}

async function loadLogo(
  pdf: PDFDocument,
  loadAsset: ReceiptAssetLoader,
  logoUrl?: string,
  allowNarayaniFallback = true,
): Promise<PDFImage | null> {
  const trimmedUrl = logoUrl?.trim();
  const candidate = trimmedUrl || (allowNarayaniFallback ? '/narayani-logo.jpeg' : '');
  if (!candidate) {
    return null;
  }
  try {
    const bytes = await loadAsset(candidate, 'receipt logo');
    return await embedLogoBytes(pdf, bytes);
  } catch (err) {
    if (!allowNarayaniFallback) {
      return null;
    }
    if (candidate === '/narayani-logo.jpeg') {
      throw err;
    }
    const fallbackBytes = await loadAsset('/narayani-logo.jpeg', 'receipt logo');
    return embedLogoBytes(pdf, fallbackBytes);
  }
}

function drawRule(page: PDFPage, yFromTop: number, color = LINE_COLOR, thickness = SUBHEADER_RULE_THICKNESS): void {
  page.drawLine({
    start: { x: MARGIN, y: page.getHeight() - yFromTop },
    end: { x: PAGE_WIDTH - MARGIN, y: page.getHeight() - yFromTop },
    thickness,
    color,
  });
}

function drawLogo(page: PDFPage, logo: PDFImage, x: number, top: number, size: number): void {
  const scale = Math.min(size / logo.width, size / logo.height);
  const width = logo.width * scale;
  const height = logo.height * scale;
  page.drawImage(logo, {
    x: x + (size - width) / 2,
    y: page.getHeight() - top - size + (size - height) / 2,
    width,
    height,
  });
}

function drawWatermarkLogo(page: PDFPage, logo: PDFImage, centerX: number, centerYFromTop: number, size: number): void {
  const scale = Math.min(size / logo.width, size / logo.height);
  const width = logo.width * scale;
  const height = logo.height * scale;
  page.drawImage(logo, {
    x: centerX - width / 2,
    y: page.getHeight() - centerYFromTop - height / 2,
    width,
    height,
    opacity: 0.08,
  });
}

function drawCellText(
  page: PDFPage,
  text: string,
  x: number,
  top: number,
  width: number,
  height: number,
  size: number,
  fonts: ReceiptFonts,
  align: 'left' | 'center' | 'right' = 'left',
  bold = false,
  color = BODY_COLOR,
): void {
  const lines = wrapText(text, width - 10, size, fonts, bold);
  const lineHeight = size + 3;
  const textHeight = lines.length * lineHeight;
  const verticalOffset = Math.max(3, (height - textHeight) / 2);
  lines.forEach((line, index) => {
    const lineWidth = textWidth(line, size, fonts, bold);
    const textX = align === 'center'
      ? x + (width - lineWidth) / 2
      : align === 'right'
        ? x + width - lineWidth - 6
        : x + 6;
    drawLineText(page, line, textX, top + verticalOffset + index * lineHeight, size, fonts, bold, color);
  });
}

function drawTableRow(
  page: PDFPage,
  top: number,
  height: number,
  widths: number[],
  values: Array<{ text: string; align?: 'left' | 'center' | 'right'; bold?: boolean }>,
  fonts: ReceiptFonts,
  header = false,
  verticalBordersOnly = false,
): number {
  let x = MARGIN;
  const bottomY = page.getHeight() - top - height;
  widths.forEach((width, index) => {
    if (!verticalBordersOnly) {
      page.drawRectangle({
        x,
        y: bottomY,
        width,
        height,
        borderColor: LINE_COLOR,
        borderWidth: BOX_BORDER_THICKNESS,
      });
    }
    const value = values[index];
    if (value) drawCellText(page, value.text, x, top, width, height, header ? 8.5 : 8.2, fonts, value.align, header || value.bold);
    x += width;
  });
  if (verticalBordersOnly) {
    let borderX = MARGIN;
    page.drawLine({
      start: { x: borderX, y: bottomY },
      end: { x: borderX, y: bottomY + height },
      thickness: BOX_BORDER_THICKNESS,
      color: LINE_COLOR,
    });
    widths.forEach((width) => {
      borderX += width;
      page.drawLine({
        start: { x: borderX, y: bottomY },
        end: { x: borderX, y: bottomY + height },
        thickness: BOX_BORDER_THICKNESS,
        color: LINE_COLOR,
      });
    });
  }
  return top + height;
}

type LabeledDetail = {
  label: string;
  value: string;
};

function splitLabeledDetail(
  entry: LabeledDetail,
  maxWidth: number,
  size: number,
  fonts: ReceiptFonts,
  fixedLabelOffset?: number,
): {
  labelOffset: number;
  valueLines: string[];
} {
  const labelPrefix = entry.label ? `${entry.label} ` : '';
  const naturalOffset = labelPrefix ? textWidth(labelPrefix, size, fonts) : 0;
  const labelOffset = entry.label
    ? Math.max(naturalOffset, fixedLabelOffset ?? 0)
    : 0;
  const valueMaxWidth = Math.max(40, maxWidth - labelOffset);
  return {
    labelOffset,
    valueLines: wrapText(entry.value, valueMaxWidth, size, fonts),
  };
}

function measureLabeledDetailHeight(
  entry: LabeledDetail,
  maxWidth: number,
  size: number,
  fonts: ReceiptFonts,
  fixedLabelOffset?: number,
): number {
  const lineHeight = Math.max(10, Math.ceil(size + 3));
  const { valueLines } = splitLabeledDetail(entry, maxWidth, size, fonts, fixedLabelOffset);
  return Math.max(12, Math.max(lineHeight + 1, valueLines.length * lineHeight));
}

function drawLabeledDetail(
  page: PDFPage,
  entry: LabeledDetail,
  x: number,
  top: number,
  maxWidth: number,
  size: number,
  fonts: ReceiptFonts,
  fixedLabelOffset?: number,
): number {
  const lineHeight = Math.max(10, Math.ceil(size + 3));
  const { labelOffset, valueLines } = splitLabeledDetail(entry, maxWidth, size, fonts, fixedLabelOffset);
  if (entry.label) {
    drawLineText(page, entry.label, x, top, size, fonts);
  }
  valueLines.forEach((line, index) => {
    drawLineText(page, line, x + labelOffset, top + index * lineHeight, size, fonts);
  });
  return Math.max(12, Math.max(lineHeight + 1, valueLines.length * lineHeight));
}

export function formatReceiptFiscalYear(fiscalYearName?: string, fiscalYear?: string): string {
  const raw = (fiscalYearName || fiscalYear || '').trim();
  return raw ? toNepaliDigits(raw) : '';
}

export function formatReceiptBillNumber(receiptNumber: string, branchCode?: string): string {
  const trimmed = receiptNumber.trim();
  if (!trimmed) return '';
  const dotIndex = trimmed.lastIndexOf('.');
  if (dotIndex !== -1) {
    const prefix = trimmed.slice(0, dotIndex).trim();
    const suffix = trimmed.slice(dotIndex + 1).trim();
    return toNepaliDigits(prefix ? `${prefix}.${suffix}` : suffix);
  }
  const normalizedBranchCode = branchCode?.trim().replace(/\.+$/u, '');
  if (normalizedBranchCode) {
    return toNepaliDigits(`${normalizedBranchCode}.${trimmed}`);
  }
  return toNepaliDigits(trimmed);
}

function receiptLayout(bill: SavedBill, fonts: ReceiptFonts) {
  const innerWidth = PAGE_WIDTH - MARGIN * 2;
  const leftDetailWidth = innerWidth * 0.54;
  const rightDetailWidth = innerWidth - leftDetailWidth;
  const isGeneralBill = bill.content.billingType === 'GENERAL';
  const customerName = bill.content.customer?.name || bill.content.vehicle.ownerName || '—';
  const customerPhone = bill.content.customer?.phone || bill.content.vehicle.smsPhone || bill.content.vehicle.phone;
  const customerAddress = bill.content.customer?.address || bill.content.vehicle.address || '—';
  const ownerLines = getBillOwnerDisplayLines(
    bill.content.vehicle.ownerName,
    bill.content.vehicle.operatorName,
    customerPhone,
  );
  const detailRows: ReadonlyArray<readonly [LabeledDetail, LabeledDetail | null, number, number]> = [
    ...(isGeneralBill
      ? [[
          { label: 'सदस्यको नाम:', value: `${customerName}${customerPhone ? ` (${customerPhone})` : ''}` },
          { label: 'ठेगाना:', value: customerAddress },
          leftDetailWidth,
          rightDetailWidth,
        ] as const]
      : ownerLines.map((line, index) => [
          { label: line.label, value: `${line.name}${line.suffix}` },
          index === 0 ? { label: 'ठेगाना:', value: customerAddress } : null,
          index === 0 ? leftDetailWidth : innerWidth,
          index === 0 ? rightDetailWidth : 0,
        ] as const)),
    ...(isGeneralBill
      ? bill.content.customer?.panNumber
        ? [[{ label: 'पान नं.:', value: toNepaliDigits(bill.content.customer.panNumber) }, null, innerWidth, 0] as const]
        : []
      : [[
          {
            label: 'सवारी नं.:',
            value: `${bill.content.vehicle.vehicleNumber || '—'}${bill.content.vehicle.vehicleType ? ` (${bill.content.vehicle.vehicleType})` : ''}`,
          },
          null,
          innerWidth,
          0,
        ] as const]),
    [
      {
        label: 'आर्थिक वर्ष:',
        value: `${formatReceiptFiscalYear(bill.content.fiscalYearName, bill.content.fiscalYear)}${bill.content.periodStart || bill.content.periodEnd
          ? ` को लागि मिति ${formatDocumentNepaliDate(bill.content.periodStart)} देखि ${formatDocumentNepaliDate(bill.content.periodEnd)} सम्म`
          : ''}${isGeneralBill ? '' : ' संघको नियमानुसार रकम प्राप्त भयो'}`,
      },
      null,
      innerWidth,
      0,
    ],
  ];

  const leftLabelOffset = Math.max(
    0,
    ...detailRows.map(([leftEntry]) => (
      leftEntry.label ? textWidth(`${leftEntry.label} `, DETAIL_FONT_SIZE, fonts) : 0
    )),
  );

  let top = 115;
  for (const [leftEntry, rightEntry, leftWidth, rightWidth] of detailRows) {
    const leftHeight = measureLabeledDetailHeight(leftEntry, leftWidth - 16, DETAIL_FONT_SIZE, fonts, leftLabelOffset);
    const rightHeight = rightEntry ? measureLabeledDetailHeight(rightEntry, rightWidth - 10, DETAIL_FONT_SIZE, fonts) : 0;
    top += Math.max(leftHeight, rightHeight) + 2;
  }
  const tableTop = top + 1;
  const widths = [32, innerWidth - 32 - 72 - 72 - 84, 72, 72, 84];
  const consolidatedItems = consolidateReceiptItems(
    bill.content.items as readonly ReceiptPdfItem[],
    bill.content.fiscalYearName || bill.content.fiscalYear,
  );
  const totalRowHeight = Math.max(
    19,
    bill.content.billingType !== 'GENERAL' && bill.content.vehicle.route
      ? wrapText(bill.content.vehicle.route, widths[1] - 10, 8, fonts).length * 11 + 5
      : 19,
  );
  const itemRows = consolidatedItems.map((item) => Math.max(
    18,
    wrapText(item.description, widths[1] - 10, 8.2, fonts).length * 11 + 6,
    item.remarks ? wrapText(item.remarks, widths[4] - 10, 8.2, fonts).length * 11 + 6 : 18,
  ));
  const tableEnd = tableTop + 18
    + itemRows.reduce((sum, height) => sum + height, 0)
    + (bill.content.discount > 0 ? 18 : 0)
    + totalRowHeight;
  const amountWordsText = `अक्षरेपी: ${formatAmountInNepaliWords(bill.content.total)} ।`;
  const remarksLabelText = `कैफियत: ${formatReceiptCombinedRemarks(bill.content.paymentMethod, isGeneralBill ? '' : bill.content.note)}`;
  const remarkRows = [
    Math.max(16, wrapText(amountWordsText, innerWidth - 12, 8.2, fonts, true).length * 11 + 5),
    Math.max(16, wrapText(remarksLabelText, innerWidth - 12, 8.2, fonts).length * 11 + 5),
  ];
  const remarksEnd = tableEnd + SUMMARY_BOX_GAP + remarkRows.reduce((sum, height) => sum + height, 0);
  const signatureTop = Math.max(remarksEnd + 34, PAGE_HEIGHT - 54);
  return {
    widths,
    detailRows,
    leftLabelOffset,
    tableTop,
    tableEnd,
    consolidatedItems,
    itemRows,
    totalRowHeight,
    remarkRows,
    amountWordsText,
    remarksLabelText,
    signatureTop,
    pageHeight: Math.max(PAGE_HEIGHT, signatureTop + 54),
  };
}

function drawReceiptFooter(
  page: PDFPage,
  bill: SavedBill,
  fonts: ReceiptFonts,
  signatureTop: number,
  viewedAt: string,
  footerNote?: string,
): void {
  const centerX = PAGE_WIDTH / 2;
  const sideInset = 8;
  const signatureWidth = 82;
  const leftSignatureX = MARGIN + sideInset;
  const rightEdge = PAGE_WIDTH - MARGIN - sideInset;
  const rightSignatureX = rightEdge - signatureWidth;
  const signatureLineY = page.getHeight() - signatureTop + 2;
  const detailsTop = signatureTop + 14;
  const details = getBillFooterDetails(bill.content, viewedAt);

  page.drawLine({
    start: { x: leftSignatureX, y: signatureLineY },
    end: { x: leftSignatureX + signatureWidth, y: signatureLineY },
    thickness: SIGNATURE_LINE_THICKNESS,
    color: LINE_COLOR,
  });
  page.drawLine({
    start: { x: rightSignatureX, y: signatureLineY },
    end: { x: rightEdge, y: signatureLineY },
    thickness: SIGNATURE_LINE_THICKNESS,
    color: LINE_COLOR,
  });
  drawLineText(page, BILL_FOOTER_LABELS.payerSignature, leftSignatureX, signatureTop, 8.2, fonts, true);
  drawRightText(page, BILL_FOOTER_LABELS.receiverSignature, rightEdge, signatureTop, 8.2, fonts, true);
  drawLineText(page, details.date, leftSignatureX, detailsTop, 7.5, fonts);
  drawCenteredText(page, details.time, centerX, detailsTop, 7.5, fonts);
  drawRightText(page, details.issuedBy, rightEdge, detailsTop, 7.5, fonts);
  if (footerNote?.trim()) {
    drawCenteredText(page, footerNote.trim(), centerX, signatureTop + 26, 7.2, fonts);
  }
}

export function resolveReceiptContacts(
  brand: Pick<CompanyBrandingOptions, 'showBranchContacts' | 'contactBranches'>,
): readonly OrganizationBranch[] {
  if (brand.showBranchContacts === false) return [];
  return (brand.contactBranches ?? [])
    .map((entry) => ({
      name: entry.name.trim(),
      phoneNumbers: entry.phoneNumbers
        .map((phone) => phone.trim())
        .filter(Boolean),
    }))
    .filter((entry) => entry.phoneNumbers.length > 0);
}

function formatLumbiniContactLines(contacts: readonly OrganizationBranch[]): string[] {
  if (contacts.length === 0) return [];
  if (contacts.length === 1) {
    return contacts[0].phoneNumbers.map((phone, index) => (
      `${index === 0 ? 'फोन' : '"'} : ${toNepaliDigits(phone)}`
    ));
  }
  return contacts.map(({ name, phoneNumbers }) => {
    const phones = phoneNumbers.map((phone) => toNepaliDigits(phone)).join(', ');
    return name ? `${name}: ${phones}` : phones;
  });
}

function lumbiniReceiptLayout(
  bill: SavedBill,
  fonts: ReceiptFonts,
  brand: CompanyBrandingOptions,
) {
  const content = bill.content;
  const innerWidth = PAGE_WIDTH - LUMBINI_MARGIN * 2;
  const isGeneralBill = content.billingType === 'GENERAL';
  const frameTop = 14;
  const logoCellWidth = 92;
  const contactCellWidth = 148;
  const centerCellWidth = innerWidth - logoCellWidth - contactCellWidth;

  const englishLines = brand.organizationNameEnglish?.trim()
    ? wrapText(brand.organizationNameEnglish.trim(), centerCellWidth - 14, 9.2, fonts)
    : [];
  const addressLines = brand.officeAddress?.trim()
    ? wrapText(brand.officeAddress.trim(), centerCellWidth - 14, 8.8, fonts)
    : [];
  const emailLine = brand.email?.trim() ? `Email: ${brand.email.trim()}` : '';
  const contactLines = formatLumbiniContactLines(resolveReceiptContacts(brand));

  const centerTextHeight = 8
    + (brand.showRegistrationNumber !== false && brand.registrationNumber ? 10.5 : 0)
    + 20
    + englishLines.length * 12
    + addressLines.length * 11.5
    + (emailLine ? 10.5 : 0)
    + 8;
  const contactTextHeight = contactLines.length > 0 ? 8 + 13 + contactLines.length * 11.5 + 8 : 0;
  const headerHeight = Math.max(76, centerTextHeight, contactTextHeight);

  const metaStripTop = frameTop + headerHeight;
  const metaStripHeight = 20;
  const infoStartTop = metaStripTop + metaStripHeight + 8;

  const customerName = content.customer?.name || content.vehicle.ownerName || '—';
  const customerPhone = content.customer?.phone || content.vehicle.smsPhone || content.vehicle.phone || '—';
  const customerAddress = content.customer?.address || content.vehicle.address || '—';
  const ownerLines = getBillOwnerDisplayLines(
    content.vehicle.ownerName,
    content.vehicle.operatorName,
    customerPhone === '—' ? '' : customerPhone,
  );
  const infoRows: LabeledDetail[] = [
    ...(isGeneralBill
      ? [{ label: 'नाम:', value: customerName }]
      : ownerLines.map((line) => ({
          label: line.label === 'धनीको नाम:' ? 'नाम:' : line.label,
          value: line.name,
        }))),
    { label: 'ठेगाना:', value: customerAddress },
    { label: 'फोन नम्बर:', value: customerPhone },
    ...(isGeneralBill
      ? (content.customer?.panNumber
          ? [{ label: 'पान नं.:', value: toNepaliDigits(content.customer.panNumber) }]
          : [])
      : [{
          label: 'सवारी नं.:',
          value: `${content.vehicle.vehicleNumber || '—'}${content.vehicle.vehicleType ? ` (${content.vehicle.vehicleType})` : ''}`,
        }]),
  ];

  const infoLabelOffset = Math.max(
    54,
    ...infoRows.map((entry) => textWidth(`${entry.label} `, 7.8, fonts, true)),
  );
  const infoContentWidth = innerWidth - 24;
  let infoCursor = infoStartTop;
  for (const row of infoRows) {
    infoCursor += measureLabeledDetailHeight(row, infoContentWidth, 7.8, fonts, infoLabelOffset) + 1.5;
  }
  const periodRowTop = infoCursor + 1;
  const tableTop = periodRowTop + 16;

  const colWidths = [32, innerWidth - 20 - 32 - 44 - 74 - 74 - 90, 44, 74, 74, 90];
  const tableX = LUMBINI_MARGIN + 10;
  const consolidatedItems = consolidateReceiptItems(
    content.items as readonly ReceiptPdfItem[],
    content.fiscalYearName || content.fiscalYear,
  );
  const itemRowHeights = consolidatedItems.map((item) => Math.max(
    19,
    wrapText(item.baseTitle, colWidths[1] - 10, 7.6, fonts).length * 10.5 + 7,
    item.remarks ? wrapText(item.remarks, colWidths[5] - 10, 7.6, fonts).length * 10.5 + 7 : 19,
  ));
  const tableHeaderHeight = 18;
  const discountHeight = content.discount > 0 ? 17 : 0;
  const tableBottom = tableTop
    + tableHeaderHeight
    + itemRowHeights.reduce((sum, height) => sum + height, 0)
    + discountHeight;
  const totalRowTop = tableBottom + 4;
  const remarksTop = totalRowTop + 15;

  const paymentLabel = formatReceiptPaymentMethod(content.paymentMethod) || '—';
  const rawNote = isGeneralBill ? '' : formatReceiptRemarks(content.note);
  const cleanNote = rawNote === '—' ? '' : rawNote;
  const remarkLines: string[] = [
    `कैफियत: ${paymentLabel}`,
    `अक्षरेपी: ${formatAmountInNepaliWords(content.total)}।`,
    ...(cleanNote ? [`टिप्पणी: ${cleanNote}`] : []),
  ];
  const wrappedRemarkLines = remarkLines.flatMap((line) => wrapText(line, innerWidth - 24, 7.5, fonts));
  const remarksHeight = wrappedRemarkLines.length * 10.5 + 6;

  const configuredNotices = (brand.noticeLines ?? []).map((line) => line.trim()).filter(Boolean);
  const fallbackFooterLines = configuredNotices.length === 0 && brand.footerNote?.trim()
    ? [brand.footerNote.trim()]
    : [];
  const activeNoticeLines = configuredNotices.length > 0 ? configuredNotices : fallbackFooterLines;
  const noticeLabelWidth = 54;
  const noticeBodyWidth = innerWidth - noticeLabelWidth - 18;
  const wrappedNoticeBullets = activeNoticeLines.flatMap((line) => (
    wrapText(`- ${line}`, noticeBodyWidth, 6.8, fonts)
  ));
  const noticeTop = remarksTop + remarksHeight + 8;
  const noticeHeight = activeNoticeLines.length > 0
    ? Math.max(40, wrappedNoticeBullets.length * 9.2 + 12)
    : 0;
  const noticeBottom = noticeTop + noticeHeight;

  const signatureAreaTop = Math.max(
    noticeHeight > 0 ? noticeBottom + 10 : remarksTop + remarksHeight + 14,
    PAGE_HEIGHT - 14 - 52,
  );
  const signatureLineTop = signatureAreaTop + 26;
  const frameBottom = Math.max(PAGE_HEIGHT - 14, signatureLineTop + 22);

  return {
    innerWidth,
    frameTop,
    frameBottom,
    headerHeight,
    logoCellWidth,
    centerCellWidth,
    contactCellWidth,
    englishLines,
    addressLines,
    emailLine,
    contactLines,
    metaStripTop,
    metaStripHeight,
    infoStartTop,
    infoRows,
    infoLabelOffset,
    infoContentWidth,
    periodRowTop,
    tableX,
    colWidths,
    tableTop,
    tableHeaderHeight,
    tableBottom,
    consolidatedItems,
    itemRowHeights,
    discountHeight,
    totalRowTop,
    remarksTop,
    wrappedRemarkLines,
    noticeTop,
    noticeHeight,
    noticeLabelWidth,
    activeNoticeLines,
    wrappedNoticeBullets,
    hasDedicatedNotices: configuredNotices.length > 0,
    signatureAreaTop,
    signatureLineTop,
    pageHeight: Math.max(PAGE_HEIGHT, frameBottom + 14),
  };
}

function drawLumbiniReceipt(
  page: PDFPage,
  bill: SavedBill,
  fonts: ReceiptFonts,
  logo: PDFImage | null,
  copyNumber: number,
  copyCount: number,
  voided: boolean,
  brandingOverrides: Partial<CompanyBrandingOptions>,
  branches: readonly OrganizationBranch[],
  showCopyLabel: boolean,
  viewedAt: string,
): void {
  const content = bill.content;
  const brand: CompanyBrandingOptions = { ...DEFAULT_COMPANY_BRANDING, ...brandingOverrides };
  const layout = lumbiniReceiptLayout(bill, fonts, brand);
  const branch = resolveOrganizationBranch(content.branch.name, branches);
  const branchName = branch?.name || content.branch.name.trim();
  const pageHeight = page.getHeight();
  const centerX = PAGE_WIDTH / 2;

  // Outer frame
  page.drawRectangle({
    x: LUMBINI_MARGIN,
    y: pageHeight - layout.frameBottom,
    width: layout.innerWidth,
    height: layout.frameBottom - layout.frameTop,
    borderColor: LUMBINI_BORDER,
    borderWidth: 0.9,
  });

  // Subtle centered organization logo watermark behind the receipt body
  if (brand.showWatermark !== false && logo) {
    const bodyCenterY = (layout.metaStripTop + layout.metaStripHeight + layout.frameBottom) / 2;
    drawWatermarkLogo(page, logo, centerX, bodyCenterY, 235);
  }

  // 3-column header grid
  const headerBottomY = pageHeight - layout.frameTop - layout.headerHeight;
  page.drawRectangle({
    x: LUMBINI_MARGIN,
    y: headerBottomY,
    width: layout.innerWidth,
    height: layout.headerHeight,
    borderColor: LUMBINI_BORDER,
    borderWidth: 0.85,
  });
  const logoDividerX = LUMBINI_MARGIN + layout.logoCellWidth;
  const contactCellX = logoDividerX + layout.centerCellWidth;
  page.drawLine({
    start: { x: logoDividerX, y: pageHeight - layout.frameTop },
    end: { x: logoDividerX, y: headerBottomY },
    thickness: 0.8,
    color: LUMBINI_BORDER,
  });
  page.drawLine({
    start: { x: contactCellX, y: pageHeight - layout.frameTop },
    end: { x: contactCellX, y: headerBottomY },
    thickness: 0.8,
    color: LUMBINI_BORDER,
  });

  if (brand.showLogo !== false && logo) {
    const logoSize = Math.min(68, layout.headerHeight - 8);
    drawLogo(
      page,
      logo,
      LUMBINI_MARGIN + (layout.logoCellWidth - logoSize) / 2,
      layout.frameTop + (layout.headerHeight - logoSize) / 2,
      logoSize,
    );
  }

  const centerTextX = logoDividerX + 10;
  let headerCursor = layout.frameTop + 8;
  if (brand.showRegistrationNumber !== false && brand.registrationNumber) {
    drawLineText(
      page,
      `रजि.नं. ${toNepaliDigits(brand.registrationNumber)}`,
      centerTextX,
      headerCursor,
      7.2,
      fonts,
      false,
      BODY_COLOR,
    );
    headerCursor += 20;
  }
  drawLineText(page, brand.name, centerTextX, headerCursor, 13.5, fonts, true, LUMBINI_PRIMARY);
  headerCursor += 20;
  for (const line of layout.englishLines) {
    drawLineText(page, line, centerTextX, headerCursor, 9.2, fonts, false, BODY_COLOR);
    headerCursor += 12;
  }
  for (const line of layout.addressLines) {
    drawLineText(page, line, centerX, headerCursor, 8.8, fonts, false, BODY_COLOR);
    headerCursor += 11.5;
  }
  if (layout.emailLine) {
    drawLineText(page, layout.emailLine, centerTextX, headerCursor, 8.2, fonts, false, BODY_COLOR);
  }

  if (layout.contactLines.length > 0) {
    let contactCursor = layout.frameTop + 8;
    drawLineText(page, 'कार्यालय सम्पर्क :', contactCellX + 8, contactCursor, 8, fonts, true, LUMBINI_PRIMARY);
    contactCursor += 13;
    for (const line of layout.contactLines) {
      drawLineText(page, line, contactCellX + 8, contactCursor, 8.4, fonts, false, BODY_COLOR);
      contactCursor += 11.5;
    }
  }

  // Sub-header meta strip with solid blue center title pill
  const metaBottomY = pageHeight - layout.metaStripTop - layout.metaStripHeight;
  page.drawRectangle({
    x: LUMBINI_MARGIN,
    y: metaBottomY,
    width: layout.innerWidth,
    height: layout.metaStripHeight,
    borderColor: LUMBINI_BORDER,
    borderWidth: 0.85,
  });
  const pillWidth = 112;
  const pillX = centerX - pillWidth / 2;
  page.drawRectangle({
    x: pillX,
    y: metaBottomY,
    width: pillWidth,
    height: layout.metaStripHeight,
    color: LUMBINI_PRIMARY,
  });
  drawCellText(
    page,
    brand.receiptTitle?.trim() || 'नगदी रसिद',
    pillX,
    layout.metaStripTop,
    pillWidth,
    layout.metaStripHeight,
    10,
    fonts,
    'center',
    true,
    WHITE_COLOR,
  );

  const formattedBillNumber = formatReceiptBillNumber(bill.receiptNumber, content.branch.BranchCode);
  const fyLabel = formatReceiptFiscalYear(content.fiscalYearName, content.fiscalYear);
  const receiptMetaLeft = `र.नं. ${formattedBillNumber}${fyLabel ? ` (${fyLabel})` : ''}`;
  drawCellText(page, receiptMetaLeft, LUMBINI_MARGIN + 6, layout.metaStripTop, pillX - LUMBINI_MARGIN - 12, layout.metaStripHeight, 8.2, fonts, 'left', true);

  const panSuffix = brand.showPanNumber !== false && brand.panNumber
    ? ` | पान नं.: ${toNepaliDigits(brand.panNumber)}`
    : '';
  const rightMetaText = `शाखा : ${branchName || '—'}${panSuffix}`;
  drawCellText(
    page,
    rightMetaText,
    pillX + pillWidth + 8,
    layout.metaStripTop,
    PAGE_WIDTH - LUMBINI_MARGIN - (pillX + pillWidth) - 14,
    layout.metaStripHeight,
    8.2,
    fonts,
    'left',
    false,
  );

  // Customer / Vehicle details
  let infoCursor = layout.infoStartTop;
  for (const row of layout.infoRows) {
    infoCursor += drawLabeledDetail(
      page,
      row,
      LUMBINI_MARGIN + 12,
      infoCursor,
      layout.infoContentWidth,
      7.8,
      fonts,
      layout.infoLabelOffset,
    ) + 1.5;
  }

  const periodRange = content.periodStart || content.periodEnd
    ? `अवधि: ${formatDocumentNepaliDate(content.periodStart)} | ${formatDocumentNepaliDate(content.periodEnd)}`
    : '';
  if (periodRange) {
    drawLineText(page, periodRange, LUMBINI_MARGIN + 64, layout.periodRowTop, 7.8, fonts);
  }
  const dateCopySuffix = showCopyLabel && copyCount > 1
    ? ` (प्रतिलिपि ${toNepaliDigits(String(copyNumber))})`
    : '';
  drawRightText(
    page,
    `मिति: ${formatDocumentNepaliDate(content.billingDate)}${dateCopySuffix}`,
    PAGE_WIDTH - LUMBINI_MARGIN - 12,
    layout.periodRowTop,
    7.8,
    fonts,
  );

  // 6-column fee table
  const headers = ['क्र.सं.', 'शुल्क विवरण', 'अवधि', 'दर', 'रकम', 'कैफियत'];
  let tableCursor = layout.tableTop;
  let cellX = layout.tableX;
  const tableHeaderBottomY = pageHeight - tableCursor - layout.tableHeaderHeight;
  headers.forEach((label, index) => {
    const width = layout.colWidths[index];
    page.drawRectangle({
      x: cellX,
      y: tableHeaderBottomY,
      width,
      height: layout.tableHeaderHeight,
      color: LUMBINI_HEADER_BG,
      borderColor: LUMBINI_BORDER,
      borderWidth: 0.75,
    });
    drawCellText(
      page,
      label,
      cellX,
      tableCursor,
      width,
      layout.tableHeaderHeight,
      7.8,
      fonts,
      index === 1 ? 'left' : index === 3 || index === 4 ? 'right' : 'center',
      true,
    );
    cellX += width;
  });
  tableCursor += layout.tableHeaderHeight;

  layout.consolidatedItems.forEach((item, rowIndex) => {
    const rowHeight = layout.itemRowHeights[rowIndex];
    const rowBottomY = pageHeight - tableCursor - rowHeight;
    let colX = layout.tableX;
    const rowValues: Array<{ text: string; align: 'left' | 'center' | 'right' }> = [
      { text: item.sn, align: 'center' },
      { text: item.baseTitle, align: 'left' },
      { text: item.unitsFormatted, align: 'center' },
      { text: item.rateFormatted, align: 'right' },
      { text: item.amountFormatted, align: 'right' },
      { text: item.remarks, align: 'left' },
    ];
    rowValues.forEach((val, colIndex) => {
      const width = layout.colWidths[colIndex];
      page.drawRectangle({
        x: colX,
        y: rowBottomY,
        width,
        height: rowHeight,
        borderColor: LUMBINI_BORDER,
        borderWidth: 0.7,
      });
      drawCellText(page, val.text, colX, tableCursor, width, rowHeight, 7.6, fonts, val.align);
      colX += width;
    });
    tableCursor += rowHeight;
  });

  if (content.discount > 0) {
    const discountBottomY = pageHeight - tableCursor - layout.discountHeight;
    let colX = layout.tableX;
    const discountCells: Array<{ text: string; align: 'left' | 'center' | 'right' }> = [
      { text: '', align: 'center' },
      { text: 'छुट', align: 'left' },
      { text: '', align: 'center' },
      { text: `-${formatDocumentCurrency(content.discount)}`, align: 'right' },
      { text: `-${formatDocumentCurrency(content.discount)}`, align: 'right' },
      { text: '', align: 'left' },
    ];
    discountCells.forEach((val, colIndex) => {
      const width = layout.colWidths[colIndex];
      page.drawRectangle({
        x: colX,
        y: discountBottomY,
        width,
        height: layout.discountHeight,
        borderColor: LUMBINI_BORDER,
        borderWidth: 0.7,
      });
      drawCellText(page, val.text, colX, tableCursor, width, layout.discountHeight, 7.6, fonts, val.align);
      colX += width;
    });
    tableCursor += layout.discountHeight;
  }

  // Right-aligned total beneath दर and रकम columns
  const rateRightX = layout.tableX + layout.colWidths[0] + layout.colWidths[1] + layout.colWidths[2] + layout.colWidths[3] - 6;
  const amountRightX = layout.tableX + layout.colWidths[0] + layout.colWidths[1] + layout.colWidths[2] + layout.colWidths[3] + layout.colWidths[4] - 6;
  drawRightText(page, 'जम्मा रकम:', rateRightX, layout.totalRowTop, 7.8, fonts, false, BODY_COLOR);
  drawRightText(page, formatDocumentCurrency(content.total), amountRightX, layout.totalRowTop, 8.2, fonts, true, BODY_COLOR);

  // Remarks / Amount in words / Tippanee
  let remarkCursor = layout.remarksTop;
  for (const line of layout.wrappedRemarkLines) {
    drawLineText(page, line, LUMBINI_MARGIN + 10, remarkCursor, 7.5, fonts);
    remarkCursor += 10.5;
  }

  // Blue-accented नोट: box
  if (layout.noticeHeight > 0) {
    const noticeBottomY = pageHeight - layout.noticeTop - layout.noticeHeight;
    page.drawRectangle({
      x: LUMBINI_MARGIN,
      y: noticeBottomY,
      width: layout.innerWidth,
      height: layout.noticeHeight,
      borderColor: LUMBINI_BORDER,
      borderWidth: 0.85,
    });
    page.drawRectangle({
      x: LUMBINI_MARGIN,
      y: noticeBottomY,
      width: layout.noticeLabelWidth,
      height: layout.noticeHeight,
      color: LUMBINI_PRIMARY,
    });
    drawLineText(
      page,
      brand.noticeTitle?.trim() || 'नोट:',
      LUMBINI_MARGIN + 10,
      layout.noticeTop + 10,
      8.2,
      fonts,
      true,
      WHITE_COLOR,
    );
    let noticeLineCursor = layout.noticeTop + 6;
    for (const line of layout.wrappedNoticeBullets) {
      drawLineText(page, line, LUMBINI_MARGIN + layout.noticeLabelWidth + 10, noticeLineCursor, 6.8, fonts);
      noticeLineCursor += 9.2;
    }
  }

  // Signatures
  const details = getBillFooterDetails(content, viewedAt);
  const leftSigX = LUMBINI_MARGIN + 12;
  const sigWidth = 96;
  const rightEdgeX = PAGE_WIDTH - LUMBINI_MARGIN - 12;
  const rightSigX = rightEdgeX - sigWidth;
  const sigLineY = pageHeight - layout.signatureLineTop;

  drawLineText(page, 'जारी गर्ने', leftSigX, layout.signatureAreaTop, 8, fonts, true);
  drawRightText(page, 'दस्तखत गर्ने', rightEdgeX, layout.signatureAreaTop, 8, fonts, true);

  page.drawLine({
    start: { x: leftSigX, y: sigLineY },
    end: { x: leftSigX + sigWidth, y: sigLineY },
    thickness: SIGNATURE_LINE_THICKNESS,
    color: LUMBINI_BORDER,
  });
  page.drawLine({
    start: { x: rightSigX, y: sigLineY },
    end: { x: rightEdgeX, y: sigLineY },
    thickness: SIGNATURE_LINE_THICKNESS,
    color: LUMBINI_BORDER,
  });

  if (details.issuedBy) {
    drawLineText(page, details.issuedBy, leftSigX, layout.signatureLineTop + 5, 7.5, fonts);
  }
  if (layout.hasDedicatedNotices && brand.footerNote?.trim()) {
    drawCenteredText(page, brand.footerNote.trim(), centerX, layout.signatureLineTop + 10, 7, fonts);
  }

  if (voided) {
    const watermark = 'रद्द';
    const fontasyWatermark = fontasyFromUnicode(watermark);
    const watermarkSize = 72;
    page.drawText(fontasyWatermark, {
      x: centerX - fonts.nepali.widthOfTextAtSize(fontasyWatermark, watermarkSize) / 2,
      y: pageHeight - layout.tableTop - 76,
      size: watermarkSize,
      font: fonts.nepali,
      color: rgb(0.68, 0.68, 0.68),
      opacity: 0.55,
      rotate: degrees(0),
    });
  }
}

function drawReceipt(
  page: PDFPage,
  bill: SavedBill,
  fonts: ReceiptFonts,
  logo: PDFImage | null,
  copyNumber: number,
  copyCount: number,
  voided: boolean,
  brandingOverrides: Partial<CompanyBrandingOptions>,
  branches: readonly OrganizationBranch[],
  showCopyLabel: boolean,
  viewedAt: string,
): void {
  const content = bill.content;
  const innerWidth = PAGE_WIDTH - MARGIN * 2;
  const layout = receiptLayout(bill, fonts);
  const centerX = PAGE_WIDTH / 2;
  const brand = { ...DEFAULT_COMPANY_BRANDING, ...brandingOverrides };
  const layoutPreset = brand.layout ?? 'classic_standard';
  const branch = resolveOrganizationBranch(content.branch.name, branches);
  const branchName = branch?.name || content.branch.name.trim();

  if (layoutPreset === 'modern_bordered') {
    page.drawRectangle({
      x: MARGIN,
      y: page.getHeight() - 88,
      width: innerWidth,
      height: 78,
      borderColor: LINE_COLOR,
      borderWidth: 1.0,
    });
  }

  if (brand.showRegistrationNumber !== false && brand.registrationNumber) {
    drawLineText(page, `द.नं. ${brand.registrationNumber}`, MARGIN + (layoutPreset === 'modern_bordered' ? 6 : 0), 14, 7.5, fonts);
  }
  if (brand.showLogo !== false && logo) {
    drawLogo(page, logo, MARGIN + 18, 28, 48);
  }

  const contactBranches = resolveReceiptContacts(brand);
  const contactX = PAGE_WIDTH - MARGIN - RECEIPT_CONTACTS_RIGHT_BORDER_MARGIN_PT;
  const contactWidth = layoutPreset === 'modern_bordered'
    ? RECEIPT_CONTACTS_RIGHT_BORDER_MARGIN_PT - 6
    : RECEIPT_CONTACTS_RIGHT_BORDER_MARGIN_PT;
  if (contactBranches.length > 0) {
    drawLineText(page, 'सम्पर्क नम्बरहरू:', contactX, 16, 7.5, fonts, true);
    let contactTop = 27;
    for (const { name, phoneNumbers } of contactBranches) {
      const phones = phoneNumbers.map((phone) => toNepaliDigits(phone)).join(', ');
      const lineText = name ? `${name}: ${phones}` : phones;
      const consumedHeight = drawWrappedText(page, lineText, contactX, contactTop, contactWidth, 7.2, fonts);
      contactTop += Math.max(9.5, consumedHeight);
    }
  }

  drawCenteredText(page, brand.name, centerX, 14, layoutPreset === 'compact_thermal' ? 13.5 : 14.5, fonts, true);
  drawCenteredText(page, brand.officeAddress, centerX, 33, 8.5, fonts, true);
  const regionalLine = branchName ? (brand.regionalOfficeText?.trim() || '') : '';
  if (regionalLine) {
    drawCenteredText(page, regionalLine, centerX, 45, 7.5, fonts);
  }
  drawCenteredText(page, brand.organizationPurpose, centerX, 57, 8.5, fonts);
  drawCenteredText(page, brand.receiptTitle?.trim() || 'नगदी रसिद', centerX, layoutPreset === 'compact_thermal' ? 67 : 70, 11, fonts, true);
  if (layoutPreset === 'modern_bordered') {
    drawRule(page, 88, LINE_COLOR, HEADER_RULE_THICKNESS);
    drawRule(page, 90.5, LINE_COLOR, 0.7);
  } else if (layoutPreset === 'compact_thermal') {
    drawRule(page, 84, LINE_COLOR, HEADER_RULE_THICKNESS);
  } else {
    drawRule(page, 88, LINE_COLOR, HEADER_RULE_THICKNESS);
  }

  const receiptRowTop = 93;
  const formattedBillNumber = formatReceiptBillNumber(bill.receiptNumber, content.branch.BranchCode);
  const receiptLabel = `बिल नं. ${formattedBillNumber} (${branchName || '—'})`;
  const formattedTime = formatDocumentTime(bill.createdAt);
  const receiptDate = formattedTime
    ? `मिति ${formatDocumentNepaliDate(content.billingDate)} (${formattedTime})`
    : `मिति ${formatDocumentNepaliDate(content.billingDate)}`;
  drawLineText(page, receiptLabel, MARGIN + 6, receiptRowTop, 8.5, fonts, true);
  if (brand.showPanNumber !== false && brand.panNumber) {
    drawCenteredText(page, `पान नं. ${toNepaliDigits(brand.panNumber)}`, centerX, receiptRowTop, 8.5, fonts, true);
  }
  drawRightText(page, receiptDate, PAGE_WIDTH - MARGIN - 6, receiptRowTop, 8.5, fonts, true);
  drawRule(page, 109, LINE_COLOR, SUBHEADER_RULE_THICKNESS);

  let detailTop = 115;
  for (const [leftEntry, rightEntry, leftWidth, rightWidth] of layout.detailRows) {
    const leftHeight = drawLabeledDetail(page, leftEntry, MARGIN + 8, detailTop, leftWidth - 16, DETAIL_FONT_SIZE, fonts, layout.leftLabelOffset);
    const rightHeight = rightEntry
      ? drawLabeledDetail(page, rightEntry, MARGIN + leftWidth + 4, detailTop, rightWidth - 10, DETAIL_FONT_SIZE, fonts)
      : 0;
    detailTop += Math.max(leftHeight, rightHeight) + 2;
  }

  const labels = ['सि.नं.', 'रसिद विवरण', 'रकम दर', 'जम्मा रकम', 'कैफियत'];
  let top = layout.tableTop;
  top = drawTableRow(page, top, 18, layout.widths, labels.map((text) => ({
    text,
    align: 'center',
  })), fonts, true);

  layout.consolidatedItems.forEach((item, index) => {
    const rowHeight = layout.itemRows[index];
    top = drawTableRow(page, top, rowHeight, layout.widths, [
      { text: item.sn, align: 'center' },
      { text: item.description },
      { text: item.rateFormatted, align: 'right' },
      { text: item.amountFormatted, align: 'right' },
      { text: item.remarks, align: 'center' },
    ], fonts, false, true);
  });

  if (content.discount > 0) {
    top = drawTableRow(page, top, 18, layout.widths, [
      { text: 'छुट:', align: 'center' },
      { text: '' },
      { text: `-${formatDocumentCurrency(content.discount)}`, align: 'right' },
      { text: `-${formatDocumentCurrency(content.discount)}`, align: 'right' },
      { text: '' },
    ], fonts);
  }
  top = drawTableRow(page, top, layout.totalRowHeight, layout.widths, [
    { text: content.billingType === 'GENERAL' ? '' : 'रुट:', align: 'center' },
    { text: content.billingType === 'GENERAL' ? '' : content.vehicle.route || '' },
    { text: 'जम्मा रु.', align: 'right', bold: true },
    { text: formatDocumentCurrency(content.total), align: 'right', bold: true },
    { text: showCopyLabel ? `प्रतिलिपि ${toNepaliDigits(String(copyNumber))}` : '', align: 'center', bold: copyCount > 1 },
  ], fonts);

  top += SUMMARY_BOX_GAP;

  const amountWordsHeight = layout.remarkRows[0];
  page.drawRectangle({
    x: MARGIN,
    y: page.getHeight() - top - amountWordsHeight,
    width: innerWidth,
    height: amountWordsHeight,
    borderColor: LINE_COLOR,
    borderWidth: BOX_BORDER_THICKNESS,
  });
  drawCellText(page, layout.amountWordsText, MARGIN, top, innerWidth, amountWordsHeight, 8.2, fonts, 'left', true);
  top += amountWordsHeight;

  const secondRowHeight = layout.remarkRows[1];
  page.drawRectangle({
    x: MARGIN,
    y: page.getHeight() - top - secondRowHeight,
    width: innerWidth,
    height: secondRowHeight,
    borderColor: LINE_COLOR,
    borderWidth: BOX_BORDER_THICKNESS,
  });
  drawCellText(page, layout.remarksLabelText, MARGIN, top, innerWidth, secondRowHeight, 8.2, fonts, 'left', false);

  drawReceiptFooter(page, bill, fonts, layout.signatureTop, viewedAt, brand.footerNote);
  if (voided) {
    const watermark = 'रद्द';
    const fontasyWatermark = fontasyFromUnicode(watermark);
    const watermarkSize = 72;
    page.drawText(fontasyWatermark, {
      x: centerX - fonts.nepali.widthOfTextAtSize(fontasyWatermark, watermarkSize) / 2,
      y: page.getHeight() - layout.tableTop - 76,
      size: watermarkSize,
      font: fonts.nepali,
      color: rgb(0.68, 0.68, 0.68),
      opacity: 0.55,
      rotate: degrees(0),
    });
  }
}

export async function createReceiptPdfBytes(
  bill: SavedBill,
  copies: number,
  options: ReceiptPdfOptions,
): Promise<Uint8Array> {
  const copyCount = Math.max(1, Math.min(5, Math.floor(copies)));
  if (!bill.id || !bill.receiptNumber || !bill.content.items.length) {
    throw new Error('रसिद PDF बनाउन आवश्यक विवरण उपलब्ध छैन।');
  }

  const pdf = await PDFDocument.create();
  const fonts = await loadFonts(pdf, options.loadAsset);
  const resolvedBrandName = (options.branding?.name ?? '').trim();
  const allowNarayaniFallback = !resolvedBrandName || resolvedBrandName === DEFAULT_COMPANY_BRANDING.name;
  const logo = options.branding?.showLogo === false
    ? null
    : await loadLogo(pdf, options.loadAsset, options.branding?.logoUrl, allowNarayaniFallback);
  const resolvedBranches = options.branches ?? [];
  const resolvedBrand: CompanyBrandingOptions = { ...DEFAULT_COMPANY_BRANDING, ...(options.branding ?? {}) };
  const isLumbiniLayout = resolvedBrand.layout === 'lumbini_official';
  const resolvedPageSize: ReceiptPageSize = resolvedBrand.pageSize ?? getDefaultReceiptPageSize(resolvedBrand.layout ?? 'classic_standard');
  const basePageHeight = isLumbiniLayout
    ? lumbiniReceiptLayout(bill, fonts, resolvedBrand).pageHeight
    : receiptLayout(bill, fonts).pageHeight;
  const viewedAt = new Date().toISOString();
  for (let copy = 0; copy < copyCount; copy += 1) {
    const page = pdf.addPage([PAGE_WIDTH, basePageHeight]);
    if (isLumbiniLayout) {
      drawLumbiniReceipt(
        page,
        bill,
        fonts,
        logo,
        (options.copyNumberStart ?? 1) + copy,
        copyCount,
        options.voided === true,
        options.branding ?? {},
        resolvedBranches,
        options.showCopyLabel !== false,
        viewedAt,
      );
    } else {
      drawReceipt(
        page,
        bill,
        fonts,
        logo,
        (options.copyNumberStart ?? 1) + copy,
        copyCount,
        options.voided === true,
        options.branding ?? {},
        resolvedBranches,
        options.showCopyLabel !== false,
        viewedAt,
      );
    }
    if (resolvedPageSize === 'A4') {
      const a4Scale = RECEIPT_A4_PAGE_WIDTH_PT / PAGE_WIDTH;
      page.scaleContent(a4Scale, a4Scale);
      const scaledHeight = basePageHeight * a4Scale;
      const targetHeight = Math.max(RECEIPT_A4_PAGE_HEIGHT_PT, scaledHeight);
      page.setSize(RECEIPT_A4_PAGE_WIDTH_PT, targetHeight);
      if (targetHeight > scaledHeight) {
        page.translateContent(0, targetHeight - scaledHeight);
      }
    }
  }

  const bytes = await pdf.save();
  if (bytes.length < 8 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') {
    throw new Error('Receipt PDF generation returned an invalid PDF document.');
  }
  return bytes;
}
