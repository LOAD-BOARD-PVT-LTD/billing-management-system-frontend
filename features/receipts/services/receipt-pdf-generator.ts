import fontkit from '@pdf-lib/fontkit';
import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import type { BillResourceContent, SavedBill } from '@/features/billing/model/bill.types';
import { toEnglishDigits, toNepaliDigits } from '@/utils/numbers';
import { fontasyFromUnicode } from '@/utils/fontasy-himali/fromUnicode';
import { formatAmountInNepaliWords, formatDocumentCurrency, formatReceiptSerialNumber } from '@/shared/document-generation/utils/format-currency';
import { DEFAULT_COMPANY_BRANDING } from '@/shared/document-generation/utils/resolve-bill-branding';
import type { CompanyBrandingOptions } from '@/shared/document-generation/types/document.types';
import { organizationConfig, type OrganizationBranch } from '@/constants/organization';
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
  description: string;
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
      description,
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
  const formattedPayment = paymentLabel ? `भुक्तानी प्रकार (${paymentLabel})` : '';
  const rawNote = formatReceiptRemarks(note);
  const notePart = rawNote === '—' ? '' : rawNote;
  if (formattedPayment && notePart) {
    return paymentLabel === notePart ? formattedPayment : `${formattedPayment} | ${notePart}`;
  }
  return formattedPayment || notePart || '—';
}

const PAGE_WIDTH = 841.89;
const PAGE_HEIGHT = 595.28;
const MARGIN = 32;
const BODY_COLOR = rgb(0.04, 0.04, 0.04);
const LINE_COLOR = rgb(0.08, 0.08, 0.08);
export const HEADER_RULE_THICKNESS = 1.15;
export const SUBHEADER_RULE_THICKNESS = 1.0;
export const BOX_BORDER_THICKNESS = 0.95;
export const SIGNATURE_LINE_THICKNESS = 0.65;
const SUMMARY_BOX_GAP = 8;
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
  const lines = wrapText(text, maxWidth, size, fonts, bold);
  lines.forEach((line, index) => drawLineText(page, line, x, top + index * (size + 4), size, fonts, bold, color));
  return lines.length * (size + 4);
}

function drawRightText(page: PDFPage, text: string, rightX: number, top: number, size: number, fonts: ReceiptFonts, bold = false): void {
  drawLineText(page, text, rightX - textWidth(text, size, fonts, bold), top, size, fonts, bold);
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
    drawLineText(page, line, textX, top + verticalOffset + index * lineHeight, size, fonts, bold);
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
    if (value) drawCellText(page, value.text, x, top, width, height, header ? 10.5 : 10, fonts, value.align, header || value.bold);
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
  const { valueLines } = splitLabeledDetail(entry, maxWidth, size, fonts, fixedLabelOffset);
  return Math.max(16, valueLines.length * 14);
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
  const { labelOffset, valueLines } = splitLabeledDetail(entry, maxWidth, size, fonts, fixedLabelOffset);
  if (entry.label) {
    drawLineText(page, entry.label, x, top, size, fonts);
  }
  valueLines.forEach((line, index) => {
    drawLineText(page, line, x + labelOffset, top + index * 14, size, fonts);
  });
  return Math.max(16, valueLines.length * 14);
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

export function getReceiptConstantContacts(): readonly OrganizationBranch[] {
  return organizationConfig.branches.filter(
    (entry) => entry.name.trim().length > 0 && entry.phoneNumbers.length > 0,
  );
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
      leftEntry.label ? textWidth(`${leftEntry.label} `, 10, fonts) : 0
    )),
  );

  let top = 158;
  for (const [leftEntry, rightEntry, leftWidth, rightWidth] of detailRows) {
    const leftHeight = measureLabeledDetailHeight(leftEntry, leftWidth - 20, 10, fonts, leftLabelOffset);
    const rightHeight = rightEntry ? measureLabeledDetailHeight(rightEntry, rightWidth - 10, 10, fonts) : 0;
    top += Math.max(leftHeight, rightHeight) + 3;
  }
  const tableTop = top + 1;
  const widths = [42, innerWidth - 42 - 95 - 95 - 110, 95, 95, 110];
  const consolidatedItems = consolidateReceiptItems(
    bill.content.items as readonly ReceiptPdfItem[],
    bill.content.fiscalYearName || bill.content.fiscalYear,
  );
  const totalRowHeight = Math.max(
    24,
    bill.content.billingType !== 'GENERAL' && bill.content.vehicle.route
      ? wrapText(bill.content.vehicle.route, widths[1] - 12, 9.5, fonts).length * 13 + 6
      : 24,
  );
  const itemRows = consolidatedItems.map((item) => Math.max(
    23,
    wrapText(item.description, widths[1] - 12, 10, fonts).length * 14 + 8,
    item.remarks ? wrapText(item.remarks, widths[4] - 12, 10, fonts).length * 14 + 8 : 23,
  ));
  const tableEnd = tableTop + 22
    + itemRows.reduce((sum, height) => sum + height, 0)
    + (bill.content.discount > 0 ? 23 : 0)
    + totalRowHeight;
  const amountWordsText = `अक्षरेपी: ${formatAmountInNepaliWords(bill.content.total)} ।`;
  const remarksLabelText = `कैफियत: ${formatReceiptCombinedRemarks(bill.content.paymentMethod, isGeneralBill ? '' : bill.content.note)}`;
  const remarkRows = [
    Math.max(20, wrapText(amountWordsText, innerWidth - 12, 10, fonts, true).length * 14 + 6),
    Math.max(20, wrapText(remarksLabelText, innerWidth - 12, 10, fonts).length * 14 + 6),
  ];
  const remarksEnd = tableEnd + SUMMARY_BOX_GAP + remarkRows.reduce((sum, height) => sum + height, 0);
  const signatureTop = Math.max(remarksEnd + 70, PAGE_HEIGHT - 145);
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
    pageHeight: Math.max(PAGE_HEIGHT, signatureTop + 74),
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
  const sideInset = 10;
  const signatureWidth = 96;
  const leftSignatureX = MARGIN + sideInset;
  const rightEdge = PAGE_WIDTH - MARGIN - sideInset;
  const rightSignatureX = rightEdge - signatureWidth;
  const signatureLineY = page.getHeight() - signatureTop + 3;
  const detailsTop = signatureTop + 18;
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
  drawLineText(page, BILL_FOOTER_LABELS.payerSignature, leftSignatureX, signatureTop, 10, fonts, true);
  drawRightText(page, BILL_FOOTER_LABELS.receiverSignature, rightEdge, signatureTop, 10, fonts, true);
  drawLineText(page, details.date, leftSignatureX, detailsTop, 9, fonts);
  drawCenteredText(page, details.time, centerX, detailsTop, 9, fonts);
  drawRightText(page, details.issuedBy, rightEdge, detailsTop, 9, fonts);
  if (footerNote?.trim()) {
    drawCenteredText(page, footerNote.trim(), centerX, signatureTop + 34, 8.5, fonts);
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
  const isDefaultNarayani = brand.name === DEFAULT_COMPANY_BRANDING.name;
  const layoutPreset = brand.layout ?? 'classic_standard';
  const branch = resolveOrganizationBranch(content.branch.name, branches);
  const branchName = branch?.name || content.branch.name.trim();

  if (layoutPreset === 'modern_bordered') {
    page.drawRectangle({
      x: MARGIN,
      y: page.getHeight() - 120,
      width: innerWidth,
      height: 108,
      borderColor: LINE_COLOR,
      borderWidth: 1.2,
    });
  }

  if (brand.showRegistrationNumber !== false && brand.registrationNumber) {
    drawLineText(page, `द.नं. ${brand.registrationNumber}`, MARGIN + (layoutPreset === 'modern_bordered' ? 8 : 0), 24, 9.5, fonts);
  }
  if (brand.showLogo !== false && logo) {
    drawLogo(page, logo, MARGIN + 40, 43, 62);
  }

  const templateContacts = (brand.contactBranches ?? []).filter(
    (entry) => entry.name.trim().length > 0 && entry.phoneNumbers.length > 0,
  );
  const tenantBranchContacts = branches.filter(
    (entry) => entry.name.trim().length > 0 && entry.phoneNumbers.length > 0,
  );
  const contactBranches = brand.showBranchContacts === false
    ? []
    : templateContacts.length > 0
      ? templateContacts
      : tenantBranchContacts.length > 0
        ? tenantBranchContacts
        : isDefaultNarayani
          ? getReceiptConstantContacts()
          : [];
  const contactX = PAGE_WIDTH - MARGIN - (layoutPreset === 'modern_bordered' ? 144 : 138);
  const contactWidth = 136;
  if (contactBranches.length > 0) {
    drawLineText(page, 'सम्पर्क नम्बरहरू:', contactX, 28, 9, fonts, true);
    let contactTop = 42;
    for (const { name, phoneNumbers } of contactBranches) {
      const lineText = `${name}: ${phoneNumbers.map((phone) => toNepaliDigits(phone)).join(', ')}`;
      const consumedHeight = drawWrappedText(page, lineText, contactX, contactTop, contactWidth, 8.5, fonts);
      contactTop += Math.max(12, consumedHeight);
    }
  }

  drawCenteredText(page, brand.name, centerX, 22, layoutPreset === 'compact_thermal' ? 17.5 : 19, fonts, true);
  drawCenteredText(page, brand.officeAddress, centerX, 46, 11, fonts, true);
  const regionalLine = branchName ? (brand.regionalOfficeText?.trim() || '') : '';
  if (regionalLine) {
    drawCenteredText(page, regionalLine, centerX, 62, 9.5, fonts);
  }
  drawCenteredText(page, brand.organizationPurpose, centerX, 78, 11, fonts);
  drawCenteredText(page, brand.receiptTitle?.trim() || 'नगदी रसिद', centerX, layoutPreset === 'compact_thermal' ? 93 : 96, 14, fonts, true);
  if (layoutPreset === 'modern_bordered') {
    drawRule(page, 120, LINE_COLOR, HEADER_RULE_THICKNESS);
    drawRule(page, 123, LINE_COLOR, 0.7);
  } else if (layoutPreset === 'compact_thermal') {
    drawRule(page, 114, LINE_COLOR, HEADER_RULE_THICKNESS);
  } else {
    drawRule(page, 120, LINE_COLOR, HEADER_RULE_THICKNESS);
  }

  const receiptRowTop = 126;
  const formattedBillNumber = formatReceiptBillNumber(bill.receiptNumber, content.branch.BranchCode);
  const receiptLabel = `बिल नं. ${formattedBillNumber} (${branchName || '—'})`;
  const formattedTime = formatDocumentTime(bill.createdAt);
  const receiptDate = formattedTime
    ? `मिति ${formatDocumentNepaliDate(content.billingDate)} (${formattedTime})`
    : `मिति ${formatDocumentNepaliDate(content.billingDate)}`;
  drawLineText(page, receiptLabel, MARGIN + 8, receiptRowTop, 10.5, fonts, true);
  if (brand.showPanNumber !== false && brand.panNumber) {
    drawCenteredText(page, `पान नं. ${toNepaliDigits(brand.panNumber)}`, centerX, receiptRowTop, 10, fonts, true);
  }
  drawRightText(page, receiptDate, PAGE_WIDTH - MARGIN - 8, receiptRowTop, 10, fonts, true);
  drawRule(page, 147, LINE_COLOR, SUBHEADER_RULE_THICKNESS);

  let detailTop = 157;
  for (const [leftEntry, rightEntry, leftWidth, rightWidth] of layout.detailRows) {
    const leftHeight = drawLabeledDetail(page, leftEntry, MARGIN + 10, detailTop, leftWidth - 20, 10, fonts, layout.leftLabelOffset);
    const rightHeight = rightEntry
      ? drawLabeledDetail(page, rightEntry, MARGIN + leftWidth + 4, detailTop, rightWidth - 10, 10, fonts)
      : 0;
    detailTop += Math.max(leftHeight, rightHeight) + 3;
  }

  const labels = ['सि.नं.', 'रसिद विवरण', 'रकम दर', 'जम्मा रकम', 'कैफियत'];
  let top = layout.tableTop;
  top = drawTableRow(page, top, 22, layout.widths, labels.map((text) => ({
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
    top = drawTableRow(page, top, 23, layout.widths, [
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
  drawCellText(page, layout.amountWordsText, MARGIN, top, innerWidth, amountWordsHeight, 10, fonts, 'left', true);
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
  drawCellText(page, layout.remarksLabelText, MARGIN, top, innerWidth, secondRowHeight, 10, fonts, 'left', false);

  drawReceiptFooter(page, bill, fonts, layout.signatureTop, viewedAt, brand.footerNote);
  if (voided) {
    const watermark = 'रद्द';
    const fontasyWatermark = fontasyFromUnicode(watermark);
    const watermarkSize = 100;
    page.drawText(fontasyWatermark, {
      x: centerX - fonts.nepali.widthOfTextAtSize(fontasyWatermark, watermarkSize) / 2,
      y: page.getHeight() - layout.tableTop - 108,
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
  const layout = receiptLayout(bill, fonts);
  const viewedAt = new Date().toISOString();
  for (let copy = 0; copy < copyCount; copy += 1) {
    const page = pdf.addPage([PAGE_WIDTH, layout.pageHeight]);
    drawReceipt(
      page,
      bill,
      fonts,
      logo,
      (options.copyNumberStart ?? 1) + copy,
      copyCount,
      options.voided === true,
      options.branding ?? {},
      options.branches ?? (allowNarayaniFallback ? organizationConfig.branches : []),
      options.showCopyLabel !== false,
      viewedAt,
    );
  }

  const bytes = await pdf.save();
  if (bytes.length < 8 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') {
    throw new Error('Receipt PDF generation returned an invalid PDF document.');
  }
  return bytes;
}
