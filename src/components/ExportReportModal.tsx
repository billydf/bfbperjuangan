import { useMemo, useState } from 'react';
import { Calendar, Download, FileSpreadsheet, X } from 'lucide-react';
import { getCategoriesForUser, getPicsForCategory } from '../data/seedData';
import { AppUser, ProductCategoryConfig, RFQ } from '../types/rfq';
import {
  calculateRfqProjectValue,
  formatIdr,
  matchesUnifiedStatusFilter,
  UnifiedStatusFilter,
} from '../utils/formatters';
import { StatusBadge } from './StatusBadge';

interface ExportReportModalProps {
  currentUser: AppUser;
  scopedRfqs: RFQ[];
  users: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  onClose: () => void;
}

type DatePreset = 'Today' | 'Last 7 Days' | 'This Month' | 'Last Month' | 'Custom Range';

const DATE_PRESETS: DatePreset[] = [
  'Today',
  'Last 7 Days',
  'This Month',
  'Last Month',
  'Custom Range',
];

const EXPORT_STATUS_OPTIONS: Array<{ value: UnifiedStatusFilter; label: string }> = [
  { value: 'All', label: 'All Statuses' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Accepted', label: 'Accepted' },
  { value: 'Partially Priced', label: 'Partially Priced' },
  { value: 'Priced / On Process', label: 'Priced / On Process' },
  { value: 'Waiting Sales Admin', label: 'Waiting Sales Admin' },
  { value: 'Quotation In Progress', label: 'Quotation In Progress' },
  {
    value: 'Quotation Ready / On-Going Negotiation',
    label: 'Quotation Ready / On-Going Negotiation',
  },
  { value: 'On-Going Negotiation', label: 'On-Going Negotiation' },
  { value: 'Re-Negotiation (Product Review)', label: 'Re-Negotiation (Product Review)' },
  { value: 'Win', label: 'Win' },
  { value: 'Loss', label: 'Loss' },
];

const EXPORT_HEADERS = [
  'RFQ Number',
  'Judul RFQ',
  'Nama Customer',
  'Nama Sales',
  'PIC Product',
  'Kategori',
  'Tanggal RFQ Creation',
  'Status RFQ',
  'Nilai RFQ (IDR)',
];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPresetRange(preset: Exclude<DatePreset, 'Custom Range'>): { from: string; to: string } {
  const now = new Date();
  const today = toIsoDate(now);

  if (preset === 'Today') {
    return { from: today, to: today };
  }
  if (preset === 'Last 7 Days') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { from: toIsoDate(start), to: today };
  }
  if (preset === 'This Month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: toIsoDate(start), to: today };
  }
  // Last Month
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth(), 0);
  return { from: toIsoDate(start), to: toIsoDate(end) };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function ExportReportModal({
  currentUser,
  scopedRfqs,
  users,
  categoryConfigs,
  onClose,
}: ExportReportModalProps) {
  const initialRange = getPresetRange('This Month');
  const [preset, setPreset] = useState<DatePreset>('This Month');
  const [fromDate, setFromDate] = useState<string>(initialRange.from);
  const [toDate, setToDate] = useState<string>(initialRange.to);
  const [statusFilter, setStatusFilter] = useState<UnifiedStatusFilter>('All');

  const isProductScopedRole =
    currentUser.role === 'PRODUCT_PIC' ||
    currentUser.role === 'PRODUCT_MANAGER' ||
    currentUser.role === 'VP_PRODUCT';

  const scopedCategories = useMemo(
    () =>
      isProductScopedRole
        ? getCategoriesForUser(currentUser, categoryConfigs)
        : undefined,
    [isProductScopedRole, currentUser, categoryConfigs],
  );

  const scopeDescription = useMemo(() => {
    switch (currentUser.role) {
      case 'SALES':
        return `Your personal RFQs (${currentUser.name} · ${currentUser.sector})`;
      case 'SALES_ADMIN':
        return `Sales Admin Quotation Queue & Completed Quotations (${currentUser.name})`;
      case 'PRODUCT_PIC':
        return `Assigned categories (${(currentUser.assignedCategories ?? []).join(', ') || 'None'})`;
      case 'SALES_MANAGER':
      case 'VP_SALES':
        return `Sales sector scope (${(currentUser.sectors ?? []).join(' + ')})`;
      case 'PRODUCT_MANAGER':
      case 'VP_PRODUCT':
        return `Product division scope (${(currentUser.productGroups ?? []).join(' + ')})`;
      case 'B2B_HEAD':
      case 'SUPER_ADMIN':
        return 'All enterprise RFQs across all Sales sectors & Product divisions';
    }
  }, [currentUser]);

  const handleSelectPreset = (nextPreset: DatePreset) => {
    setPreset(nextPreset);
    if (nextPreset !== 'Custom Range') {
      const range = getPresetRange(nextPreset);
      setFromDate(range.from);
      setToDate(range.to);
    }
  };

  const matchingRfqs = useMemo(() => {
    return scopedRfqs
      .filter((rfq) => {
        if (fromDate && rfq.createdDate < fromDate) return false;
        if (toDate && rfq.createdDate > toDate) return false;
        if (!matchesUnifiedStatusFilter(rfq.status, statusFilter, rfq.hasRevisionRequest)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.createdDate.localeCompare(a.createdDate));
  }, [scopedRfqs, fromDate, toDate, statusFilter]);

  const exportRows = useMemo(() => {
    return matchingRfqs.map((rfq) => {
      const relevantItems = scopedCategories
        ? rfq.items.filter((item) => scopedCategories.includes(item.category))
        : rfq.items;
      const itemsToSummarize = relevantItems.length > 0 ? relevantItems : rfq.items;

      const picSet = new Set<string>();
      const catSet = new Set<string>();

      for (const item of itemsToSummarize) {
        catSet.add(item.category);
        const livePics = getPicsForCategory(item.category, users);
        if (livePics.length > 0) {
          for (const pic of livePics) {
            picSet.add(pic.name);
          }
        } else if (item.assignedPicNames && item.assignedPicNames.length > 0) {
          for (const name of item.assignedPicNames) {
            picSet.add(name);
          }
        } else if (item.assignedPicName) {
          picSet.add(item.assignedPicName);
        }
      }

      const numericValue = Math.round(calculateRfqProjectValue(rfq, scopedCategories));

      return {
        rfq,
        rfqNumber: rfq.rfqNumber,
        judulRfq: rfq.title,
        namaCustomer: rfq.customerName,
        namaSales: rfq.salesName,
        picProduct: Array.from(picSet).join(', ') || '-',
        kategori: Array.from(catSet).join(', ') || '-',
        tanggalCreation: rfq.createdDate,
        statusRfq: rfq.status,
        nilaiRfqIdr: numericValue,
      };
    });
  }, [matchingRfqs, scopedCategories, users]);

  const totalPreviewValue = useMemo(
    () => exportRows.reduce((sum, r) => sum + r.nilaiRfqIdr, 0),
    [exportRows],
  );

  const handleDownloadCsv = () => {
    if (exportRows.length === 0) return;

    const csvLines = [
      EXPORT_HEADERS.map(escapeCsvCell).join(','),
      ...exportRows.map((row) =>
        [
          row.rfqNumber,
          row.judulRfq,
          row.namaCustomer,
          row.namaSales,
          row.picProduct,
          row.kategori,
          row.tanggalCreation,
          row.statusRfq,
          row.nilaiRfqIdr,
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];

    // UTF-8 with BOM so Microsoft Excel opens columns and characters cleanly
    const csvContent = '\uFEFF' + csvLines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const safeFrom = fromDate || 'start';
    const safeTo = toDate || 'end';
    const roleSlug = currentUser.role.toLowerCase();
    const filename = `RFQ_Report_${roleSlug}_${safeFrom}_to_${safeTo}.csv`;

    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-800">
                Export RFQ Summary Report (CSV / Excel)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Visibility Scope: <span className="font-medium text-slate-700">{scopeDescription}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Controls */}
        <div className="px-6 py-5 border-b border-slate-200 space-y-4 bg-white">
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700">
              Date Range Quick Presets (by RFQ Creation Date)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {DATE_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleSelectPreset(p)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    preset === p
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="min-w-0">
              <label
                htmlFor="export-from-date"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
              >
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>From Date</span>
              </label>
              <input
                id="export-from-date"
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPreset('Custom Range');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="export-to-date"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1"
              >
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>To Date</span>
              </label>
              <input
                id="export-to-date"
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPreset('Custom Range');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="export-status-filter"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Status Filter
              </label>
              <select
                id="export-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as UnifiedStatusFilter)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {EXPORT_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Live Preview Counter */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5">
            <div className="text-xs text-slate-700">
              Ready to export{' '}
              <span className="font-bold text-blue-700 tabular-nums">
                {exportRows.length}
              </span>{' '}
              {exportRows.length === 1 ? 'RFQ' : 'RFQs'} matching selected dates
              {statusFilter !== 'All' ? ` (${statusFilter})` : ''}.
            </div>
            <div className="text-xs text-slate-600">
              Total Export Value:{' '}
              <span className="font-semibold text-slate-900 tabular-nums">
                {formatIdr(totalPreviewValue)}
              </span>
            </div>
          </div>
        </div>

        {/* Summary Preview Table */}
        <div className="flex-1 overflow-auto">
          {exportRows.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">
                No RFQs match the selected date range and status.
              </p>
              <p className="text-xs text-slate-500">
                Adjust From Date / To Date or pick another preset above to preview rows for export.
              </p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 z-10 border-b border-slate-200">
                <tr className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-3 whitespace-nowrap">RFQ Number</th>
                  <th className="py-2.5 px-3">Judul RFQ</th>
                  <th className="py-2.5 px-3">Nama Customer</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Nama Sales</th>
                  <th className="py-2.5 px-3">PIC Product</th>
                  <th className="py-2.5 px-3">Kategori</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Tanggal Creation</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Status RFQ</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Nilai RFQ (IDR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
                {exportRows.map((row) => (
                  <tr key={row.rfq.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono text-xs font-medium text-blue-700 whitespace-nowrap tabular-nums">
                      {row.rfqNumber}
                    </td>
                    <td className="py-2.5 px-3 text-slate-900 font-medium max-w-[200px] truncate">
                      {row.judulRfq}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      {row.namaCustomer}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      {row.namaSales}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-[160px] truncate">
                      {row.picProduct}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-[160px] truncate">
                      {row.kategori}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap tabular-nums">
                      {row.tanggalCreation}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <StatusBadge status={row.statusRfq} />
                    </td>
                    <td className="py-2.5 px-3 text-right font-medium text-slate-900 whitespace-nowrap tabular-nums">
                      {formatIdr(row.nilaiRfqIdr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            Summary-level CSV export (UTF-8 with BOM for Excel · 1 row per RFQ · 9 standard columns).
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={exportRows.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download CSV ({exportRows.length})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
