import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AppUser, BrandingSettings, Customer, QuotationBatch, RFQ } from '../types/rfq';
import {
  calculateCofPercent,
  computeLinePricing,
  getMinMarginPercent,
  getTodayIsoDate,
  isItemDropshipOrNonPhysical,
  isItemPricedForCustomerQuote,
} from './formatters';

const BRANDING_CACHE_KEY = 'bfbperjuangan_branding_v1';

const DEFAULT_BRANDING: BrandingSettings = {
  branding_logo_left: '',
  branding_logo_right: '',
  branding_footer_banner: '',
};

let cachedBrandingSettings: BrandingSettings | null = null;

export function setPdfBrandingSettings(settings: BrandingSettings): void {
  cachedBrandingSettings = { ...settings };
}

export function getPdfBrandingSettings(): BrandingSettings {
  if (cachedBrandingSettings) return cachedBrandingSettings;
  try {
    const raw = localStorage.getItem(BRANDING_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BrandingSettings>;
      return {
        branding_logo_left: parsed.branding_logo_left || '',
        branding_logo_right: parsed.branding_logo_right || '',
        branding_footer_banner: parsed.branding_footer_banner || '',
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_BRANDING;
}

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function formatIndonesianDate(isoDateOrTimestamp: string): string {
  const datePart = (isoDateOrTimestamp || getTodayIsoDate()).slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return isoDateOrTimestamp;
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!year || monthIdx < 0 || monthIdx > 11 || !day) return isoDateOrTimestamp;
  return `${String(day).padStart(2, '0')} ${INDONESIAN_MONTHS[monthIdx]} ${year}`;
}

function getYyMmFromDate(isoDateOrTimestamp: string): string {
  const datePart = (isoDateOrTimestamp || getTodayIsoDate()).slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length === 3 && parts[0].length === 4 && parts[1].length === 2) {
    return `${parts[0].slice(2)}${parts[1]}`;
  }
  const now = new Date();
  return `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function formatDotsIdr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rp ${new Intl.NumberFormat('id-ID').format(safe)}`;
}

function formatRecipientNameFromEmail(email: string): string {
  const local = (email || '').split('@')[0]?.trim() || '';
  if (!local) return 'Procurement';
  const genericKeywords = [
    'procurement',
    'purchasing',
    'procure',
    'vendor',
    'sourcing',
    'admin',
    'info',
    'sales',
    'finance',
    'desk',
    'ops',
    'supplychain',
    'it',
  ];
  const tokens = local
    .split(/[._-]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (
    tokens.length === 0 ||
    tokens.every((t) => genericKeywords.includes(t.toLowerCase()))
  ) {
    return 'Procurement';
  }
  return tokens
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase())
    .join(' ');
}

function sanitizeFilePart(value: string): string {
  return (value || '').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
}

interface LoadedRasterImage {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

async function loadImageForPdf(src: string): Promise<LoadedRasterImage | null> {
  const cleanSrc = (src || '').trim();
  if (!cleanSrc) return null;

  return new Promise((resolve) => {
    const img = new window.Image();
    if (!cleanSrc.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = window.setTimeout(() => resolve(null), 4000);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        const isPng =
          cleanSrc.startsWith('data:image/png') ||
          /\.png(\?|$)/i.test(cleanSrc);

        if (cleanSrc.startsWith('data:image/png') || cleanSrc.startsWith('data:image/jpeg')) {
          resolve({
            dataUrl: cleanSrc,
            format: isPng ? 'PNG' : 'JPEG',
            width: w,
            height: h,
          });
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = isPng
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', 0.9);
        resolve({
          dataUrl,
          format: isPng ? 'PNG' : 'JPEG',
          width: w,
          height: h,
        });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };

    img.src = cleanSrc;
  });
}

function drawVectorGdnLogo(doc: jsPDF, x: number, y: number): void {
  // Vector badge: GDN — Global Digital Niaga
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(x, y, 12, 9.5, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('GDN', x + 6, y + 6.2, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Global Digital Niaga', x + 14.5, y + 4.3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('PT Global Digital Niaga Tbk', x + 14.5, y + 8.3);
}

function drawVectorBlibliLogo(doc: jsPDF, rightX: number, y: number): void {
  // Vector badge: blibli for business
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(0, 149, 218); // Blibli cyan-blue
  doc.text('blibli', rightX, y + 5.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('for business', rightX, y + 9.8, { align: 'right' });
}

function drawFooterBannerOnCurrentPage(
  doc: jsPDF,
  pageWidth: number,
  pageHeight: number,
  footerImg: LoadedRasterImage | null,
): void {
  const bannerHeight = 13;
  const bannerY = pageHeight - bannerHeight;

  if (footerImg) {
    const scale = Math.min(pageWidth / footerImg.width, bannerHeight / footerImg.height);
    const drawW = footerImg.width * scale;
    const drawH = footerImg.height * scale;
    const drawX = (pageWidth - drawW) / 2;
    const drawY = pageHeight - drawH;
    doc.addImage(footerImg.dataUrl, footerImg.format, drawX, drawY, drawW, drawH);
    return;
  }

  // Crisp Blibli blue footer strip default
  doc.setFillColor(0, 149, 218);
  doc.rect(0, bannerY, pageWidth, bannerHeight, 'F');
  doc.setFillColor(0, 118, 178);
  doc.rect(0, bannerY, pageWidth, 1.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  doc.text('PT Global Digital Niaga Tbk (Blibli for Business)', pageWidth / 2, bannerY + 5.2, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text(
    'Gedung Sarana Jaya, Jl. Budi Kemuliaan No.1, Gambir, Jakarta Pusat 10110 · +62 21 50881370',
    pageWidth / 2,
    bannerY + 9.6,
    { align: 'center' },
  );
}

export async function downloadQuotationPdf(
  rfq: RFQ,
  batch: QuotationBatch,
  users: AppUser[] = [],
  customers: Customer[] = [],
  branding?: BrandingSettings,
): Promise<void> {
  const activeBranding = branding ?? getPdfBrandingSettings();
  const [leftLogoImg, rightLogoImg, footerBannerImg] = await Promise.all([
    loadImageForPdf(activeBranding.branding_logo_left),
    loadImageForPdf(activeBranding.branding_logo_right),
    loadImageForPdf(activeBranding.branding_footer_banner),
  ]);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const footerReservedHeight = 17;

  const matchedCustomer = customers.find(
    (c) =>
      c.id.toLowerCase() === (rfq.customerId || '').toLowerCase() ||
      c.companyName.trim().toLowerCase() === (rfq.customerName || '').trim().toLowerCase(),
  );
  const effectiveTopDays =
    rfq.topDays !== null && rfq.topDays !== undefined
      ? Number(rfq.topDays)
      : matchedCustomer?.topDays !== null && matchedCustomer?.topDays !== undefined
      ? Number(matchedCustomer.topDays)
      : 0;

  const batchItems = rfq.items.filter((i) => batch.itemIds.includes(i.id));

  // Track which pages have footer banner drawn so every page gets one cleanly
  const drawnFooterPages = new Set<number>();
  const ensureFooterOnCurrentPage = () => {
    const pageNum = doc.getCurrentPageInfo().pageNumber;
    if (!drawnFooterPages.has(pageNum)) {
      drawFooterBannerOnCurrentPage(doc, pageWidth, pageHeight, footerBannerImg);
      drawnFooterPages.add(pageNum);
    }
  };

  // === 1. TOP HEADER ROW ===
  let y = 12;
  if (leftLogoImg) {
    const maxW = 54;
    const maxH = 12;
    const scale = Math.min(maxW / leftLogoImg.width, maxH / leftLogoImg.height);
    const drawW = leftLogoImg.width * scale;
    const drawH = leftLogoImg.height * scale;
    doc.addImage(leftLogoImg.dataUrl, leftLogoImg.format, margin, y, drawW, drawH);
  } else {
    drawVectorGdnLogo(doc, margin, y);
  }

  if (rightLogoImg) {
    const maxW = 48;
    const maxH = 12;
    const scale = Math.min(maxW / rightLogoImg.width, maxH / rightLogoImg.height);
    const drawW = rightLogoImg.width * scale;
    const drawH = rightLogoImg.height * scale;
    doc.addImage(
      rightLogoImg.dataUrl,
      rightLogoImg.format,
      pageWidth - margin - drawW,
      y,
      drawW,
      drawH,
    );
  } else {
    drawVectorBlibliLogo(doc, pageWidth - margin, y);
  }

  y += 15;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // === 2. METADATA BLOCK & RECIPIENT ===
  const issueDateIso = batch.createdAt ? batch.createdAt.slice(0, 10) : getTodayIsoDate();
  const indonesianDate = formatIndonesianDate(issueDateIso);
  const yymm = getYyMmFromDate(issueDateIso);
  const batchSeq = String(batch.batchNumber || 1).padStart(2, '0');
  const revNum = rfq.revisionNumber ?? rfq.negotiationRound ?? batch.revisionNumber ?? 0;
  const revSuffix = revNum > 0 ? ` · Rev ${revNum}` : '';
  const noPenawaran = `B2B/211/${yymm}/${rfq.rfqNumber}/${batchSeq}/1${revSuffix}`;

  const metaRows: Array<[string, string]> = [
    ['Tanggal', indonesianDate],
    ['No. Penawaran', noPenawaran],
    ['Reff RFQ', rfq.rfqNumber],
    ['Perihal', revNum > 0 ? `Surat Penawaran (Rev ${revNum})` : 'Surat Penawaran'],
  ];

  const labelX = margin;
  const colonX = margin + 30;
  const valX = margin + 33;

  doc.setFontSize(9);
  metaRows.forEach(([label, val], idx) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(label, labelX, y);
    doc.text(':', colonX, y);
    doc.setFont('helvetica', idx === 1 || idx === 3 ? 'bold' : 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(val, valX, y);
    y += 4.8;
  });

  y += 3.5;
  const picDisplay = formatRecipientNameFromEmail(rfq.customerPicEmail);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text('Kepada Yth.', margin, y);
  y += 4.5;
  doc.text(`Bapak/Ibu ${picDisplay}`, margin, y);
  y += 4.6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const customerCompanyLines = doc.splitTextToSize(rfq.customerName || '-', contentWidth);
  doc.text(customerCompanyLines, margin, y);
  y += customerCompanyLines.length * 4.5 + 3;

  // === 3. 7-COLUMN BORDERED LINE-ITEM TABLE (jspdf-autotable) ===
  const rawBatchPpn = Number(batch.ppn_rate ?? batch.ppnRate ?? 0);
  const activePpnRate = batch.includeTaxPpn
    ? rawBatchPpn > 0
      ? rawBatchPpn
      : 11
    : 0;

  let computedItemsSubtotalExclPpn = 0;
  let computedShippingTotal = 0;
  const pricedBatchItems: typeof batchItems = [];

  const tableBody = batchItems
    .map((item) => {
      const qty = Math.max(1, Number(item.quantity || 1));
      const cofPct =
        item.cofPercent !== null && item.cofPercent !== undefined
          ? Number(item.cofPercent)
          : calculateCofPercent(effectiveTopDays, item.category);
      const marginPct =
        item.markupPercent ?? item.requestedMarginPercent ?? getMinMarginPercent(item.category);
      const isDropship = isItemDropshipOrNonPhysical(item);
      const shipCost = isDropship
        ? 0
        : Number(item.shippingCostTotalIdr ?? item.shipping_cost ?? 0);

      const breakdown = computeLinePricing({
        cogsIdr: Number(item.cogsIdr || 0),
        quantity: qty,
        marginPercent: marginPct,
        cofPercent: cofPct,
        shippingCostIdr: shipCost,
      });

      const unitSellExclPpn =
        item.sellingPriceIdr && item.sellingPriceIdr > 0
          ? Math.round(item.sellingPriceIdr)
          : breakdown.unitSellingPrice;

      const lineExclPpn = unitSellExclPpn * qty;
      if (!isItemPricedForCustomerQuote(item, unitSellExclPpn, lineExclPpn)) {
        return null;
      }

      const lineInclPpn = Math.round(lineExclPpn * (1 + activePpnRate / 100));

      pricedBatchItems.push(item);
      computedItemsSubtotalExclPpn += lineExclPpn;
      computedShippingTotal += shipCost;

      const titleText = item.blibliSku
        ? `${item.title}\nSKU: ${item.blibliSku}`
        : item.title;
      const keteranganText = item.productNotes?.trim()
        ? `${item.productNotes.trim()} · ready berjalan, harga tidak mengikat, mohon konfirmasi sebelum PO`
        : 'ready berjalan, harga tidak mengikat, mohon konfirmasi sebelum PO';

      return [
        titleText,
        String(qty),
        'Unit',
        keteranganText,
        formatDotsIdr(unitSellExclPpn),
        formatDotsIdr(lineExclPpn),
        formatDotsIdr(lineInclPpn),
      ];
    })
    .filter((row): row is string[] => row !== null);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin, bottom: footerReservedHeight + 4 },
    head: [
      [
        'Produk Blibli',
        'Qty',
        'Satuan',
        'Keterangan',
        'Harga per Unit',
        'Total Harga',
        'Total Harga Inc',
      ],
    ],
    body: tableBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: { top: 2.3, right: 2.2, bottom: 2.3, left: 2.2 },
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.2,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [0, 149, 218],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.8,
      halign: 'center',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 46, halign: 'left' },
      1: { cellWidth: 11, halign: 'center' },
      2: { cellWidth: 14, halign: 'center' },
      3: { cellWidth: 36, halign: 'center', fontSize: 7.2 },
      4: { cellWidth: 24, halign: 'right' },
      5: { cellWidth: 25, halign: 'right' },
      6: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
    },
    didDrawPage: () => {
      ensureFooterOnCurrentPage();
    },
  });

  const lastAutoTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
  y = (lastAutoTable?.finalY ?? y + 20) + 4;

  // === 4. RIGHT-ALIGNED TOTALS BOX DIRECTLY BELOW TABLE ===
  const effectiveOtherCost = Math.max(
    0,
    Math.round(batch.otherCostIdr ?? rfq.otherCostIdr ?? 0),
  );
  const effectiveOtherDesc = (
    batch.otherCostDescription ??
    rfq.otherCostDescription ??
    ''
  ).trim();
  const hasWarehousePricedItem = pricedBatchItems.some((i) => !isItemDropshipOrNonPhysical(i));
  const effectiveShipping =
    computedShippingTotal > 0
      ? Math.round(computedShippingTotal)
      : hasWarehousePricedItem
      ? Math.max(0, Math.round(batch.shippingTotalIdr ?? 0))
      : 0;
  const effectiveSubtotal =
    tableBody.length > 0
      ? computedItemsSubtotalExclPpn
      : Math.max(0, Math.round(batch.subtotal_excl_ppn ?? batch.subtotalIdr ?? 0));
  const effectivePpn =
    activePpnRate > 0 ? Math.round(effectiveSubtotal * (activePpnRate / 100)) : 0;
  const effectiveTotal =
    effectiveSubtotal + effectivePpn + effectiveShipping + effectiveOtherCost;

  const totalsRows: Array<[string, string]> = [];
  totalsRows.push(['Subtotal (Excl. PPN)', formatDotsIdr(effectiveSubtotal)]);
  totalsRows.push([
    activePpnRate > 0 ? `PPN (${activePpnRate}%)` : 'PPN (0% - Bebas Pajak)',
    formatDotsIdr(effectivePpn),
  ]);
  if (effectiveShipping > 0) {
    totalsRows.push(['Ongkos Kirim (Incl. PPN 1.1%)', formatDotsIdr(effectiveShipping)]);
  }
  if (effectiveOtherCost > 0) {
    totalsRows.push([
      `Biaya Lain-Lain${effectiveOtherDesc ? ` (${effectiveOtherDesc})` : ''}`,
      formatDotsIdr(effectiveOtherCost),
    ]);
  }
  totalsRows.push(['Grand Total', formatDotsIdr(effectiveTotal)]);

  const estimatedTotalsHeight = totalsRows.length * 7 + 4;
  if (y + estimatedTotalsHeight > pageHeight - footerReservedHeight) {
    doc.addPage();
    y = 16;
    ensureFooterOnCurrentPage();
  }

  const totalsBoxWidth = 86;
  const totalsLeftMargin = pageWidth - margin - totalsBoxWidth;

  autoTable(doc, {
    startY: y,
    margin: { left: totalsLeftMargin, right: margin, bottom: footerReservedHeight + 4 },
    body: totalsRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      cellPadding: { top: 2, right: 2.5, bottom: 2, left: 2.5 },
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { cellWidth: 48, halign: 'left', fontStyle: 'bold' },
      1: { cellWidth: 38, halign: 'right' },
    },
    didParseCell: (data) => {
      const isLastRow = data.row.index === totalsRows.length - 1;
      if (isLastRow) {
        data.cell.styles.fillColor = [239, 246, 255];
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fontSize = 8.8;
        if (data.column.index === 1) {
          data.cell.styles.textColor = [29, 78, 216];
        }
      }
    },
    didDrawPage: () => {
      ensureFooterOnCurrentPage();
    },
  });

  const totalsEndTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
  y = (totalsEndTable?.finalY ?? y + 26) + 7;

  // === 5. SYARAT & KETENTUAN + 6. SALES SIGNATURE ===
  const topClauseText =
    effectiveTopDays === 0
      ? '- Tempo pembayaran adalah CBD (Cash Before Delivery).'
      : `- Tempo pembayaran adalah TOP ${effectiveTopDays} hari kalender sejak invoice diterima.`;

  const shippingClauseText =
    effectiveShipping > 0
      ? '- Harga akhir sudah termasuk biaya pengiriman sesuai rincian di atas, belum termasuk pajak lainnya (jika ada).'
      : '- Harga akhir sudah termasuk biaya pengiriman, belum termasuk pajak lainnya (jika ada).';

  const termsLines = [
    shippingClauseText,
    '- Harga Franco Nasional',
    '- Jangka waktu pengiriman, tidak termasuk produk indent atau custom:',
    '   • Jabodetabek: 3 - 6 hari kerja',
    '   • Pulau Jawa, Bali, dan Sumatra: 6 - 11 Hari Kerja',
    '   • Pulau Kalimantan dan Indonesia Timur: 11 - 21 hari kerja',
    '- Penawaran berlaku selama 7 hari kalender sejak tanggal quotation.',
    topClauseText,
    '- Purchase Order yang telah dikirim akan dikonfirmasi dalam maksimal 2 hari kerja.',
    '- Purchase Order yang telah kami konfirmasi bersifat mengikat dan tidak dapat dibatalkan dengan alasan apapun.',
    '- Purchase Order yang tidak kami konfirmasi dapat dianggap batal.',
  ];

  // Pre-wrap lines cleanly to compute exact height needed for Terms + Signature
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const wrappedTerms: string[][] = termsLines.map((line) =>
    doc.splitTextToSize(line, contentWidth),
  );
  const termsLineHeight = 3.7;
  const totalTermsHeight =
    6 +
    wrappedTerms.reduce((acc, lines) => acc + lines.length * termsLineHeight + 0.5, 0) +
    32; // + signature block height

  if (y + totalTermsHeight > pageHeight - footerReservedHeight) {
    doc.addPage();
    y = 16;
    ensureFooterOnCurrentPage();
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);
  doc.text('Syarat & Ketentuan :', margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);

  wrappedTerms.forEach((lines) => {
    doc.text(lines, margin, y);
    y += lines.length * termsLineHeight + 0.6;
  });

  // === 6. SALES SIGNATURE BLOCK ===
  y += 4;
  if (y + 26 > pageHeight - footerReservedHeight) {
    doc.addPage();
    y = 18;
    ensureFooterOnCurrentPage();
  }

  const salesCreator =
    users.find(
      (u) =>
        u.id === rfq.salesId ||
        u.email.toLowerCase() === (rfq.salesEmail || '').toLowerCase(),
    ) ?? null;

  const salesName = salesCreator?.name || rfq.salesName;
  const salesPhone = salesCreator?.phone?.trim() || '';
  const salesEmail = salesCreator?.email || rfq.salesEmail;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Hormat kami,', margin, y);

  y += 12;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(salesName, margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(51, 65, 85);
  if (salesPhone) {
    y += 4.2;
    doc.text(salesPhone, margin, y);
  }
  y += 4.2;
  doc.text(salesEmail, margin, y);

  ensureFooterOnCurrentPage();

  const fileName = `Quotation ${sanitizeFilePart(rfq.rfqNumber)} - ${sanitizeFilePart(
    rfq.customerName,
  )}.pdf`;
  doc.save(fileName);
}
