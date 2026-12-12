import { jsPDF } from 'jspdf';
import { AppUser, QuotationBatch, RFQ } from '../types/rfq';
import { formatDisplayDate, formatIdr, getTodayIsoDate } from './formatters';

export function downloadQuotationPdf(
  rfq: RFQ,
  batch: QuotationBatch,
  users: AppUser[] = [],
): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const batchItems = rfq.items.filter((i) => batch.itemIds.includes(i.id));
  const validityDates = batchItems
    .map((i) => i.priceValidUntil)
    .filter(Boolean)
    .sort();
  const validUntil = batch.validUntil || validityDates[0] || '';

  const salesAdminUser =
    users.find((u) => u.id === batch.salesAdminId) ||
    (batch.salesAdminName
      ? { name: batch.salesAdminName, email: batch.salesAdminEmail || 'sales.admin@company.com' }
      : null);

  let y = 16;

  // === TOP HEADER BANNER ===
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(margin, y, 10, 10, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text('BF', margin + 2.2, y + 6.8);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(14);
  doc.text('PT BFBPerjuangan Teknologi Nusantara', margin + 13, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Menara Enterprise Lt. 12, Jl. Jend. Gatot Subroto Kav. 21, Jakarta Selatan 12930',
    margin + 13,
    y + 9.2,
  );

  // Right Quotation Metadata Box
  const isPartial = batchItems.length > 0 && batchItems.length < rfq.items.length;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(37, 99, 235); // blue-600
  doc.text(
    isPartial ? 'OFFICIAL QUOTATION (PARTIAL)' : 'OFFICIAL QUOTATION',
    pageWidth - margin,
    y + 2,
    { align: 'right' },
  );

  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(batch.quotationNumber, pageWidth - margin, y + 7.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const issueDateStr = formatDisplayDate(batch.createdAt.slice(0, 10) || getTodayIsoDate());
  doc.text(`RFQ Ref: ${rfq.rfqNumber}`, pageWidth - margin, y + 12.5, { align: 'right' });
  doc.text(`Quotation Date: ${issueDateStr}`, pageWidth - margin, y + 17, { align: 'right' });
  if (validUntil) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`Valid Until: ${formatDisplayDate(validUntil)}`, pageWidth - margin, y + 21.5, {
      align: 'right',
    });
  }

  y += 27;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // === CUSTOMER & COMMERCIAL PIC TWO-COLUMN CARD ===
  const boxHeight = 31;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, boxHeight, 2, 2, 'FD');

  const colMid = margin + contentWidth / 2 + 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('PREPARED FOR (CUSTOMER)', margin + 4, y + 5.5);
  doc.text('COMMERCIAL & ACCOUNT CONTACTS', colMid, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(rfq.customerName, margin + 4, y + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  const addressLines = doc.splitTextToSize(rfq.customerAddress || '-', contentWidth / 2 - 10);
  doc.text(addressLines.slice(0, 2), margin + 4, y + 15.5);
  doc.text(`Attention: ${rfq.customerPicEmail}`, margin + 4, y + 26.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  const projectTitleLines = doc.splitTextToSize(rfq.title, contentWidth / 2 - 8);
  doc.text(projectTitleLines[0] || rfq.title, colMid, y + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(`Sales Rep: ${rfq.salesName} (${rfq.salesEmail})`, colMid, y + 16.5);
  if (salesAdminUser) {
    doc.text(
      `Sales Admin PIC: ${salesAdminUser.name} (${salesAdminUser.email})`,
      colMid,
      y + 21.5,
    );
  }
  doc.text(`Currency: Indonesian Rupiah (IDR)`, colMid, y + 26.5);

  y += boxHeight + 7;

  // === ITEMIZED QUOTATION TABLE (NO COGS OR MARGIN EXPOSED) ===
  // Columns: No | Description | Category | Qty | Unit Selling Price | Shipping | Line Total
  const colWidths = {
    no: 8,
    desc: 64,
    cat: 26,
    qty: 12,
    unit: 26,
    ship: 22,
    total: 24,
  };
  // Total = 8 + 64 + 26 + 12 + 26 + 22 + 24 = 182mm (matches contentWidth = 210 - 28)

  const colX = {
    no: margin,
    desc: margin + colWidths.no,
    cat: margin + colWidths.no + colWidths.desc,
    qty: margin + colWidths.no + colWidths.desc + colWidths.cat,
    unit: margin + colWidths.no + colWidths.desc + colWidths.cat + colWidths.qty,
    ship:
      margin +
      colWidths.no +
      colWidths.desc +
      colWidths.cat +
      colWidths.qty +
      colWidths.unit,
    total:
      margin +
      colWidths.no +
      colWidths.desc +
      colWidths.cat +
      colWidths.qty +
      colWidths.unit +
      colWidths.ship,
  };

  const drawTableHeader = (yPos: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, yPos, contentWidth, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text('No', colX.no + 2, yPos + 5.5);
    doc.text('Item Description', colX.desc + 2, yPos + 5.5);
    doc.text('Category', colX.cat + 2, yPos + 5.5);
    doc.text('Qty', colX.qty + colWidths.qty - 2, yPos + 5.5, { align: 'right' });
    doc.text('Unit Selling Price', colX.unit + colWidths.unit - 2, yPos + 5.5, {
      align: 'right',
    });
    doc.text('Shipping', colX.ship + colWidths.ship - 2, yPos + 5.5, { align: 'right' });
    doc.text('Line Total', colX.total + colWidths.total - 2, yPos + 5.5, { align: 'right' });
    return yPos + 8.5;
  };

  y = drawTableHeader(y);

  let computedSubtotalBeforeTax = 0;
  let computedShippingTotal = 0;

  batchItems.forEach((item, idx) => {
    const unitSell = item.sellingPriceIdr || 0;
    const shipCost = item.shippingCostTotalIdr || 0;
    const lineTotal =
      item.finalLineTotalIdr && item.finalLineTotalIdr > 0
        ? item.finalLineTotalIdr
        : unitSell * item.quantity + shipCost;

    computedSubtotalBeforeTax += lineTotal;
    computedShippingTotal += shipCost;

    const descLines = doc.splitTextToSize(item.title, colWidths.desc - 4);
    const noteLine = item.productNotes
      ? doc.splitTextToSize(`Spec: ${item.productNotes}`, colWidths.desc - 4).slice(0, 2)
      : [];
    const totalDescLines = descLines.length + noteLine.length;
    const rowHeight = Math.max(11, totalDescLines * 3.8 + 5);

    if (y + rowHeight > pageHeight - 52) {
      doc.addPage();
      y = 18;
      y = drawTableHeader(y);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(String(idx + 1), colX.no + 2, y + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(descLines, colX.desc + 2, y + 5.2);

    if (noteLine.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(noteLine, colX.desc + 2, y + 5.2 + descLines.length * 3.8);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    const catLines = doc.splitTextToSize(item.category, colWidths.cat - 3);
    doc.text(catLines, colX.cat + 2, y + 5.2);

    doc.text(String(item.quantity), colX.qty + colWidths.qty - 2, y + 5.2, { align: 'right' });
    doc.text(formatIdr(unitSell), colX.unit + colWidths.unit - 2, y + 5.2, { align: 'right' });

    const shippingLabel =
      shipCost > 0
        ? formatIdr(shipCost)
        : item.shippingType === 'DIRECT_DROPSHIP'
        ? 'Included'
        : item.isNonPhysical || item.shippingType === 'NON_PHYSICAL'
        ? 'Rp 0'
        : 'Rp 0';
    doc.text(shippingLabel, colX.ship + colWidths.ship - 2, y + 5.2, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatIdr(lineTotal), colX.total + colWidths.total - 2, y + 5.2, {
      align: 'right',
    });

    y += rowHeight;
  });

  y += 8;
  if (y > pageHeight - 58) {
    doc.addPage();
    y = 20;
  }

  // === TOTALS & COMMERCIAL TERMS ===
  const subtotalBeforeShipping = computedSubtotalBeforeTax - computedShippingTotal;
  const effectiveSubtotal = batch.subtotalIdr || computedSubtotalBeforeTax;
  const effectivePpn = batch.ppnIdr ?? (batch.includeTaxPpn ? Math.round(effectiveSubtotal * 0.11) : 0);
  const effectiveTotal = batch.totalIdr || effectiveSubtotal + effectivePpn;

  // Left: Commercial Terms
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Commercial Terms & Conditions', margin, y + 4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  const terms = [
    '1. All prices are quoted in Indonesian Rupiah (IDR).',
    '2. Physical Direct Dropship items include standard delivery in unit price.',
    '3. Delivery schedule & warranty follow principal SLA per line item.',
    validUntil
      ? `4. Quotation remains valid until ${formatDisplayDate(validUntil)}.`
      : '4. Quotation validity is subject to principal stock confirmation.',
    '5. Address Purchase Order (PO) to PT BFBPerjuangan Teknologi Nusantara.',
  ];
  terms.forEach((line, i) => {
    doc.text(line, margin, y + 10 + i * 4.5);
  });

  // Right: Financial Summary Box
  const sumWidth = 76;
  const sumX = pageWidth - margin - sumWidth;
  const sumHeight = batch.includeTaxPpn ? 33 : 27;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(sumX, y, sumWidth, sumHeight, 2, 2, 'FD');

  let sy = y + 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Items Subtotal', sumX + 4, sy);
  doc.setTextColor(15, 23, 42);
  doc.text(formatIdr(subtotalBeforeShipping), sumX + sumWidth - 4, sy, { align: 'right' });

  sy += 5.5;
  doc.setTextColor(71, 85, 105);
  doc.text('Shipping & Handling', sumX + 4, sy);
  doc.setTextColor(15, 23, 42);
  doc.text(formatIdr(batch.shippingTotalIdr ?? computedShippingTotal), sumX + sumWidth - 4, sy, {
    align: 'right',
  });

  if (batch.includeTaxPpn) {
    sy += 5.5;
    doc.setTextColor(71, 85, 105);
    doc.text('PPN (11%)', sumX + 4, sy);
    doc.setTextColor(15, 23, 42);
    doc.text(formatIdr(effectivePpn), sumX + sumWidth - 4, sy, { align: 'right' });
  }

  sy += 3.5;
  doc.setDrawColor(203, 213, 225);
  doc.line(sumX + 4, sy, sumX + sumWidth - 4, sy);

  sy += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Grand Total', sumX + 4, sy);
  doc.setTextColor(29, 78, 216);
  doc.text(formatIdr(effectiveTotal), sumX + sumWidth - 4, sy, { align: 'right' });

  // Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Generated electronically by BFBPerjuangan B2B Quotation System · ${batch.quotationNumber}`,
    margin,
    pageHeight - 10,
  );

  doc.save(`${batch.quotationNumber}.pdf`);
}
