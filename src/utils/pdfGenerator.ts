import { jsPDF } from 'jspdf';
import { AppUser, Customer, QuotationBatch, RFQ } from '../types/rfq';
import {
  formatDisplayDate,
  formatIdr,
  getTodayIsoDate,
  isItemDropshipOrNonPhysical,
} from './formatters';

export function downloadQuotationPdf(
  rfq: RFQ,
  batch: QuotationBatch,
  users: AppUser[] = [],
  customers: Customer[] = [],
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
  const matchedCustomer = customers.find(
    (c) =>
      c.id.toLowerCase() === (rfq.customerId || '').toLowerCase() ||
      c.companyName.trim().toLowerCase() === (rfq.customerName || '').trim().toLowerCase(),
  );
  const effectiveTopDays = rfq.topDays ?? matchedCustomer?.topDays ?? 30;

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

  // === CUSTOMER & COMMERCIAL PIC TWO-COLUMN CARD (AUTO-WRAPPED) ===
  const colLeftX = margin + 4;
  const colMid = margin + contentWidth / 2 + 2;
  const leftMaxW = contentWidth / 2 - 8;
  const rightMaxW = pageWidth - margin - colMid - 4;
  const lineH = 3.8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const custNameLines = doc.splitTextToSize(rfq.customerName || '-', leftMaxW).slice(0, 2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const addressLines = doc.splitTextToSize(rfq.customerAddress || '-', leftMaxW).slice(0, 2);
  const attnLines = doc.splitTextToSize(`Attention: ${rfq.customerPicEmail}`, leftMaxW).slice(0, 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  const projectTitleLines = doc.splitTextToSize(rfq.title || '-', rightMaxW).slice(0, 2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const salesRepLines = doc.splitTextToSize(
    `Sales Rep: ${rfq.salesName} (${rfq.salesEmail})`,
    rightMaxW,
  );
  const salesAdminLines = salesAdminUser
    ? doc.splitTextToSize(
        `Sales Admin PIC: ${salesAdminUser.name} (${salesAdminUser.email})`,
        rightMaxW,
      )
    : [];
  const topLineText = `Terms of Payment: TOP ${effectiveTopDays} Days · Currency: IDR`;

  const leftBodyHeight =
    custNameLines.length * 4.2 + addressLines.length * lineH + attnLines.length * lineH + 4;
  const rightBodyHeight =
    projectTitleLines.length * 4.2 +
    salesRepLines.length * lineH +
    (salesAdminLines.length > 0 ? salesAdminLines.length * lineH + 1 : 0) +
    lineH +
    4.5;
  const boxHeight = Math.max(32, 10 + Math.max(leftBodyHeight, rightBodyHeight) + 3);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, boxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('PREPARED FOR (CUSTOMER)', colLeftX, y + 5.5);
  doc.text('COMMERCIAL & ACCOUNT CONTACTS', colMid, y + 5.5);

  // Left column text
  let ly = y + 11;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(custNameLines, colLeftX, ly);
  ly += custNameLines.length * 4.2 + 0.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(addressLines, colLeftX, ly);
  ly += addressLines.length * lineH + 1.2;
  doc.text(attnLines, colLeftX, ly);

  // Right column text
  let ry = y + 11;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(projectTitleLines, colMid, ry);
  ry += projectTitleLines.length * 4.2 + 0.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(salesRepLines, colMid, ry);
  ry += salesRepLines.length * lineH + 1;
  if (salesAdminLines.length > 0) {
    doc.text(salesAdminLines, colMid, ry);
    ry += salesAdminLines.length * lineH + 1;
  }
  doc.text(topLineText, colMid, ry);

  y += boxHeight + 7;

  // === ITEMIZED QUOTATION TABLE (NO COGS, MARGIN, OR COF EXPOSED) ===
  const colWidths = {
    no: 7,
    desc: 59,
    cat: 23,
    qty: 10,
    unit: 28,
    ship: 27,
    total: 28,
  };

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
    doc.rect(margin, yPos, contentWidth, 9, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(255, 255, 255);
    doc.text('No', colX.no + 2, yPos + 5.8);
    doc.text('Item Description', colX.desc + 2, yPos + 5.8);
    doc.text('Category', colX.cat + 2, yPos + 5.8);
    doc.text('Qty', colX.qty + colWidths.qty - 2, yPos + 5.8, { align: 'right' });
    doc.text('Unit Price (Excl. PPN)', colX.unit + colWidths.unit - 2, yPos + 5.8, {
      align: 'right',
    });
    doc.text('Shipping/Handling', colX.ship + colWidths.ship - 2, yPos + 5.8, {
      align: 'right',
    });
    doc.text('Line Total (Excl. PPN)', colX.total + colWidths.total - 2, yPos + 5.8, {
      align: 'right',
    });
    return yPos + 9;
  };

  y = drawTableHeader(y);

  let computedItemsSubtotalExclPpn = 0;
  let computedShippingTotal = 0;
  let hasWarehouseItem = false;

  batchItems.forEach((item, idx) => {
    const unitSell = item.sellingPriceIdr || 0;
    const isDropship = isItemDropshipOrNonPhysical(item);
    if (!isDropship && item.shippingType === 'VIA_WAREHOUSE') {
      hasWarehouseItem = true;
    }
    const shipCost = isDropship ? 0 : item.shippingCostTotalIdr ?? item.shipping_cost ?? 0;
    const lineTotal =
      item.finalLineTotalIdr && item.finalLineTotalIdr > 0
        ? item.finalLineTotalIdr
        : unitSell * item.quantity + shipCost;

    computedItemsSubtotalExclPpn += Math.max(0, lineTotal - shipCost);
    computedShippingTotal += shipCost;

    const descLines = doc.splitTextToSize(item.title, colWidths.desc - 4);
    const noteLine = item.productNotes
      ? doc.splitTextToSize(`Spec: ${item.productNotes}`, colWidths.desc - 4).slice(0, 2)
      : [];
    const totalDescLines = descLines.length + noteLine.length;
    const rowHeight = Math.max(11, totalDescLines * 3.8 + 5);

    if (y + rowHeight > pageHeight - 66) {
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
    doc.setFontSize(7.6);
    doc.setTextColor(51, 65, 85);
    const catLines = doc.splitTextToSize(item.category, colWidths.cat - 3);
    doc.text(catLines, colX.cat + 2, y + 5.2);

    doc.text(String(item.quantity), colX.qty + colWidths.qty - 2, y + 5.2, { align: 'right' });
    doc.text(formatIdr(unitSell), colX.unit + colWidths.unit - 2, y + 5.2, { align: 'right' });

    const shippingLabel =
      shipCost > 0
        ? formatIdr(shipCost)
        : item.isDropship || item.shippingType === 'DIRECT_DROPSHIP'
        ? 'Rp 0 - Dropship'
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
  if (y > pageHeight - 70) {
    doc.addPage();
    y = 20;
  }

  // === TOTALS & COMMERCIAL TERMS ===
  const effectiveOtherCost = Math.max(
    0,
    Math.round(batch.otherCostIdr ?? rfq.otherCostIdr ?? 0),
  );
  const effectiveOtherDesc = (
    batch.otherCostDescription ??
    rfq.otherCostDescription ??
    ''
  ).trim();
  const effectiveShipping = batch.shippingTotalIdr ?? computedShippingTotal;
  const effectiveSubtotal =
    batch.subtotal_excl_ppn ??
    batch.subtotalIdr ??
    computedItemsSubtotalExclPpn + effectiveShipping + effectiveOtherCost;
  const effectivePpnRate =
    batch.ppn_rate ?? batch.ppnRate ?? (batch.includeTaxPpn ? 11 : 0);
  const effectivePpn =
    batch.ppn_amount ??
    batch.ppnIdr ??
    Math.round(effectiveSubtotal * (effectivePpnRate / 100));
  const effectiveTotal =
    batch.grand_total_incl_ppn ?? batch.totalIdr ?? effectiveSubtotal + effectivePpn;

  // Left: Commercial Terms
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Commercial Terms & Conditions', margin, y + 4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(71, 85, 105);
  const terms = [
    '1. All prices are quoted in Indonesian Rupiah (IDR).',
    effectivePpnRate > 0
      ? `2. Line prices exclude PPN; ${effectivePpnRate}% PPN is applied on Total Subtotal.`
      : '2. Prices exclude PPN (0% PPN / Tax-Exempt status applies as detailed above).',
    `3. Terms of Payment: TOP ${effectiveTopDays} Days from invoice receipt.`,
    '4. Direct Dropship items include standard delivery; warehouse shipping is itemized.',
    validUntil
      ? `5. Quotation remains valid until ${formatDisplayDate(validUntil)}.`
      : '5. Quotation validity is subject to principal stock confirmation.',
    '6. Address Purchase Order (PO) to PT BFBPerjuangan Teknologi Nusantara.',
  ];
  terms.forEach((line, i) => {
    const wrapped = doc.splitTextToSize(line, contentWidth - 94);
    doc.text(wrapped[0] || line, margin, y + 10 + i * 4.5);
  });

  // Right: Financial Summary Box
  const sumWidth = 88;
  const sumX = pageWidth - margin - sumWidth;
  const hasOtherCost = effectiveOtherCost > 0;
  const otherLabel = hasOtherCost
    ? `Biaya Lain-Lain${effectiveOtherDesc ? ` (${effectiveOtherDesc})` : ''}`
    : '';
  const otherLabelLines = hasOtherCost
    ? doc.splitTextToSize(otherLabel, sumWidth - 36).slice(0, 2)
    : [];
  const otherRowHeight = hasOtherCost ? Math.max(5.8, otherLabelLines.length * 3.8 + 2) : 0;
  const sumHeight = 40 + otherRowHeight;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(sumX, y, sumWidth, sumHeight, 2, 2, 'FD');

  let sy = y + 6.2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Items Subtotal (Excl. PPN)', sumX + 4, sy);
  doc.setTextColor(15, 23, 42);
  doc.text(formatIdr(computedItemsSubtotalExclPpn), sumX + sumWidth - 4, sy, { align: 'right' });

  sy += 5.5;
  doc.setTextColor(71, 85, 105);
  doc.text('Shipping / Freight', sumX + 4, sy);
  doc.setTextColor(15, 23, 42);
  const totalShipLabel =
    effectiveShipping > 0
      ? formatIdr(effectiveShipping)
      : hasWarehouseItem
      ? 'Rp 0'
      : 'Rp 0 - Dropship';
  doc.text(totalShipLabel, sumX + sumWidth - 4, sy, { align: 'right' });

  if (hasOtherCost) {
    sy += 5.5;
    doc.setTextColor(71, 85, 105);
    doc.text(otherLabelLines, sumX + 4, sy);
    doc.setTextColor(15, 23, 42);
    doc.text(formatIdr(effectiveOtherCost), sumX + sumWidth - 4, sy, { align: 'right' });
    if (otherLabelLines.length > 1) {
      sy += (otherLabelLines.length - 1) * 3.5;
    }
  }

  sy += 5.5;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text('Subtotal (Exclude PPN)', sumX + 4, sy);
  doc.setTextColor(15, 23, 42);
  doc.text(formatIdr(effectiveSubtotal), sumX + sumWidth - 4, sy, { align: 'right' });

  sy += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(
    effectivePpnRate > 0 ? `PPN (${effectivePpnRate}%)` : 'PPN (0% - Tax Exempt)',
    sumX + 4,
    sy,
  );
  doc.setTextColor(15, 23, 42);
  doc.text(formatIdr(effectivePpn), sumX + sumWidth - 4, sy, { align: 'right' });

  sy += 3.5;
  doc.setDrawColor(203, 213, 225);
  doc.line(sumX + 4, sy, sumX + sumWidth - 4, sy);

  sy += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Grand Total (Include PPN)', sumX + 4, sy);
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

