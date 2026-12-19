import { jsPDF } from 'jspdf';
import { Tenant } from '../types';
import { getTenantLogoPath } from './pdfExport';

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function escapeCsvCell(val: string | number | boolean | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportReportToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
  summaryRows: Array<Array<string | number | boolean | null | undefined>> = []
): void {
  const lines: string[] = [];
  lines.push(headers.map(escapeCsvCell).join(','));
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  if (summaryRows.length > 0) {
    lines.push('');
    for (const sRow of summaryRows) {
      lines.push(sRow.map(escapeCsvCell).join(','));
    }
  }
  // Prepend UTF-8 BOM for clean Excel opening with currency formatting
  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface ReportPdfOptions {
  tenant: Tenant;
  title: string;
  subtitle: string;
  filterSummary: string;
  summaryItems?: Array<{ label: string; value: string }>;
  columns: Array<{ header: string; widthWeight?: number; align?: 'left' | 'right' }>;
  rows: Array<Array<string | number>>;
  filename: string;
}

export async function exportReportTableToPdf({
  tenant,
  title,
  subtitle,
  filterSummary,
  summaryItems = [],
  columns,
  rows,
  filename,
}: ReportPdfOptions): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const logoSrc = getTenantLogoPath(tenant.id, tenant.logoUrl);
  const logoData = logoSrc.startsWith('data:image/') ? logoSrc : await loadImageAsDataUrl(logoSrc);

  const pageWidth = 297;
  const pageHeight = 210;
  const left = 14;
  const right = pageWidth - 14;
  const usableWidth = right - left;

  if (logoData) {
    const imgFmt = logoData.startsWith('data:image/png')
      ? 'PNG'
      : logoData.startsWith('data:image/webp')
      ? 'WEBP'
      : 'JPEG';
    doc.addImage(logoData, imgFmt, left, 10, 16, 16);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(`${tenant.name} — ${title}`, logoData ? left + 20 : left, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(subtitle, logoData ? left + 20 : left, 21);
  doc.text(`Filters: ${filterSummary || 'All records'}`, logoData ? left + 20 : left, 25.5);

  doc.text(
    `Generated: ${new Date().toISOString().slice(0, 10)} · ${tenant.poBoxAddress}`,
    right,
    16,
    { align: 'right' }
  );

  let y = 31;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(left, y, right, y);
  y += 5;

  if (summaryItems.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    const summaryText = summaryItems.map((s) => `${s.label}: ${s.value}`).join('   |   ');
    const wrappedSummary = doc.splitTextToSize(summaryText, usableWidth);
    doc.text(wrappedSummary, left, y);
    y += wrappedSummary.length * 4.2 + 3;
  }

  const totalWeight = columns.reduce((s, c) => s + (c.widthWeight || 1), 0);
  const colWidths = columns.map((c) => ((c.widthWeight || 1) / totalWeight) * usableWidth);

  const drawTableHeader = (startY: number) => {
    doc.setFillColor(241, 245, 249);
    doc.rect(left, startY, usableWidth, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    let x = left;
    columns.forEach((col, i) => {
      const w = colWidths[i];
      if (col.align === 'right') {
        doc.text(col.header, x + w - 2, startY + 5, { align: 'right' });
      } else {
        doc.text(col.header, x + 2, startY + 5);
      }
      x += w;
    });
    return startY + 7.5;
  };

  y = drawTableHeader(y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);

  for (const row of rows) {
    if (y > pageHeight - 16) {
      doc.addPage();
      y = drawTableHeader(14);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
    }

    let x = left;
    const cellLines = row.map((cell, idx) => {
      const str = String(cell ?? '-');
      const maxW = Math.max(8, colWidths[idx] - 3);
      return doc.splitTextToSize(str, maxW).slice(0, 2);
    });
    const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
    const rowHeight = Math.max(6.5, maxLines * 3.8 + 2.5);

    cellLines.forEach((lines, idx) => {
      const w = colWidths[idx];
      const align = columns[idx]?.align;
      lines.forEach((ln: string, lineIdx: number) => {
        if (align === 'right') {
          doc.text(ln, x + w - 2, y + 4 + lineIdx * 3.6, { align: 'right' });
        } else {
          doc.text(ln, x + 2, y + 4 + lineIdx * 3.6);
        }
      });
      x += w;
    });

    doc.setDrawColor(226, 232, 240);
    doc.line(left, y + rowHeight, right, y + rowHeight);
    y += rowHeight;
  }

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}
