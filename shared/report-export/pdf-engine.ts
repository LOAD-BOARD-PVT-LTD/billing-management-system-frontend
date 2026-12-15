import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import { fontasyFromUnicode } from '@/utils/fontasy-himali/fromUnicode';
import { toNepaliDigits } from '@/utils/numbers';
import type {
  ReportAssetLoader,
  ReportCellAlign,
  ReportColumnTotalsRow,
  ReportExportColumn,
  ReportExportTemplate,
  ReportFooterLegend,
  ReportPdfLayoutOptions,
  ReportSummaryBox,
} from './types';

const A4_SHORT = 595.28;
const A4_LONG = 841.89;
const DEFAULT_MARGIN_X = 24;
const DEFAULT_MARGIN_TOP = 26;
const DEFAULT_MARGIN_BOTTOM = 26;
const HEADER_FILL = rgb(0.87, 0.91, 0.95);
const BORDER_COLOR = rgb(0.22, 0.26, 0.31);
const TEXT_COLOR = rgb(0.08, 0.08, 0.08);
const MUTED_TEXT_COLOR = rgb(0.28, 0.32, 0.36);

type ResolvedPdfLayout = Required<ReportPdfLayoutOptions>;

function resolvePdfLayout(options?: ReportPdfLayoutOptions): ResolvedPdfLayout {
  return {
    marginX: options?.marginX ?? DEFAULT_MARGIN_X,
    marginTop: options?.marginTop ?? DEFAULT_MARGIN_TOP,
    marginBottom: options?.marginBottom ?? DEFAULT_MARGIN_BOTTOM,
    cellFontSize: options?.cellFontSize ?? 7.6,
    cellLineHeight: options?.cellLineHeight ?? 10,
    cellPaddingX: options?.cellPaddingX ?? 3.5,
    cellPaddingY: options?.cellPaddingY ?? 3.5,
    minRowHeight: options?.minRowHeight ?? 16,
    headerFontSize: options?.headerFontSize ?? 8,
    headerLineHeight: options?.headerLineHeight ?? 10,
    groupHeaderHeight: options?.groupHeaderHeight ?? 16,
    minSubHeaderHeight: options?.minSubHeaderHeight ?? 19,
    rowBorders: options?.rowBorders ?? 'grid',
    headerFill: options?.headerFill ?? 'tinted',
    compactHeader: options?.compactHeader ?? false,
    pageNumbers: options?.pageNumbers ?? false,
  };
}
// Include full Devanagari block (U+0900–U+097F, including Danda `।` U+0964 and Double Danda `॥` U+0965) plus ZWJ/ZWNJ.
const DEVANAGARI_CHAR = /[\u0900-\u097F\u200C\u200D]/u;

type ReportFonts = {
  nepali: PDFFont;
  latin: PDFFont;
  latinBold: PDFFont;
};

type TextSegment = { text: string; font: PDFFont };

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

function splitSegments(text: string, fonts: ReportFonts, bold = false): TextSegment[] {
  const result: TextSegment[] = [];
  let current = '';
  let isCurrentDevanagari: boolean | null = null;

  for (const ch of text) {
    const isDevanagari = DEVANAGARI_CHAR.test(ch);
    if (isCurrentDevanagari !== null && isDevanagari !== isCurrentDevanagari) {
      result.push({
        text: isCurrentDevanagari ? fontasyFromUnicode(current) : sanitizeLatinForWinAnsi(current),
        font: isCurrentDevanagari ? fonts.nepali : (bold ? fonts.latinBold : fonts.latin),
      });
      current = '';
    }
    current += ch;
    isCurrentDevanagari = isDevanagari;
  }

  if (current) {
    result.push({
      text: isCurrentDevanagari ? fontasyFromUnicode(current) : sanitizeLatinForWinAnsi(current),
      font: isCurrentDevanagari ? fonts.nepali : (bold ? fonts.latinBold : fonts.latin),
    });
  }
  return result;
}

function measureText(text: string, size: number, fonts: ReportFonts, bold = false): number {
  if (!text) return 0;
  return splitSegments(text, fonts, bold).reduce(
    (sum, segment) => sum + segment.font.widthOfTextAtSize(segment.text, size),
    0,
  );
}

function breakLongToken(token: string, maxWidth: number, size: number, fonts: ReportFonts, bold: boolean): string[] {
  if (measureText(token, size, fonts, bold) <= maxWidth) return [token];
  // Prefer breaking after hyphens when possible (e.g. PROVINCE-2-03-001-KHA-0522).
  if (token.includes('-')) {
    const parts = token.split(/(?<=-)/u);
    const lines: string[] = [];
    let current = '';
    for (const part of parts) {
      const candidate = `${current}${part}`;
      if (!current || measureText(candidate, size, fonts, bold) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = part;
      }
    }
    if (current) lines.push(current);
    if (lines.every((line) => measureText(line, size, fonts, bold) <= maxWidth)) {
      return lines;
    }
  }

  const lines: string[] = [];
  let current = '';
  for (const ch of token) {
    const candidate = `${current}${ch}`;
    if (!current || measureText(candidate, size, fonts, bold) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = ch;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function wrapSingleLine(text: string, maxWidth: number, size: number, fonts: ReportFonts, bold = false): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [''];
  const effectiveMax = Math.max(12, maxWidth);
  const words = trimmed.split(/\s+/u).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current) {
      if (measureText(word, size, fonts, bold) <= effectiveMax) {
        current = word;
      } else {
        const broken = breakLongToken(word, effectiveMax, size, fonts, bold);
        lines.push(...broken.slice(0, -1));
        current = broken[broken.length - 1] ?? '';
      }
      continue;
    }

    if (measureText(candidate, size, fonts, bold) <= effectiveMax) {
      current = candidate;
    } else {
      lines.push(current);
      if (measureText(word, size, fonts, bold) <= effectiveMax) {
        current = word;
      } else {
        const broken = breakLongToken(word, effectiveMax, size, fonts, bold);
        lines.push(...broken.slice(0, -1));
        current = broken[broken.length - 1] ?? '';
      }
    }
  }

  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function wrapCellValue(
  value: string | string[],
  maxWidth: number,
  size: number,
  fonts: ReportFonts,
  bold = false,
): string[] {
  const rawLines = Array.isArray(value)
    ? value.flatMap((line) => String(line ?? '').split(/\r?\n/u))
    : String(value ?? '').split(/\r?\n/u);
  const wrapped: string[] = [];
  for (const raw of rawLines) {
    wrapped.push(...wrapSingleLine(raw, maxWidth, size, fonts, bold));
  }
  return wrapped.length ? wrapped : [''];
}

function drawTextLine(
  page: PDFPage,
  text: string,
  x: number,
  top: number,
  size: number,
  fonts: ReportFonts,
  bold = false,
  color = TEXT_COLOR,
): void {
  let cursorX = x;
  const baselineY = page.getHeight() - top - size;
  for (const segment of splitSegments(text, fonts, bold)) {
    page.drawText(segment.text, {
      x: cursorX,
      y: baselineY,
      size,
      font: segment.font,
      color,
    });
    cursorX += segment.font.widthOfTextAtSize(segment.text, size);
  }
}

function drawAlignedCell(
  page: PDFPage,
  lines: string[],
  x: number,
  top: number,
  width: number,
  height: number,
  size: number,
  lineHeight: number,
  fonts: ReportFonts,
  align: ReportCellAlign = 'left',
  bold = false,
  verticalCenter = false,
  fill?: ReturnType<typeof rgb>,
  padX = 3.5,
  padY = 3.5,
  verticalBordersOnly = false,
): void {
  const bottomY = page.getHeight() - top - height;
  if (verticalBordersOnly) {
    if (fill) {
      page.drawRectangle({
        x,
        y: bottomY,
        width,
        height,
        color: fill,
      });
    }
    page.drawLine({
      start: { x, y: bottomY },
      end: { x, y: bottomY + height },
      thickness: 0.5,
      color: BORDER_COLOR,
    });
    page.drawLine({
      start: { x: x + width, y: bottomY },
      end: { x: x + width, y: bottomY + height },
      thickness: 0.5,
      color: BORDER_COLOR,
    });
  } else {
    page.drawRectangle({
      x,
      y: bottomY,
      width,
      height,
      color: fill,
      borderColor: BORDER_COLOR,
      borderWidth: 0.5,
    });
  }

  const textBlockHeight = lines.length * lineHeight;
  const startTop = verticalCenter
    ? top + Math.max(padY, (height - textBlockHeight) / 2)
    : top + padY;

  lines.forEach((line, index) => {
    const lineWidth = measureText(line, size, fonts, bold);
    const textX = align === 'center'
      ? x + Math.max(padX, (width - lineWidth) / 2)
      : align === 'right'
        ? x + Math.max(padX, width - lineWidth - padX)
        : x + padX;
    drawTextLine(page, line, textX, startTop + index * lineHeight, size, fonts, bold);
  });
}

function drawHorizontalTableBorder(
  page: PDFPage,
  top: number,
  marginX: number,
  pageWidth: number,
): void {
  const y = page.getHeight() - top;
  page.drawLine({
    start: { x: marginX, y },
    end: { x: pageWidth - marginX, y },
    thickness: 0.5,
    color: BORDER_COLOR,
  });
}

async function fetchBrowserAsset(assetPath: string, name: string): Promise<Uint8Array> {
  const response = await fetch(assetPath);
  if (!response.ok) throw new Error(`Could not load ${name} (${response.status}).`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length) throw new Error(`${name} is empty.`);
  return bytes;
}

async function loadFonts(pdf: PDFDocument, loadAsset: ReportAssetLoader): Promise<ReportFonts> {
  const fontasy = await loadAsset('/fonts/Fontasy_Himali_TT.ttf', 'Fontasy Nepali font');
  pdf.registerFontkit(fontkit);
  const nepali = await pdf.embedFont(fontasy, { subset: true });
  return {
    nepali,
    latin: await pdf.embedFont(StandardFonts.Helvetica),
    latinBold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
}

function normalizeColumnWidths<TRow>(columns: ReportExportColumn<TRow>[], totalWidth: number): number[] {
  const totalWeight = columns.reduce((sum, col) => sum + Math.max(1, col.width), 0);
  const widths = columns.map((col) => (Math.max(1, col.width) / totalWeight) * totalWidth);
  const sum = widths.reduce((acc, w) => acc + w, 0);
  if (widths.length > 0 && Math.abs(sum - totalWidth) > 0.01) {
    widths[widths.length - 1] += totalWidth - sum;
  }
  return widths;
}

interface HeaderGroupSpan {
  label: string;
  startIndex: number;
  span: number;
}

function computeHeaderGroups<TRow>(columns: ReportExportColumn<TRow>[]): HeaderGroupSpan[] | null {
  if (!columns.some((col) => col.group)) return null;
  const groups: HeaderGroupSpan[] = [];
  let index = 0;
  while (index < columns.length) {
    const groupLabel = columns[index].group ?? '';
    let span = 1;
    if (groupLabel) {
      while (index + span < columns.length && columns[index + span].group === groupLabel) {
        span += 1;
      }
    }
    groups.push({ label: groupLabel, startIndex: index, span });
    index += span;
  }
  return groups;
}

function drawFirstPageBanner<TRow>(
  page: PDFPage,
  template: ReportExportTemplate<TRow>,
  pageWidth: number,
  fonts: ReportFonts,
  layout: ResolvedPdfLayout,
): number {
  const { header } = template;
  const centerX = pageWidth / 2;
  let top = layout.marginTop;
  const compact = layout.compactHeader;
  const orgSize = compact ? 12.5 : 14;
  const orgStep = compact ? 14.5 : 17;
  const subSize = compact ? 8.5 : 9.5;
  const subStep = compact ? 11 : 13;
  const titleSize = compact ? 10.5 : 12;
  const titleStep = compact ? 13 : 16;
  const metaSize = compact ? 7.8 : 8.5;
  const metaStep = compact ? 10.5 : 14;

  if (template.includeHeader !== false) {
    if (header.organizationName) {
      const orgWidth = measureText(header.organizationName, orgSize, fonts, true);
      drawTextLine(page, header.organizationName, centerX - orgWidth / 2, top, orgSize, fonts, true);
      top += orgStep;
    }
    if (header.subtitle) {
      const subWidth = measureText(header.subtitle, subSize, fonts, false);
      drawTextLine(page, header.subtitle, centerX - subWidth / 2, top, subSize, fonts, false, MUTED_TEXT_COLOR);
      top += subStep;
    }
    if (header.title) {
      const titleWidth = measureText(header.title, titleSize, fonts, true);
      drawTextLine(page, header.title, centerX - titleWidth / 2, top, titleSize, fonts, true);
      top += titleStep;
    }
    if (header.leftMeta || header.rightMeta) {
      if (header.leftMeta) {
        drawTextLine(page, header.leftMeta, layout.marginX, top, metaSize, fonts, false, MUTED_TEXT_COLOR);
      }
      if (header.rightMeta) {
        const rightWidth = measureText(header.rightMeta, metaSize, fonts, false);
        drawTextLine(page, header.rightMeta, pageWidth - layout.marginX - rightWidth, top, metaSize, fonts, false, MUTED_TEXT_COLOR);
      }
      top += metaStep;
    }
  } else if (header.title) {
    const titleWidth = measureText(header.title, titleSize, fonts, true);
    drawTextLine(page, header.title, centerX - titleWidth / 2, top, titleSize, fonts, true);
    top += titleStep;
  }

  if (header.metaPairs?.length) {
    const innerWidth = pageWidth - layout.marginX * 2;
    const colsPerRow = 3;
    const cellW = innerWidth / colsPerRow;
    for (let i = 0; i < header.metaPairs.length; i += colsPerRow) {
      const slice = header.metaPairs.slice(i, i + colsPerRow);
      const wrappedCells = slice.map((pair) => {
        const text = pair.label ? `${pair.label}: ${pair.value || '—'}` : (pair.value || '—');
        return wrapCellValue(text, cellW - 8, 8, fonts, false);
      });
      const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
      const cellH = Math.max(16, maxLines * 10 + 6);
      wrappedCells.forEach((lines, colIndex) => {
        drawAlignedCell(
          page,
          lines,
          layout.marginX + colIndex * cellW,
          top,
          cellW,
          cellH,
          8,
          10,
          fonts,
          'left',
          false,
          true,
          rgb(0.96, 0.97, 0.99),
        );
      });
      top += cellH;
    }
    top += 6;
  }

  return top + (compact ? 1 : 2);
}

function drawContinuationHeader<TRow>(
  page: PDFPage,
  template: ReportExportTemplate<TRow>,
  fonts: ReportFonts,
  layout: ResolvedPdfLayout,
): number {
  const { header } = template;
  const line = header.continuationLine
    || [header.organizationName, header.title, header.rightMeta].filter(Boolean).join(' | ');
  if (line) {
    drawTextLine(
      page,
      line,
      layout.marginX,
      layout.marginTop,
      layout.compactHeader ? 7.5 : 8,
      fonts,
      false,
      MUTED_TEXT_COLOR,
    );
    return layout.marginTop + (layout.compactHeader ? 10.5 : 13);
  }
  return layout.marginTop;
}

function drawTableHeader<TRow>(
  page: PDFPage,
  top: number,
  columns: ReportExportColumn<TRow>[],
  widths: number[],
  groups: HeaderGroupSpan[] | null,
  fonts: ReportFonts,
  layout: ResolvedPdfLayout,
): number {
  const headerFontSize = layout.headerFontSize;
  const lineHeight = layout.headerLineHeight;
  const fill = layout.headerFill === 'none' ? undefined : HEADER_FILL;
  const padX = layout.cellPaddingX;
  const wrappedLabels = columns.map((col, idx) => (
    wrapSingleLine(col.label, widths[idx] - padX * 2, headerFontSize, fonts, true)
  ));

  if (!groups) {
    const maxLines = Math.max(1, ...wrappedLabels.map((lines) => lines.length));
    const subHeaderHeight = Math.max(layout.minSubHeaderHeight, maxLines * lineHeight + 6);
    let x = layout.marginX;
    columns.forEach((_col, idx) => {
      drawAlignedCell(
        page,
        wrappedLabels[idx],
        x,
        top,
        widths[idx],
        subHeaderHeight,
        headerFontSize,
        lineHeight,
        fonts,
        'center',
        true,
        true,
        fill,
        padX,
        2,
      );
      x += widths[idx];
    });
    return top + subHeaderHeight;
  }

  const groupRowHeight = layout.groupHeaderHeight;
  const groupedIndices = new Set<number>();
  for (const group of groups) {
    if (group.label) {
      for (let i = group.startIndex; i < group.startIndex + group.span; i += 1) {
        groupedIndices.add(i);
      }
    }
  }
  const maxGroupedLines = Math.max(
    1,
    ...columns.map((_col, idx) => (groupedIndices.has(idx) ? wrappedLabels[idx].length : 1)),
  );
  const maxUngroupedLines = Math.max(
    1,
    ...columns.map((_col, idx) => (!groupedIndices.has(idx) ? wrappedLabels[idx].length : 1)),
  );
  const subHeaderHeight = Math.max(
    layout.minSubHeaderHeight,
    maxGroupedLines * lineHeight + 5,
    maxUngroupedLines * lineHeight + 6 - groupRowHeight,
  );
  const combinedHeight = groupRowHeight + subHeaderHeight;

  let x = layout.marginX;
  for (const group of groups) {
    const spanWidth = widths.slice(group.startIndex, group.startIndex + group.span).reduce((a, b) => a + b, 0);
    if (!group.label) {
      for (let offset = 0; offset < group.span; offset += 1) {
        const colIdx = group.startIndex + offset;
        drawAlignedCell(
          page,
          wrappedLabels[colIdx],
          x,
          top,
          widths[colIdx],
          combinedHeight,
          headerFontSize,
          lineHeight,
          fonts,
          'center',
          true,
          true,
          fill,
          padX,
          2,
        );
        x += widths[colIdx];
      }
      continue;
    }

    drawAlignedCell(
      page,
      [group.label],
      x,
      top,
      spanWidth,
      groupRowHeight,
      headerFontSize,
      lineHeight,
      fonts,
      'center',
      true,
      true,
      fill,
      padX,
      1.5,
    );
    let subX = x;
    for (let offset = 0; offset < group.span; offset += 1) {
      const colIdx = group.startIndex + offset;
      drawAlignedCell(
        page,
        wrappedLabels[colIdx],
        subX,
        top + groupRowHeight,
        widths[colIdx],
        subHeaderHeight,
        headerFontSize,
        lineHeight,
        fonts,
        'center',
        true,
        true,
        fill,
        padX,
        1.5,
      );
      subX += widths[colIdx];
    }
    x += spanWidth;
  }

  return top + combinedHeight;
}

function drawSummaryFooter(
  page: PDFPage,
  top: number,
  summaryBoxes: ReportSummaryBox[],
  innerWidth: number,
  marginX: number,
  fonts: ReportFonts,
): number {
  const totalWeight = summaryBoxes.reduce((sum, box) => sum + Math.max(1, box.widthWeight ?? 1), 0);
  const boxHeight = 34;
  let x = marginX;

  summaryBoxes.forEach((box) => {
    const width = (Math.max(1, box.widthWeight ?? 1) / totalWeight) * innerWidth;
    const lines = box.value !== undefined ? [box.label, box.value] : [box.label];
    drawAlignedCell(
      page,
      lines,
      x,
      top,
      width,
      boxHeight,
      8.5,
      12.5,
      fonts,
      'center',
      true,
      true,
      HEADER_FILL,
    );
    x += width;
  });

  return top + boxHeight;
}

function drawFooterLegend(
  initialPage: PDFPage,
  initialTop: number,
  legend: ReportFooterLegend,
  innerWidth: number,
  pageWidth: number,
  pageHeight: number,
  maxBottomY: number,
  pdf: PDFDocument,
  template: ReportExportTemplate<unknown>,
  fonts: ReportFonts,
  layout: ResolvedPdfLayout,
): { page: PDFPage; top: number } {
  if (legend.items.length === 0) return { page: initialPage, top: initialTop };
  const cols = Math.max(1, legend.columns ?? 3);
  const colWidth = innerWidth / cols;
  const fontSize = 7.5;
  const lineHeight = 9.5;
  const titleHeight = 16;
  let page = initialPage;
  let top = initialTop;

  const drawTitleBar = () => {
    drawAlignedCell(
      page,
      [legend.title],
      layout.marginX,
      top,
      innerWidth,
      titleHeight,
      8,
      10,
      fonts,
      'left',
      true,
      true,
      HEADER_FILL,
      4,
      2,
    );
    top += titleHeight;
  };

  if (top + titleHeight + 16 > maxBottomY) {
    page = pdf.addPage([pageWidth, pageHeight]);
    top = drawContinuationHeader(page, template, fonts, layout);
  }
  drawTitleBar();

  for (let i = 0; i < legend.items.length; i += cols) {
    const slice = legend.items.slice(i, i + cols);
    const wrapped = slice.map((item) => wrapCellValue(item, colWidth - 8, fontSize, fonts, false));
    const maxLines = Math.max(1, ...wrapped.map((lines) => lines.length));
    const rowHeight = Math.max(14, maxLines * lineHeight + 4);

    if (top + rowHeight > maxBottomY) {
      page = pdf.addPage([pageWidth, pageHeight]);
      top = drawContinuationHeader(page, template, fonts, layout);
      drawTitleBar();
    }

    for (let colIdx = 0; colIdx < cols; colIdx += 1) {
      drawAlignedCell(
        page,
        wrapped[colIdx] ?? [''],
        layout.marginX + colIdx * colWidth,
        top,
        colWidth,
        rowHeight,
        fontSize,
        lineHeight,
        fonts,
        'left',
        false,
        true,
        undefined,
        4,
        2,
      );
    }
    top += rowHeight;
  }

  return { page, top };
}

interface PreparedTotalsRow {
  height: number;
  draw: (targetPage: PDFPage, targetTop: number) => void;
}

function prepareColumnTotalsRow<TRow>(
  columns: ReportExportColumn<TRow>[],
  widths: number[],
  totals: ReportColumnTotalsRow,
  fonts: ReportFonts,
  layout: ResolvedPdfLayout,
): PreparedTotalsRow {
  const fontSize = layout.cellFontSize;
  const lineHeight = layout.cellLineHeight;
  const padX = layout.cellPaddingX;
  const padY = layout.cellPaddingY;
  const totalsFill = layout.headerFill === 'none' ? rgb(0.95, 0.96, 0.97) : HEADER_FILL;
  const matchedIndices = columns
    .map((col, idx) => (Object.prototype.hasOwnProperty.call(totals.cells, col.id) ? idx : -1))
    .filter((idx) => idx >= 0);
  const firstTotalIdx = matchedIndices.length > 0 ? matchedIndices[0] : columns.length;

  const labelSpanWidth = widths.slice(0, firstTotalIdx).reduce((acc, w) => acc + w, 0);
  const labelLines = firstTotalIdx > 0
    ? wrapCellValue(totals.label, labelSpanWidth - padX * 2, fontSize, fonts, true)
    : [];

  const trailingLines = columns.slice(firstTotalIdx).map((col, offset) => {
    const colIdx = firstTotalIdx + offset;
    const cell = totals.cells[col.id];
    if (!cell) return [''];
    return wrapCellValue(cell.pdfValue, widths[colIdx] - padX * 2, fontSize, fonts, true);
  });

  const maxLines = Math.max(
    1,
    labelLines.length,
    ...trailingLines.map((lines) => lines.length),
  );
  const rowHeight = Math.max(layout.minRowHeight + 2, maxLines * lineHeight + padY * 2 + 2);

  return {
    height: rowHeight,
    draw: (targetPage, targetTop) => {
      let x = layout.marginX;
      if (firstTotalIdx > 0) {
        drawAlignedCell(
          targetPage,
          labelLines,
          x,
          targetTop,
          labelSpanWidth,
          rowHeight,
          fontSize,
          lineHeight,
          fonts,
          totals.labelAlign ?? 'right',
          true,
          true,
          totalsFill,
          padX,
          padY,
        );
        x += labelSpanWidth;
      }

      for (let colIdx = firstTotalIdx; colIdx < columns.length; colIdx += 1) {
        const col = columns[colIdx];
        const cell = totals.cells[col.id];
        const lines = trailingLines[colIdx - firstTotalIdx] ?? [''];
        drawAlignedCell(
          targetPage,
          lines,
          x,
          targetTop,
          widths[colIdx],
          rowHeight,
          fontSize,
          lineHeight,
          fonts,
          cell?.align ?? col.align ?? 'right',
          true,
          true,
          totalsFill,
          padX,
          padY,
        );
        x += widths[colIdx];
      }
    },
  };
}

export async function generateReportPdfBytes<TRow>(
  template: ReportExportTemplate<TRow>,
  rows: TRow[],
  options: { loadAsset?: ReportAssetLoader } = {},
): Promise<Uint8Array> {
  const layout = resolvePdfLayout(template.pdfLayout);
  const orientation = template.orientation ?? 'landscape';
  const pageWidth = orientation === 'landscape' ? A4_LONG : A4_SHORT;
  const pageHeight = orientation === 'landscape' ? A4_SHORT : A4_LONG;
  const innerWidth = pageWidth - layout.marginX * 2;
  const maxBottomY = pageHeight - layout.marginBottom;

  const pdfColumns = template.columns.filter((col) => !col.pdfHidden);
  const pdf = await PDFDocument.create();
  const fonts = await loadFonts(pdf, options.loadAsset ?? fetchBrowserAsset);
  const widths = normalizeColumnWidths(pdfColumns, innerWidth);
  const groups = computeHeaderGroups(pdfColumns);

  const cellFontSize = layout.cellFontSize;
  const cellLineHeight = layout.cellLineHeight;
  const padX = layout.cellPaddingX;
  const padY = layout.cellPaddingY;
  const verticalBordersOnly = layout.rowBorders === 'vertical-only';

  let page = pdf.addPage([pageWidth, pageHeight]);
  let top = drawFirstPageBanner(page, template, pageWidth, fonts, layout);
  top = drawTableHeader(page, top, pdfColumns, widths, groups, fonts, layout);

  const totals = template.totalsRow?.(rows) ?? null;
  let rowsDrawnOnPage = 0;

  if (rows.length === 0) {
    drawAlignedCell(
      page,
      [template.emptyMessage || 'कुनै विवरण भेटिएन।'],
      layout.marginX,
      top,
      innerWidth,
      24,
      8.5,
      11,
      fonts,
      'center',
      false,
      true,
    );
    top += 24;
  } else {
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      const cellLines = pdfColumns.map((col, colIdx) => {
        const raw = col.pdfValue(row, rowIndex);
        return wrapCellValue(raw, widths[colIdx] - padX * 2, cellFontSize, fonts, false);
      });
      const maxLines = Math.max(1, ...cellLines.map((lines) => lines.length));
      const rowHeight = Math.max(layout.minRowHeight, maxLines * cellLineHeight + padY * 2);

      if (top + rowHeight > maxBottomY) {
        if (verticalBordersOnly && rowsDrawnOnPage > 0) {
          drawHorizontalTableBorder(page, top, layout.marginX, pageWidth);
        }
        page = pdf.addPage([pageWidth, pageHeight]);
        top = drawContinuationHeader(page, template, fonts, layout);
        top = drawTableHeader(page, top, pdfColumns, widths, groups, fonts, layout);
        rowsDrawnOnPage = 0;
      }

      let x = layout.marginX;
      pdfColumns.forEach((col, colIdx) => {
        drawAlignedCell(
          page,
          cellLines[colIdx],
          x,
          top,
          widths[colIdx],
          rowHeight,
          cellFontSize,
          cellLineHeight,
          fonts,
          col.align ?? 'left',
          false,
          maxLines === 1,
          undefined,
          padX,
          padY,
          verticalBordersOnly,
        );
        x += widths[colIdx];
      });
      top += rowHeight;
      rowsDrawnOnPage += 1;
    }

    if (verticalBordersOnly && rowsDrawnOnPage > 0 && !totals) {
      drawHorizontalTableBorder(page, top, layout.marginX, pageWidth);
    }
  }

  if (totals) {
    const preparedTotals = prepareColumnTotalsRow(pdfColumns, widths, totals, fonts, layout);
    if (top + preparedTotals.height > maxBottomY) {
      if (verticalBordersOnly && rowsDrawnOnPage > 0) {
        drawHorizontalTableBorder(page, top, layout.marginX, pageWidth);
      }
      page = pdf.addPage([pageWidth, pageHeight]);
      top = drawContinuationHeader(page, template, fonts, layout);
      top = drawTableHeader(page, top, pdfColumns, widths, groups, fonts, layout);
    }
    preparedTotals.draw(page, top);
    top += preparedTotals.height;
  }

  const summaryBoxes = template.summaryFooter?.(rows) ?? [];
  if (summaryBoxes.length > 0) {
    const summaryHeight = 42;
    if (top + summaryHeight > maxBottomY) {
      page = pdf.addPage([pageWidth, pageHeight]);
      top = drawContinuationHeader(page, template, fonts, layout);
    } else {
      top += 8;
    }
    top = drawSummaryFooter(page, top, summaryBoxes, innerWidth, layout.marginX, fonts);
  }

  if (template.footerLegend?.items.length) {
    top += 8;
    const legendResult = drawFooterLegend(
      page,
      top,
      template.footerLegend,
      innerWidth,
      pageWidth,
      pageHeight,
      maxBottomY,
      pdf,
      template as ReportExportTemplate<unknown>,
      fonts,
      layout,
    );
    page = legendResult.page;
    top = legendResult.top;
  }

  if (layout.pageNumbers) {
    const pages = pdf.getPages();
    const totalPagesText = toNepaliDigits(pages.length);
    const footerTop = pageHeight - Math.max(10, layout.marginBottom - 5);
    pages.forEach((pdfPage, index) => {
      const label = `पृष्ठ ${toNepaliDigits(index + 1)} / ${totalPagesText}`;
      const labelWidth = measureText(label, 6.8, fonts, false);
      drawTextLine(pdfPage, label, pageWidth - layout.marginX - labelWidth, footerTop, 6.8, fonts, false, MUTED_TEXT_COLOR);
    });
  }

  const bytes = await pdf.save();
  if (bytes.length < 8 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') {
    throw new Error('Report PDF generation returned an invalid PDF document.');
  }
  return bytes;
}

export async function exportReportPdf<TRow>(
  template: ReportExportTemplate<TRow>,
  rows: TRow[],
  options: { openInNewTab?: boolean; loadAsset?: ReportAssetLoader } = {},
): Promise<void> {
  const bytes = await generateReportPdfBytes(template, rows, { loadAsset: options.loadAsset });
  const copy = new ArrayBuffer(bytes.length);
  new Uint8Array(copy).set(bytes);
  const blob = new Blob([copy], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  if (options.openInNewTab) {
    const tab = window.open(url, '_blank', 'noopener,noreferrer');
    if (!tab) {
      const link = document.createElement('a');
      link.href = url;
      link.download = `${template.filename}.pdf`;
      link.click();
    }
  } else {
    const link = document.createElement('a');
    link.href = url;
    link.download = `${template.filename}.pdf`;
    link.click();
  }

  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
