import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  Calculator,
  CheckCircle2,
  FileText,
  Printer,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AppUser } from '../types/rfq';

interface SystemFlowGuideProps {
  currentUser?: AppUser;
  onBackToWorkspace?: () => void;
}

const ROLE_CARDS = [
  {
    role: 'Sales',
    code: 'SALES',
    accent: 'text-blue-700 bg-blue-50 border-blue-200',
    summary:
      'Initiates customer RFQs with active categories and multi-location delivery splits, tracks pricing readiness, and closes negotiations.',
    menus: ['Create RFQ', 'On-Going RFQs', 'Win/Loss & Reports'],
    capabilities: [
      'Selects active product categories (is_active = true) and multi-location destination quantities.',
      'Reviews Sales Quotation Preview with unpriced Rp 0 items hidden when Partially Priced.',
      'Downloads official PDF quotations or clicks Send Re-Negotiation to Product PIC (Rev 1, Rev 2...).',
    ],
  },
  {
    role: 'Product',
    code: 'PRODUCT_PIC',
    accent: 'text-amber-700 bg-amber-50 border-amber-200',
    summary:
      'Owns category-routed COGS accuracy, fulfillment method, and logistics dimensions within a 24-hour acceptance SLA.',
    menus: ['Incoming & Active Queue', 'Multi-Location SKUs', 'Win/Loss & Reports'],
    capabilities: [
      'Receives HICE or General Industrial RFQs via Teams deep-links and accepts to freeze the 24h SLA timer.',
      'Inputs mandatory Unit COGS > Rp 0 (submission is blocked if empty or 0), fulfillment method, and stock notes.',
      'Re-prices items when Sales submits a Revision / Re-Negotiation loop.',
    ],
  },
  {
    role: 'Sales Admin',
    code: 'SALES_ADMIN',
    accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    summary:
      'Claims unassigned warehouse RFQs, calculates multi-location courier freight, applies CoF & margins, and publishes final quotes.',
    menus: [
      '1. Shared-Pool Multi-Loc (Default)',
      '2. Incoming Requests',
      '3. Quotation Builder',
      '4. Logistics Calculator',
    ],
    capabilities: [
      'Claims UNASSIGNED RFQs manually via Claim RFQ or routes via Smart Auto-Assign (least load).',
      'Runs 15-courier multi-location shipping calculations (1.1% Freight VAT) and 11% Product PPN.',
      'Uses standalone Logistics Calculator aligned 1:1 with Quotation Builder tax and margin math.',
    ],
  },
  {
    role: 'Super Admin',
    code: 'SUPER_ADMIN',
    accent: 'text-slate-700 bg-slate-100 border-slate-300',
    summary:
      'Governs platform users, category routing matrices, Microsoft Teams webhook endpoints, PDF branding, and global oversight.',
    menus: [
      'Global RFQ Dashboard',
      'Manage Users',
      'Manage Categories',
      'Teams Integration',
      'Quotation Branding',
      'System Flow & Guide',
    ],
    capabilities: [
      'Deactivates or reactivates user accounts directly in public.profiles without reverting on reload.',
      'Toggles product categories Active/Inactive in public.product_categories while preserving historical quotes.',
      'Configures and tests persistent Teams Webhook URLs stored in public.system_settings.',
    ],
  },
];

const TAX_AND_FORMULA_ROWS = [
  {
    component: 'Product Selling Price (Excl. PPN)',
    formula: 'Unit COGS / (1 − Margin % − CoF % − Other Cost %) × Qty',
    taxRule: 'Base amount before B2B VAT. Unpriced Rp 0 items are excluded when Partially Priced.',
  },
  {
    component: 'B2B Product PPN (11%)',
    formula: 'Include PPN ? 0.11 × Product Subtotal (Excl. PPN) : Rp 0',
    taxRule: 'Applied strictly to Product Selling Price only. Ongkos Kirim is never included in this 11% base.',
  },
  {
    component: 'Ongkos Kirim (Shipping Cost)',
    formula: 'Σ Location Courier Cost (300g Volumetric) × 1.011',
    taxRule: 'Already includes 1.1% Freight VAT (PPN Jasa Angkut). Added after Product PPN to prevent double tax.',
  },
  {
    component: 'Final Selling Price / Grand Total',
    formula: 'Product Subtotal (Excl. PPN) + B2B PPN (11%) + Ongkos Kirim (Incl. 1.1% Freight VAT)',
    taxRule: 'Identical across Quotation Builder, Sales Quotation Preview, Official PDF, and Logistics Calculator.',
  },
];

const WEBHOOK_ROUTING_ROWS = [
  {
    settingKey: 'webhook_hice',
    channel: 'Product HICE Channel',
    triggers: 'RFQ_CREATED, RFQ_EDITED, RE_NEGOTIATION',
    routingRule:
      'Fired whenever an RFQ contains HICE categories (Server Storage, Laptop, PC & Accessories, Cloud).',
    deepLink: 'Adaptive Card v1.4 Open RFQ button (?rfq=<rfq_id>)',
  },
  {
    settingKey: 'webhook_genind',
    channel: 'Product General Industrial Channel',
    triggers: 'RFQ_CREATED, RFQ_EDITED, RE_NEGOTIATION',
    routingRule:
      'Fired whenever an RFQ contains GI categories (Electrical, Voucher & LM, Otomotif, Pupuk).',
    deepLink: 'Adaptive Card v1.4 Open RFQ button (?rfq=<rfq_id>)',
  },
  {
    settingKey: 'webhook_sales_admin',
    channel: 'Sales Admin Channel',
    triggers: 'SALES_ADMIN_HANDOFF / QUOTATION_REQUESTED',
    routingRule:
      'Fired when a warehouse/multi-location RFQ enters Shared-Pool Multi-Loc or direct Sales Admin assignment.',
    deepLink: 'Adaptive Card v1.4 Open RFQ button (?rfq=<rfq_id>)',
  },
  {
    settingKey: 'webhook_sales',
    channel: 'Sales Team Channel',
    triggers: 'RFQ_ACCEPTED, PRODUCT_PRICED, QUOTATION_PUBLISHED, OUTCOME_CLOSED',
    routingRule:
      'Notifies Sales on 24h SLA acceptance, Product COGS completion, Quotation PDF publish, and Win/Loss closure.',
    deepLink: 'Adaptive Card v1.4 Open RFQ button (?rfq=<rfq_id>)',
  },
  {
    settingKey: 'webhook_global',
    channel: 'Executive / Global Win-Loss Channel',
    triggers: 'OUTCOME_CLOSED (Win / Loss)',
    routingRule: 'Broadcasts deal outcomes with final quoted IDR value and reason to executive leadership.',
    deepLink: 'Adaptive Card v1.4 Open RFQ button (?rfq=<rfq_id>)',
  },
];

export function SystemFlowGuide({ currentUser, onBackToWorkspace }: SystemFlowGuideProps) {
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6 pb-10 guide-print-root">
      {/* Page Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 guide-avoid-break">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <BookOpen className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>BFBPerjuangan Operational Reference</span>
              <span aria-hidden="true">·</span>
              <span>End-to-End B2B Procurement Lifecycle</span>
              {currentUser && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Signed in as {currentUser.name}</span>
                </>
              )}
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1.5">
              System Flow &amp; User Guide
            </h1>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              Visual workflow map, portal responsibilities, tax &amp; freight calculation rules, and
              Microsoft Teams Adaptive Card routing for internal Sales, Product, Sales Admin, and
              Super Admin teams.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 no-print">
            {onBackToWorkspace && (
              <button
                type="button"
                onClick={onBackToWorkspace}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Workspace</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save as PDF</span>
            </button>
          </div>
        </div>
      </section>

      {/* Section 1: Visual End-to-End Workflow Flowchart (Self-Contained Vector SVG) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 guide-avoid-break">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              01. End-to-End Procurement Workflow
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Color-coded stage progression from RFQ creation to official quotation PDF and
              revision re-negotiation loops
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-600 inline-block" />
              Sales
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-indigo-600 inline-block" />
              Teams Routing
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-600 inline-block" />
              Product PIC
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 inline-block" />
              Sales Admin
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-600 inline-block" />
              Re-Negotiation Loop
            </span>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <svg
            viewBox="0 0 1160 560"
            className="w-full min-w-[820px] h-auto select-none"
            role="img"
            aria-label="End-to-end BFBPerjuangan procurement workflow flowchart"
          >
            <defs>
              <marker
                id="arrow-slate"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
              </marker>
              <marker
                id="arrow-rose"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#e11d48" />
              </marker>
            </defs>

            {/* Subtle Swimlane Track Guide */}
            <rect
              x="12"
              y="12"
              width="1136"
              height="536"
              rx="14"
              fill="#f8fafc"
              stroke="#e2e8f0"
              strokeWidth="1.2"
            />

            {/* ================= ROW 1: STAGES 1 -> 2 -> 3 ================= */}

            {/* STAGE 1: Sales (Create RFQ) */}
            <g transform="translate(36, 40)">
              <rect
                width="320"
                height="168"
                rx="10"
                fill="#ffffff"
                stroke="#2563eb"
                strokeWidth="1.6"
              />
              <path
                d="M 0 10 Q 0 0 10 0 L 310 0 Q 320 0 320 10 L 320 38 L 0 38 Z"
                fill="#2563eb"
              />
              <text x="14" y="24" fill="#ffffff" fontSize="13" fontWeight="700">
                1. Sales · Create RFQ
              </text>
              <text x="306" y="24" textAnchor="end" fill="#dbeafe" fontSize="11" fontWeight="600">
                INTAKE
              </text>

              <text x="14" y="60" fill="#0f172a" fontSize="12" fontWeight="600">
                Select Customer, TOP Days &amp; Active SKUs
              </text>
              <text x="14" y="80" fill="#475569" fontSize="11.5">
                • Only active categories (is_active = true)
              </text>
              <text x="14" y="98" fill="#475569" fontSize="11.5">
                • Multi-location destination delivery splits
              </text>
              <text x="14" y="116" fill="#475569" fontSize="11.5">
                • Syncs to rfq_sku_items &amp; rfq_shipment_splits
              </text>

              <rect
                x="14"
                y="130"
                width="292"
                height="26"
                rx="6"
                fill="#eff6ff"
                stroke="#bfdbfe"
                strokeWidth="1"
              />
              <text x="160" y="147" textAnchor="middle" fill="#1d4ed8" fontSize="11" fontWeight="600">
                Output: RFQ Submitted · 24h Product SLA Starts
              </text>
            </g>

            {/* Arrow 1 -> 2 */}
            <line
              x1="356"
              y1="124"
              x2="412"
              y2="124"
              stroke="#475569"
              strokeWidth="2"
              markerEnd="url(#arrow-slate)"
            />

            {/* STAGE 2: Automatic Category Routing */}
            <g transform="translate(420, 40)">
              <rect
                width="320"
                height="168"
                rx="10"
                fill="#ffffff"
                stroke="#4f46e5"
                strokeWidth="1.6"
              />
              <path
                d="M 0 10 Q 0 0 10 0 L 310 0 Q 320 0 320 10 L 320 38 L 0 38 Z"
                fill="#4f46e5"
              />
              <text x="14" y="24" fill="#ffffff" fontSize="13" fontWeight="700">
                2. Automatic Category Routing
              </text>
              <text x="306" y="24" textAnchor="end" fill="#e0e7ff" fontSize="11" fontWeight="600">
                TEAMS
              </text>

              <text x="14" y="58" fill="#0f172a" fontSize="12" fontWeight="600">
                Adaptive Card v1.4 (?rfq= deep-link)
              </text>

              {/* Split boxes: HICE and GI */}
              <rect
                x="14"
                y="68"
                width="140"
                height="56"
                rx="7"
                fill="#eef2ff"
                stroke="#c7d2fe"
                strokeWidth="1"
              />
              <text x="24" y="86" fill="#3730a3" fontSize="11.5" fontWeight="700">
                HICE Group
              </text>
              <text x="24" y="102" fill="#4338ca" fontSize="10.5">
                webhook_hice
              </text>
              <text x="24" y="116" fill="#475569" fontSize="10">
                Server, Laptop, PC, Cloud
              </text>

              <rect
                x="166"
                y="68"
                width="140"
                height="56"
                rx="7"
                fill="#f5f3ff"
                stroke="#ddd6fe"
                strokeWidth="1"
              />
              <text x="176" y="86" fill="#5b21b6" fontSize="11.5" fontWeight="700">
                General Industrial
              </text>
              <text x="176" y="102" fill="#6d28d9" fontSize="10.5">
                webhook_genind
              </text>
              <text x="176" y="116" fill="#475569" fontSize="10">
                Electrical, Voucher, Auto*
              </text>

              <rect
                x="14"
                y="132"
                width="292"
                height="24"
                rx="6"
                fill="#eef2ff"
                stroke="#c7d2fe"
                strokeWidth="1"
              />
              <text x="160" y="148" textAnchor="middle" fill="#3730a3" fontSize="11" fontWeight="600">
                Action.OpenUrl → Opens Target RFQ on Load
              </text>
            </g>

            {/* Arrow 2 -> 3 */}
            <line
              x1="740"
              y1="124"
              x2="796"
              y2="124"
              stroke="#475569"
              strokeWidth="2"
              markerEnd="url(#arrow-slate)"
            />

            {/* STAGE 3: Product Team (Pricing) */}
            <g transform="translate(804, 40)">
              <rect
                width="320"
                height="168"
                rx="10"
                fill="#ffffff"
                stroke="#d97706"
                strokeWidth="1.6"
              />
              <path
                d="M 0 10 Q 0 0 10 0 L 310 0 Q 320 0 320 10 L 320 38 L 0 38 Z"
                fill="#d97706"
              />
              <text x="14" y="24" fill="#ffffff" fontSize="13" fontWeight="700">
                3. Product Team · Pricing
              </text>
              <text x="306" y="24" textAnchor="end" fill="#fef3c7" fontSize="11" fontWeight="600">
                COGS
              </text>

              <text x="14" y="60" fill="#0f172a" fontSize="12" fontWeight="600">
                Mandatory Unit COGS &amp; Logistics Specs
              </text>
              <text x="14" y="80" fill="#475569" fontSize="11.5">
                • Accept RFQ freezes 24h acceptance SLA clock
              </text>
              <text x="14" y="98" fill="#b45309" fontSize="11.5" fontWeight="600">
                • Mandatory Unit COGS &gt; Rp 0 (blocks if 0/empty)
              </text>
              <text x="14" y="116" fill="#475569" fontSize="11.5">
                • Marks stock notes, L×W×H, DG level &amp; validity
              </text>

              <rect
                x="14"
                y="130"
                width="292"
                height="26"
                rx="6"
                fill="#fffbeb"
                stroke="#fde68a"
                strokeWidth="1"
              />
              <text x="160" y="147" textAnchor="middle" fill="#92400e" fontSize="11" fontWeight="600">
                Submits to Pool · Status: Priced / Partially Priced
              </text>
            </g>

            {/* Connector Row 1 (Stage 3) -> Row 2 (Stage 4) */}
            <path
              d="M 964 208 L 964 242 L 196 242 L 196 276"
              fill="none"
              stroke="#475569"
              strokeWidth="2"
              strokeLinejoin="round"
              markerEnd="url(#arrow-slate)"
            />
            <rect
              x="440"
              y="228"
              width="280"
              height="26"
              rx="13"
              fill="#f1f5f9"
              stroke="#cbd5e1"
              strokeWidth="1"
            />
            <text x="580" y="245" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="600">
              Warehouse Pool Broadcast (webhook_sales_admin)
            </text>

            {/* ================= ROW 2: STAGES 4 -> 5 -> 6 ================= */}

            {/* STAGE 4: Sales Admin (Shared-Pool Multi-Loc) */}
            <g transform="translate(36, 284)">
              <rect
                width="320"
                height="168"
                rx="10"
                fill="#ffffff"
                stroke="#059669"
                strokeWidth="1.6"
              />
              <path
                d="M 0 10 Q 0 0 10 0 L 310 0 Q 320 0 320 10 L 320 38 L 0 38 Z"
                fill="#059669"
              />
              <text x="14" y="24" fill="#ffffff" fontSize="13" fontWeight="700">
                4. Sales Admin · Shared-Pool
              </text>
              <text x="306" y="24" textAnchor="end" fill="#d1fae5" fontSize="11" fontWeight="600">
                POOL
              </text>

              <text x="14" y="60" fill="#0f172a" fontSize="12" fontWeight="600">
                Shared-Pool Multi-Loc Queue
              </text>
              <text x="14" y="80" fill="#475569" fontSize="11.5">
                • Displays UNASSIGNED multi-location RFQs
              </text>
              <text x="14" y="98" fill="#475569" fontSize="11.5">
                • Claim RFQ (self-assign) OR Smart Auto-Assign
              </text>
              <text x="14" y="116" fill="#475569" fontSize="11.5">
                • Moves record into Incoming Requests queue
              </text>

              <rect
                x="14"
                y="130"
                width="292"
                height="26"
                rx="6"
                fill="#ecfdf5"
                stroke="#a7f3d0"
                strokeWidth="1"
              />
              <text x="160" y="147" textAnchor="middle" fill="#065f46" fontSize="11" fontWeight="600">
                cost_calc_status: UNASSIGNED → IN_PROGRESS
              </text>
            </g>

            {/* Arrow 4 -> 5 */}
            <line
              x1="356"
              y1="368"
              x2="412"
              y2="368"
              stroke="#475569"
              strokeWidth="2"
              markerEnd="url(#arrow-slate)"
            />

            {/* STAGE 5: Sales Admin (Incoming -> Quotation Builder) */}
            <g transform="translate(420, 284)">
              <rect
                width="320"
                height="168"
                rx="10"
                fill="#ffffff"
                stroke="#0d9488"
                strokeWidth="1.6"
              />
              <path
                d="M 0 10 Q 0 0 10 0 L 310 0 Q 320 0 320 10 L 320 38 L 0 38 Z"
                fill="#0d9488"
              />
              <text x="14" y="24" fill="#ffffff" fontSize="13" fontWeight="700">
                5. Incoming → Quotation Builder
              </text>
              <text x="306" y="24" textAnchor="end" fill="#ccfbf1" fontSize="11" fontWeight="600">
                BUILDER
              </text>

              <text x="14" y="60" fill="#0f172a" fontSize="12" fontWeight="600">
                Multi-Loc Freight &amp; Tax Summary
              </text>
              <text x="14" y="80" fill="#475569" fontSize="11.5">
                • Open Quotation Builder from Incoming Requests
              </text>
              <text x="14" y="98" fill="#475569" fontSize="11.5">
                • 1.1% Freight VAT + 11% Product PPN (no double tax)
              </text>
              <text x="14" y="116" fill="#475569" fontSize="11.5">
                • Hides Rp 0 unpriced SKUs when Partially Priced
              </text>

              <rect
                x="14"
                y="130"
                width="292"
                height="26"
                rx="6"
                fill="#f0fdfa"
                stroke="#99f6e4"
                strokeWidth="1"
              />
              <text x="160" y="147" textAnchor="middle" fill="#115e59" fontSize="11" fontWeight="600">
                Publishes Quote Batch · Notifies webhook_sales
              </text>
            </g>

            {/* Arrow 5 -> 6 */}
            <line
              x1="740"
              y1="368"
              x2="796"
              y2="368"
              stroke="#475569"
              strokeWidth="2"
              markerEnd="url(#arrow-slate)"
            />

            {/* STAGE 6: Sales (Quotation Preview & Negotiation) */}
            <g transform="translate(804, 284)">
              <rect
                width="320"
                height="168"
                rx="10"
                fill="#ffffff"
                stroke="#1d4ed8"
                strokeWidth="1.6"
              />
              <path
                d="M 0 10 Q 0 0 10 0 L 310 0 Q 320 0 320 10 L 320 38 L 0 38 Z"
                fill="#1d4ed8"
              />
              <text x="14" y="24" fill="#ffffff" fontSize="13" fontWeight="700">
                6. Sales · Preview &amp; Negotiation
              </text>
              <text x="306" y="24" textAnchor="end" fill="#dbeafe" fontSize="11" fontWeight="600">
                CLOSE
              </text>

              <text x="14" y="60" fill="#0f172a" fontSize="12" fontWeight="600">
                Customer PDF Export or Revision Loop
              </text>
              <text x="14" y="80" fill="#475569" fontSize="11.5">
                • Synced Include PPN 11% &amp; Edit Margin live total
              </text>
              <text x="14" y="98" fill="#475569" fontSize="11.5">
                • Download Official PDF (Rp 0 items excluded)
              </text>
              <text x="14" y="116" fill="#be123c" fontSize="11.5" fontWeight="600">
                • Send Re-Negotiation to Product PIC (Rev 1, Rev 2...)
              </text>

              <rect
                x="14"
                y="130"
                width="292"
                height="26"
                rx="6"
                fill="#eff6ff"
                stroke="#bfdbfe"
                strokeWidth="1"
              />
              <text x="160" y="147" textAnchor="middle" fill="#1e40af" fontSize="11" fontWeight="600">
                Close Deal: Win / Loss (webhook_global)
              </text>
            </g>

            {/* ================= RE-NEGOTIATION LOOP BACK (STAGE 6 -> STAGE 3) ================= */}
            <path
              d="M 1030 452 L 1030 512 L 1138 512 L 1138 124 L 1126 124"
              fill="none"
              stroke="#e11d48"
              strokeWidth="2"
              strokeDasharray="6 4"
              strokeLinejoin="round"
              markerEnd="url(#arrow-rose)"
            />
            <rect
              x="670"
              y="497"
              width="400"
              height="28"
              rx="14"
              fill="#fff1f2"
              stroke="#fecdd3"
              strokeWidth="1.2"
            />
            <text x="870" y="515" textAnchor="middle" fill="#be123c" fontSize="11.5" fontWeight="700">
              Re-Negotiation Loop: Increments Rev 1, Rev 2... → Loops Back to Product COGS
            </text>
          </svg>
        </div>

        <p className="text-xs text-slate-500 mt-3">
          Note: Categories flagged with restricted sector access (such as <span className="font-medium text-slate-700">Pupuk</span>) are visible only to matching sector Sales Reps. Dropship and Non-Physical items bypass Sales Admin warehouse freight and remain available for direct quotation after Product COGS entry.
        </p>
      </section>

      {/* Section 2: Role & Portal Guide */}
      <section className="space-y-3 guide-avoid-break">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-slate-700 shrink-0" />
          <h2 className="text-lg font-semibold text-slate-900">
            02. Role &amp; Portal Guide
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {ROLE_CARDS.map((card) => (
            <article
              key={card.code}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 guide-avoid-break"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-slate-900">{card.role} Portal</h3>
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${card.accent}`}
                  >
                    {card.code}
                  </span>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">{card.summary}</p>

                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs font-semibold text-slate-800 mb-1.5">
                    Sidebar Navigation Order
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
                    {card.menus.map((menuItem, idx) => (
                      <span key={menuItem} className="inline-flex items-center gap-1.5">
                        <span className="font-medium text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                          {menuItem}
                        </span>
                        {idx < card.menus.length - 1 && (
                          <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <ul className="space-y-1.5 pt-2 border-t border-slate-100 text-xs text-slate-600">
                {card.capabilities.map((cap) => (
                  <li key={cap} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{cap}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>

        <div className="bg-slate-100 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-700 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-slate-900">Executive Monitoring Roles (Read-Only): </span>
            <span>
              B2B Head, Sales Managers, VP Sales, Product Managers, and VP Product have read-only
              visibility into <span className="font-medium">Executive Dashboard</span> and{' '}
              <span className="font-medium">Win/Loss &amp; History</span> scoped to their sector or
              product group. Logistics Calculator remains strictly restricted to{' '}
              <span className="font-mono font-semibold">SALES_ADMIN</span>.
            </span>
          </div>
        </div>
      </section>

      {/* Section 3: Financial & Tax Rules */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden guide-avoid-break">
        <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-emerald-600 shrink-0" />
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                03. Financial &amp; Tax Rules (Zero Double-Taxation)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Both Quotation Builder and Logistics Calculator enforce the exact same tax and
                freight waterfall
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
            Logistics Calculator = Quotation Builder Formula
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-3 px-4 font-semibold">Line Component</th>
                <th className="py-3 px-4 font-semibold">Exact Calculation Formula</th>
                <th className="py-3 px-4 font-semibold">Tax &amp; Accounting Rule</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {TAX_AND_FORMULA_ROWS.map((row) => (
                <tr key={row.component} className="hover:bg-slate-50/60">
                  <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                    {row.component}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-800 tabular-nums">
                    {row.formula}
                  </td>
                  <td className="py-3 px-4 text-slate-600 leading-relaxed">{row.taxRule}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Worked Example + CoF Summary */}
        <div className="p-5 sm:p-6 bg-slate-50 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              <span>Worked Customer Quotation Example (Include PPN 11% Checked)</span>
            </div>
            <div className="space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Product Subtotal (Excl. PPN) · 35 × Rp 10.600.000</span>
                <span className="font-mono font-medium text-slate-900">Rp 371.000.000</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>B2B PPN (11% strictly on Product Subtotal)</span>
                <span className="font-mono font-medium text-slate-900">Rp 40.810.000</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Ongkos Kirim (already incl. 1.1% Freight VAT)</span>
                <span className="font-mono font-medium text-slate-900">Rp 1.501.909</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900">
                <span>Grand Total (Zero Double Taxation)</span>
                <span className="font-mono text-blue-700">Rp 413.311.909</span>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2 text-xs text-slate-600">
            <div className="font-semibold text-slate-900">
              Additional Pricing &amp; Logistics Standards
            </div>
            <ul className="space-y-1.5 leading-relaxed">
              <li>
                <span className="font-semibold text-slate-800">Cost of Fund (CoF) by TOP Days: </span>
                <span className="font-mono tabular-nums">
                  0–7d (0.7%) · 8–14d (1.0%) · 15–30d (1.5%) · 31–45d (2.0%) · 46–60d (2.5%) · &gt;60d (3.0%)
                </span>
                ; Dropship Voucher &amp; LM applies <span className="font-mono">0%</span> CoF.
              </li>
              <li>
                <span className="font-semibold text-slate-800">Volumetric &amp; 300g Rounding: </span>
                Billable weight takes <span className="font-mono">max(actual, (L×W×H)/6000)</span>{' '}
                rounded up to the nearest <span className="font-mono tabular-nums">300g</span> tier
                (cargo couriers apply 4,000 divisor and 10kg minimum).
              </li>
              <li>
                <span className="font-semibold text-slate-800">Partially Priced Guardrail: </span>
                Items with <span className="font-mono">Rp 0</span> price are hidden from customer
                Quotation Preview &amp; PDF exports while remaining tracked internally for later
                revision.
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Section 4: Microsoft Teams Webhook Routing Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden guide-avoid-break">
        <div className="p-5 sm:p-6 border-b border-slate-100 flex items-center gap-2">
          <Bell className="w-4 h-4 text-indigo-600 shrink-0" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              04. Microsoft Teams Webhook Routing Table
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Persisted in public.system_settings and fetched live on every trigger with Adaptive
              Card v1.4 ?rfq= deep-linking
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-3 px-4 font-semibold">Setting Key</th>
                <th className="py-3 px-4 font-semibold">Target Channel</th>
                <th className="py-3 px-4 font-semibold">Event Triggers</th>
                <th className="py-3 px-4 font-semibold">Routing Condition</th>
                <th className="py-3 px-4 font-semibold">Card Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {WEBHOOK_ROUTING_ROWS.map((row) => (
                <tr key={row.settingKey} className="hover:bg-slate-50/60">
                  <td className="py-3 px-4 font-mono text-[11px] font-semibold text-indigo-700 whitespace-nowrap">
                    {row.settingKey}
                  </td>
                  <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                    {row.channel}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                    {row.triggers}
                  </td>
                  <td className="py-3 px-4 text-slate-600 leading-relaxed">{row.routingRule}</td>
                  <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{row.deepLink}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
