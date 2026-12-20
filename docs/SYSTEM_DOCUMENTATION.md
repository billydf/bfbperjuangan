# BFBPerjuangan — B2B RFQ & Quotation Management System Documentation

> **System:** BFBPerjuangan (Blibli for Business · PT Global Digital Niaga Tbk)  
> **Stack:** React 19 + TypeScript + Vite + Tailwind CSS v4 + Supabase (PostgreSQL, Auth, Realtime, Storage) + jsPDF + Microsoft Teams Adaptive Cards v1.4  

---

## 1. End-to-End Business Workflow Flowchart

The following Mermaid diagram captures the complete operational lifecycle from RFQ creation through Product COGS input, Sales Admin multi-location freight & margin calculation, Customer Quotation Preview, Re-Negotiation (`Rev 1`, `Rev 2`, …), and Official PDF Export.

```mermaid
flowchart TD
    %% Stage 1: Sales Creation & Routing
    A([Sales Rep: Create RFQ<br/>Select Customer & TOP Days, Items, Multi-Location Splits]) --> B{Category Group &<br/>Sector Routing}
    B -->|HICE Categories<br/>Server Storage, Laptop, PC, Cloud, Gadget| C1[Notify Product PICs &<br/>Teams webhook_hice]
    B -->|General Industrial Categories<br/>Electrical, Voucher & LM, Otomotif, Pupuk*| C2[Notify Product PICs &<br/>Teams webhook_genind]
    C1 --> D[Sync to Multi-Location Tables<br/>rfq_sku_items & rfq_shipment_splits]
    C2 --> D

    %% Stage 2: Product PIC SLA & COGS
    D --> E[Product PIC: Incoming & Active Queue<br/>24-Hour Acceptance SLA Clock Active]
    E --> F[Click Accept RFQ<br/>Freeze 24h SLA Clock & Notify webhook_sales]
    F --> G[Product PIC: Input Pricing & Logistics Specs<br/>Mandatory Unit COGS > Rp 0<br/>Weight, LxWxH, DG Level 0/1/2, Validity Date<br/>Fulfillment: WAREHOUSE / DROPSHIP / NON_PHYSICAL]
    G --> H{Unit COGS > 0<br/>for active items?}
    H -- No --> G1[Blocked: Toast & Field Error<br/>Unit COGS must be > Rp 0] --> G
    H -- Yes --> I{All items priced<br/>or partial?}
    I -->|Partial| J1[Status: Partially Priced<br/>Notify webhook_sales]
    I -->|All Priced| J2[Status: Priced / On Process<br/>Notify webhook_sales]

    %% Stage 3: Sales Handoff & Shared Pool
    J1 --> K[Sales: Request Quotation / Handoff<br/>Set Target Margin %, PPN Toggle, Direct or Broadcast]
    J2 --> K
    K -->|Broadcast / Warehouse Pool| L[Sales Admin: Shared-Pool Multi-Loc<br/>cost_calc_status = UNASSIGNED<br/>Notify webhook_sales_admin]
    K -->|Direct Assignment| M[Sales Admin: Incoming Requests<br/>cost_calc_status = IN_PROGRESS]
    L -->|Claim RFQ or<br/>Smart Auto-Assign via Least Load| M

    %% Stage 4: Quotation Builder & Financial Calculation
    M -->|Click Open Quotation Builder| N[Sales Admin: Active Quotation Builder<br/>Filter out unpriced Rp 0 items]
    N --> O[Step A: Margin % & CoF by TOP + Category<br/>Step B: 15-Courier Multi-Loc Freight Queue<br/>Volumetric 300g Rounding + Corp Disc + Insurance<br/>+ Wooden Packing + POD + 1.1% Freight VAT]
    O --> P[Financial Summary<br/>Product Subtotal Excl. PPN<br/>+ 11% B2B PPN on Product Only<br/>+ Ongkos Kirim Incl. 1.1% Freight VAT<br/>+ Biaya Lain-Lain]
    P --> Q[Publish Quotation Batch QUO-YYYYMMDD-XXX-B#<br/>Mark SKUs DONE & Notify webhook_sales]

    %% Stage 5: Sales Preview, Re-Negotiation & PDF
    Q --> R[Sales: Quotation Preview & Edit / Negotiate<br/>Unpriced Rp 0 items hidden from customer view]
    R --> S{Customer Action}
    S -->|Download Official PDF| T([Official PDF Export<br/>No. Penawaran: B2B/211/YYMM/RFQ/BB/1 · Rev N<br/>7-Col Table + PPN 11% Product + Ongkos Kirim])
    S -->|Margin-Only Adjustment| U[Recalculate Live Totals & Save<br/>No Product PIC Re-Approval Required] --> R
    S -->|Modify Qty, Target COGS, or Flag Item| V[Send Re-Negotiation to Product<br/>Increment revisionNumber -> Rev 1, Rev 2...<br/>Append revisionHistory & Notify Product Teams] --> E
    S -->|Deal Closed| W([Mark Win or Loss<br/>Notify webhook_sales & webhook_global])
```

> **\*Sector Restriction Note:** Categories marked `RESTRICTED_SECTOR` (specifically **Pupuk**) are exclusively visible and selectable when the Sales Rep's sector is `Pupuk`; conversely, `Pupuk` Sales Reps only see `Pupuk`-restricted active categories.

---

## 2. Role & Module Breakdown

The application enforces role-based portals and navigation via `src/App.tsx` and `src/components/Sidebar.tsx`. Authentication supports both Supabase Auth (`supabase.auth.signInWithPassword`) and local/seed fallback, checking `public.profiles.is_active` before allowing sign-in or maintaining an active session.

### 2.1 Primary Operational Roles

#### A. `super_admin` (`SUPER_ADMIN`) — Global Administration
Portal component: `src/components/SuperAdminConsole.tsx`

| Sidebar Tab | ID | Capabilities & Actions |
| :--- | :--- | :--- |
| **Global RFQ Dashboard** | `overview` | View all RFQs across all sectors and product groups, monitor 24h SLA Acceptance widget, view Sales/Product team performance metrics, filter by Sector / Product Group / Category / Status, flag RFQs needing reassignment (deactivated owner/PIC/admin), inspect any RFQ in read-only detail modal, and export Excel/CSV reports. |
| **Manage Users** | `users` | Create/edit user accounts across all roles (`SALES`, `SALES_ADMIN`, `PRODUCT_PIC`, managers, VPs, `B2B_HEAD`, `SUPER_ADMIN`), assign sectors/categories/managers, send email invites or copy `/activate-account` links, and **Deactivate / Reactivate** users directly persisted to `public.profiles` (`is_active`, `deactivated_at`). |
| **Manage Categories** | `categories` | Create/edit categories in `public.product_categories`, map each to `HICE` or `General Industrial`, configure `NON_PUPUK` vs `RESTRICTED_SECTOR` access, assign responsible Product PICs, and **Deactivate / Reactivate** categories (`is_active` boolean) with confirmation modal. Inactive categories are hidden from new RFQ creation while preserving historical RFQs. |
| **Teams Integration** | `teams` | Configure, persist (`public.system_settings`), reload, validate (HTTPS + SSRF protection), and test all 5 Microsoft Teams Incoming Webhook / Power Automate URLs (`webhook_hice`, `webhook_genind`, `webhook_sales_admin`, `webhook_sales`, `webhook_global`). |
| **Quotation Branding** | `branding` | Upload/configure left header logo (`branding_logo_left`), right header logo (`branding_logo_right`), and footer banner (`branding_footer_banner`) in `public.system_settings` for official PDF quotation exports. |

---

#### B. `sales` (`SALES`) — Sales Portal
Portal components: `src/components/SalesCreateRfq.tsx`, `src/components/SalesRfqList.tsx`, `src/components/SalesRfqModal.tsx`, `src/components/SalesEditRfqModal.tsx`, `src/components/SalesRequestQuotationModal.tsx`, `src/components/QuotationPreviewModal.tsx`, `src/components/ReportsView.tsx`

| Sidebar Tab | ID | Capabilities & Actions |
| :--- | :--- | :--- |
| **Create RFQ** | `create` | Autocomplete/select master Customer (hydrating `TOP` days from `customers`), upload reference images (`rfq-references` bucket), add line items from **active** categories permitted for the user's `sector`, enter Blibli SKU, quantity, requested margin % (with minimum margin warning), and configure single or **multi-location delivery splits** (`rfq_shipment_splits`). |
| **On-Going RFQs** | `ongoing` | View all RFQs owned by the Sales Rep, filter by status/search, track 24h Product PIC SLA & 24h post-creation edit window, edit RFQs within 24h (`SalesEditRfqModal`), request quotations from Sales Admin (`SalesRequestQuotationModal`), preview/negotiate quotes (`SalesRfqModal` & `QuotationPreviewModal`), trigger **Re-Negotiation (`Rev 1`, `Rev 2`…)**, drop unquoted items, clone **Repeat Order**, close as **Win / Loss**, and download **Official Quotation PDFs**. |
| **Win/Loss & Reports** | `reports` | Daily / Weekly / Monthly pipeline performance, Win/Loss conversion breakdown, COGS vs. Selling value summaries, SLA adherence tracking, and Excel/CSV report export. |

---

#### C. `product` (`PRODUCT_PIC`) — Product PIC Portal
Portal components: `src/components/ProductQueue.tsx`, `src/components/ProductPricingModal.tsx`, `src/components/MultiLocationRfqWorkspace.tsx`, `src/components/ReportsView.tsx`

| Sidebar Tab | ID | Capabilities & Actions |
| :--- | :--- | :--- |
| **Incoming & Active Queue** | `queue` | View RFQs containing at least one line item matching the PIC's `assignedCategories`. Monitor live **24h SLA Acceptance** countdown (`Session 1`–`Session 7` / `Overdue`), click **Accept RFQ** (freezes SLA clock & notifies Sales), open `ProductPricingModal` to enter **mandatory `Unit COGS > Rp 0`**, physical dimensions (`L×W×H`), weight (`kg`), `DG Level` (`0`, `1`, `2`), fulfillment mode per split (`WAREHOUSE` vs `DROPSHIP`) or `NON_PHYSICAL`, supplier CBD flag, price validity date, attachments, or mark item `Unable to Quote / Delayed`. |
| **Multi-Location SKUs** | `multiloc` | Consolidated SKU-level view (`MultiLocationRfqWorkspace`) to edit `unit_cogs`, actual weight, dimensions, `dg_level`, and per-location `WAREHOUSE` vs `DROPSHIP` fulfillment splits directly against `rfq_sku_items` and `rfq_shipment_splits`. |
| **Win/Loss & Reports** | `reports` | Category-scoped Win/Loss analytics, priced vs. quoted throughput, and SLA metrics. |

---

#### D. `sales_admin` (`SALES_ADMIN`) — Sales Admin Portal (Quotation Desk)
Portal components: `src/components/SalesAdminPortal.tsx`, `src/components/MultiLocationRfqWorkspace.tsx`, `src/components/ShipmentCalculatorView.tsx`, `src/components/QuotationPreviewModal.tsx`

Sidebar menu items are ordered to match the operational workflow:

| Order | Sidebar Tab | ID | Capabilities & Actions |
| :--- | :--- | :--- | :--- |
| **1st (Default)** | **Shared-Pool Multi-Loc** | `multiloc` | Default landing page for `sales_admin`. Displays Sales Admin workload cards (`vw_sales_admin_workload`) and the **Unassigned Warehouse Freight Queue** (`cost_calc_status = 'UNASSIGNED'`). Supports **Claim RFQ** (self-assign + open builder) and **Smart Auto-Assign** (`pickLeastLoadedSalesAdmin` based on active Warehouse SKU count, shipment points, and active RFQs). |
| **2nd** | **Incoming Requests** | `incoming` | Displays `IN_PROGRESS` / assigned RFQs and quotation requests (filterable by `All In-Progress / Assigned`, `Assigned to Me`, `Team Assigned`). Each row provides an **Open Quotation Builder** button and completed quote history with PDF download. |
| **3rd** | **Quotation Builder** | `builder` | Active multi-location pricing workspace (`BuilderErrorBoundary` protected). Renders only Product-priced items (hiding `Rp 0` unpriced items with an informational banner). Supports **Step A** (Margin % / Unit Margin IDR + CoF calculation) and **Step B** (per-location Warehouse Freight Queue with live Supabase rate lookup across 15 couriers, `Auto-Pick Cheapest`, insurance/wooden packing/POD toggles, or manual override), global **Include PPN 11%** toggle, **Biaya Lain-Lain**, **Preview & Edit**, and **Publish & Download Official PDF**. |
| **4th** | **Logistics Calculator** | `calculator` | Standalone B2B RFQ Pricing & Logistics Calculator (`ShipmentCalculatorView`), strictly guarded so only `SALES_ADMIN` can access it. Allows loading any existing RFQ & SKU (hydrating `unit_cogs`, dimensions, weight, DG level, margin, and PPN directly from `rfq_sku_items`), testing courier eligibility across 15 presets/DB rates, and inspecting the non-double-taxed **B2B Pricing & Margin Waterfall**. |

---

### 2.2 Executive & Read-Only Monitoring Roles
Portal components: `src/components/ExecutiveDashboard.tsx`, `src/components/ExecutiveRfqDetailModal.tsx`, `src/components/SuperAdminConsole.tsx` (`readOnly`), `src/components/ReportsView.tsx`

| Role | Portal Scope & Tabs |
| :--- | :--- |
| `SALES_MANAGER` / `VP_SALES` | **Executive Dashboard** (`overview`) & **Win/Loss & History** (`reports`), scoped to assigned `sectors`. Strict read-only access. |
| `PRODUCT_MANAGER` / `VP_PRODUCT` | **Executive Dashboard** (`overview`) & **Win/Loss & History** (`reports`), scoped to managed `productGroup` / all product categories. Strict read-only access. |
| `B2B_HEAD` | **Global Dashboard** (`overview`) & **Win/Loss & History** (`reports`) with full cross-company read-only visibility across all sectors and product groups. |

### 2.3 Authentication & Onboarding Pages
* **`LoginPage` (`src/components/LoginPage.tsx`):** Email/password login via Supabase Auth (`signInWithPassword`) with fallback to `public.app_users`; enforces `public.profiles.is_active` check and blocks deactivated users with `DEACTIVATED_ACCOUNT_ERROR`.
* **`ActivateAccountPage` (`src/components/ActivateAccountPage.tsx`):** Accessed via `/activate-account` or `PASSWORD_RECOVERY` auth event to let newly invited users set their password and activate their account.

---

## 3. Database Schema & Data Flow

Database schema is defined in `supabase/schema.sql` and accessed through `src/lib/supabaseData.ts` and `src/lib/multiLocationRfq.ts` (with `localStorage` fallback cache when offline or unconfigured, and live updates via `subscribeToDatabaseChanges`).

### 3.1 Entity Relationship & Data Flow Diagram

```mermaid
erDiagram
    PROFILES ||--o| APP_USERS : "id / email (is_active enforcement)"
    PRODUCT_CATEGORIES }o--o{ APP_USERS : "assignedCategories"
    CUSTOMERS ||--o{ RFQS : "customer_id / top_days"
    RFQS ||--|{ RFQ_ITEMS : "rfq_id (ON DELETE CASCADE)"
    RFQS ||--|{ RFQ_SKU_ITEMS : "rfq_id (ON DELETE CASCADE)"
    RFQ_SKU_ITEMS ||--|{ RFQ_SHIPMENT_SPLITS : "rfq_sku_item_id (ON DELETE CASCADE)"
    SHIPPING_RATES_CITY ||--o{ RFQ_SHIPMENT_SPLITS : "rate lookup by city"
    SHIPPING_RATES_POSTALCODE ||--o{ RFQ_SHIPMENT_SPLITS : "rate lookup by postal_code"
```

### 3.2 Core Supabase Tables & Views

| Table / View | Primary Key & Foreign Keys | Key Columns & Purpose |
| :--- | :--- | :--- |
| **`public.rfqs`** | `id` (TEXT PK), `rfq_number` (UNIQUE) | Master RFQ header. Stores customer details, `top_days`, `sales_id`/`sales_sector`, workflow `status`, `include_tax_ppn`, `ppn_rate`, `ppn_amount`, `grand_total_incl_ppn`, `other_cost_idr`, `other_cost_description`, 24h SLA (`accepted_at`, `accepted_by`, `accepted_by_pic_ids`), Shared-Pool tracking (`assigned_sales_admin_id`, `cost_calc_status` `UNASSIGNED`/`IN_PROGRESS`/`COMPLETED`, `assigned_at`, `cost_completed_at`), revision tracking (`parent_rfq_id`, `negotiation_round`, `revision_number`, `revision_history`, `has_revision_request`), and JSONB arrays (`quotation_requests`, `quotations`). |
| **`public.rfq_items`** | `id` (TEXT PK), `rfq_id` (FK -> `rfqs.id` CASCADE) | Line-item workflow state synced with UI modals and PDF generation. Stores `category`, `item_title`, `blibli_sku`, `quantity`, `previous_quantity`, `cogs`, `previous_cogs_idr`, dimensions (`length_cm`, `width_cm`, `height_cm`, `weight_kg`), `shipping_type` (`DIRECT_DROPSHIP`, `VIA_WAREHOUSE`, `NON_PHYSICAL`), `is_software`, `is_dropship`, `supplier_cbd`, `requested_margin`, `final_margin`, `cof_percent`, `cof_amount_idr`, `margin_amount_idr`, `shipping_cost`, `selling_price`, `final_line_total_idr`, `item_status`, `quotation_batch`, and assigned Product PIC IDs/names. |
| **`public.rfq_sku_items`** | `id` (UUID PK), `rfq_id` (FK -> `rfqs.id` CASCADE), `UNIQUE(rfq_id, sku_code)` | Consolidated multi-location SKU master row. Stores `sku_code`, `item_name`, `total_qty`, `actual_weight_kg`, `length_cm`, `width_cm`, `height_cm`, `dg_level` (`0`/`1`/`2`), `unit_cogs`, `target_margin_pct`, `include_ppn`, `pricing_mode` (`BLENDED`/`ITEMIZED`), `assigned_sales_admin_id`, and `calc_status` (`PENDING`/`IN_PROGRESS`/`DONE`). |
| **`public.rfq_shipment_splits`** | `id` (UUID PK), `rfq_sku_item_id` (FK -> `rfq_sku_items.id` CASCADE), `rfq_id` (FK -> `rfqs.id` CASCADE) | Per-destination delivery split for each SKU. Stores `destination_province`, `destination_city`, `postal_code`, `delivery_address`, `split_qty`, `fulfillment_method` (`WAREHOUSE` or `DROPSHIP`), `courier_service`, `base_rate_per_kg`, `corporate_discount_pct`, `use_insurance`, `wooden_packing`, `require_physical_pod`, `net_logistics_cost`, `final_selling_price_unit`, and `final_selling_price_total`. |
| **`public.product_categories`** | `id` (TEXT PK), `name` (UNIQUE) | Product routing matrix. Maps category `name` to `product_group` (`HICE` or `General Industrial`), `sector_access` (`NON_PUPUK` or `RESTRICTED_SECTOR`), `restricted_sector`, and `is_active` (boolean soft-deactivation flag). |
| **`public.profiles`** | `id` (TEXT/UUID PK), `email` (UNIQUE) | Authoritative activation & soft-delete status table (`is_active`, `deactivated_at`). Queried on login, session checks, sidebar quick-switcher refresh, and User Management. Never overwritten by seed/reset logic. |
| **`public.app_users`** | `id` (TEXT PK), `email` (UNIQUE) | Directory of portal users, roles, `sector`, `product_group`, `assigned_categories`, `managed_sectors`, `managed_groups`, `department`, `manager_id`, and `status` (`Active` / `Pending Activation`). |
| **`public.system_settings`** | `key` (TEXT PK) | Key-value configuration store for Microsoft Teams webhooks (`webhook_hice`, `webhook_genind`, `webhook_sales_admin`, `webhook_sales`, `webhook_global`) and PDF branding data URLs (`branding_logo_left`, `branding_logo_right`, `branding_footer_banner`). |
| **`public.customers`** | `id` (TEXT PK) | Master B2B customer directory (`company_code`, `company_name`, `address`, `pic_email`, `top_days`). |
| **`public.shipping_rates_city` & `public.shipping_rates_postalcode`** | `id` (UUID PK) | Courier tariff tables from `origin_city` (`JAKARTA`) by destination city or postal code (`rate_per_kg`, `min_weight_kg`, `min_charge`), augmented with `COURIER_RATE_PRESETS` / `courier_rates` catalog. |
| **Views & Storage** | `vw_sales_admin_workload`, `vw_rfq_customer_quote`, `rfq-references` | `vw_sales_admin_workload` aggregates active `WAREHOUSE` RFQs/SKUs/splits per active Sales Admin for Smart Auto-Assign. `vw_rfq_customer_quote` provides a sanitized customer-facing projection omitting `unit_cogs`, margins, and discounts. Storage bucket `rfq-references` holds uploaded RFQ/item reference images. |

### 3.3 Realtime & Hydration Flow
1. On startup (`App.tsx`), `fetchLiveUsersWithProfilesFromDb()` and `fetchAllAppData()` hydrate users (merged with `public.profiles`), active/inactive categories, customers, RFQs (plus `attachShipmentSplitsToRfqs`), `system_settings` webhooks, and branding assets.
2. `subscribeToDatabaseChanges()` listens to PostgreSQL Realtime events (`rfqs`, `rfq_items`, `app_users`, `profiles`, `product_categories`, `customers`, `system_settings`) and re-hydrates state cleanly without overwriting `userStatusEpochRef` in-flight deactivation mutations.
3. On RFQ creation (`handleCreateRfq`), `upsertRfqAndItemsInDb` saves `rfqs` and `rfq_items`, and `syncCreatedRfqToMultiLoc` generates matching `rfq_sku_items` and `rfq_shipment_splits` rows.

---

## 4. Financial Formula Reference

All financial calculations strictly enforce **single taxation**: **11% B2B PPN applies exclusively to the Product Selling Price**, while **Total Logistics Cost / Ongkos Kirim already includes 1.1% Freight VAT** and is added *after* the 11% PPN calculation.

### 4.1 Cost of Fund (`CoF %`) Matrix (`src/utils/formatters.ts` — `calculateCofPercent`)

`CoF %` is determined by the customer's **Terms of Payment (`TOP Days`)** and the item's category group:

| TOP Days Range | Group A: All Other Categories<br/>*(Server, Laptop, PC, Cloud, Electrical, Pupuk, etc.)* | Group B: Gadget | Group C: Otomotif, Voucher & LM |
| :--- | :---: | :---: | :---: |
| `0` days (Cash / CBD) | `0.00%` | `0.00%` | `0.00%` |
| `1 – 14` days | `0.00%` | `0.00%` | `0.50%` |
| `15 – 30` days | `0.00%` | `0.50%` | `1.00%` |
| `31 – 45` days | `0.50%` | `1.00%` | `1.50%` |
| `46 – 60` days | `1.00%` | `1.50%` | `2.00%` |
| `61 – 75` days | `1.50%` | `2.00%` | `2.50%` |
| `76 – 90` days | `2.00%` | `2.50%` | `3.00%` |
| `> 90` days (e.g. `120`) | `3.65%` | `4.15%` | `4.65%` |

**Minimum Margin Thresholds (`getMinMarginPercent`):**
* **Gadget:** `2%`
* **Voucher / E-Money:** `2.91%`
* **Otomotif / LM:** `3%`
* **All Other Categories:** `6%`

---

### 4.2 Quotation Builder, Sales Preview & Official PDF Formulas
*(Implemented identically in `SalesAdminPortal.tsx`, `QuotationPreviewModal.tsx`, `SalesRfqModal.tsx`, `pdfGenerator.ts`, and `formatters.ts`)*

Only items priced by Product (`pricingStatus` not `'Pending Pricing'` or `'Unable to Quote / Delayed'`, and `unitSellingPrice > 0` & `lineExclPpn > 0`) are included in customer-facing tables and totals; unpriced `Rp 0` items are hidden from preview/PDF while preserved in the database.

1. **Per-Line Product Calculation (`computeLinePricing`):**
   $$\text{Item Base COGS} = \text{round}(\text{Unit COGS} \times \text{Qty})$$
   $$\text{Margin Amount} = \text{round}(\text{Item Base COGS} \times \frac{\text{Margin \%}}{100})$$
   $$\text{CoF Amount} = \text{round}(\text{Item Base COGS} \times \frac{\text{CoF \%}}{100})$$
   $$\text{Item Selling Subtotal (Excl. PPN)} = \text{Item Base COGS} + \text{Margin Amount} + \text{CoF Amount}$$
   $$\text{Unit Selling Price (Excl. PPN)} = \text{round}\left(\frac{\text{Item Selling Subtotal}}{\text{Qty}}\right)$$

2. **Quotation Batch Summary Totals (No Double Taxation on Shipping):**
   $$\text{Product Subtotal (Excl. PPN)} = \sum_{i \in \text{Priced Batch Items}} \text{Item Selling Subtotal}_i$$
   $$\text{PPN (11\% on Product Only)} = \begin{cases} \text{round}(\text{Product Subtotal} \times 0.11) & \text{if } \texttt{includeTaxPpn} = \text{true} \\ 0 & \text{if } \texttt{includeTaxPpn} = \text{false} \end{cases}$$
   $$\text{Ongkos Kirim (Incl. 1.1\% Freight VAT)} = \sum_{i \in \text{Warehouse Priced Items}} \text{Shipping Cost}_i \quad (\text{Dropship/Non-Physical} = 0)$$
   $$\text{Grand Total} = \text{Product Subtotal (Excl. PPN)} + \text{PPN (11\%)} + \text{Ongkos Kirim (Incl. 1.1\% Freight VAT)} + \text{Biaya Lain-Lain}$$

---

### 4.3 Multi-Location Freight & Logistics Calculator Formulas
*(Implemented in `src/utils/shipmentCalculator.ts` — `calculateSplitLogistics`, `calculateRfqPricing`, `calculateFinalQuotePrices`)*

1. **Courier Eligibility Checks:**
   * **Outside Jabodetabek + DG Level 1 (Liquids > 100ml):** Allowed only for `JNE Land (JTR)`, `MEX`, `IDL`, `21 Express Land`, `First Logistics (FL)`.
   * **Outside Jabodetabek + DG Level 2 (Lithium/Flammable/Corrosive):** Allowed only for `JNE Land (JTR)`, `MEX`, `IDL`, `21 Express Land`.
   * **Physical Return POD:** Ineligible for `BES Reg` and `BES Trucking`.

2. **Volumetric Weight & 300g Rounding Rule:**
   * Volumetric divisor: `4000` for `Ginta Cargo` and `JANIA`; `6000` for all other couriers.
   $$\text{Raw Max Weight} = \max\left(\text{Actual Weight} \times \text{Qty},\ \frac{L \times W \times H}{\text{Divisor}} \times \text{Qty}\right)$$
   * **300g Rounding:** If `0 < Raw Max Weight < 1`, round to `1 kg`. Otherwise, if fractional part `< 0.3`, `floor(Raw Max Weight)`; if `>= 0.3`, `ceil(Raw Max Weight)`.
   * **JNE Reg Wooden Packing Multiplier:** `Chargeable Weight = Rounded Weight × 1.5` when `courierService = 'JNE Reg'` and `woodenPacking = true`.
   * **Minimum Weight:** `Billable Weight = max(minWeightKg, Chargeable Weight)`.

3. **Freight, Surcharges & 1.1% Freight VAT (`calculateSplitLogistics`):**
   $$\text{Gross Shipping} = \max(\text{Billable Weight} \times \text{Rate/kg},\ \text{Min Charge})$$
   $$\text{Net Shipping} = \text{Gross Shipping} \times \left(1 - \frac{\text{Corporate Discount \%}}{100}\right)$$
   $$\text{Cargo Insurance} = \begin{cases} (\text{Total Product COGS} + \text{Net Shipping}) \times 0.002 & \text{if } \texttt{useInsurance} \\ 0 & \text{otherwise} \end{cases}$$
   $$\text{Wooden Packing} = \begin{cases} \frac{L + W + H}{3} \times 3500 & \text{if } \texttt{woodenPacking} \\ 0 & \text{otherwise} \end{cases}$$
   $$\text{Physical Return POD} = \begin{cases} 6{,}000 \text{ (Jabodetabek)} \text{ / } 8{,}000 \text{ (Outside)} & \text{NCS} \\ 20{,}000 \text{ (Jabodetabek)} \text{ / } 30{,}000 \text{ (Outside)} & \text{J\&T Cargo} \\ 0 & \text{Others} \end{cases}$$
   $$\mathbf{Total\ Logistics\ Cost\ (Incl.\ 1.1\%\ Freight\ VAT)} = (\text{Net Shipping} + \text{Insurance} + \text{Wooden Packing} + \text{Return POD}) \times 1.011$$

4. **B2B Pricing & Margin Waterfall (`calculateRfqPricing` & `calculateFinalQuotePrices`):**
   $$\text{Total Product COGS} = \text{Qty} \times \text{Unit COGS}$$
   $$\text{Product Selling Price (Excl. PPN)} = \frac{\text{Total Product COGS}}{1 - \frac{\text{Target GM \%}}{100}}$$
   $$\text{B2B PPN (11\% of Product)} = \begin{cases} \text{Product Selling Price (Excl. PPN)} \times 0.11 & \text{if } \texttt{includePpn} = \text{true} \\ 0 & \text{if } \texttt{includePpn} = \text{false} \end{cases}$$
   $$\mathbf{Final\ Selling\ Price\ (Total)} = \lceil \text{Product Selling Price (Excl. PPN)} + \text{B2B PPN} + \text{Total Logistics Cost (Incl. 1.1\% Freight VAT)} \rceil$$
   $$\text{Final Selling / Unit} = \left\lceil \frac{\text{Final Selling Price (Total)}}{\text{Qty}} \right\rceil, \qquad \text{Gross Net Profit} = \text{Product Selling Price (Excl. PPN)} - \text{Total Product COGS}$$

---

## 5. Microsoft Teams Webhook Events

Webhook URLs are stored in `public.system_settings` and fetched live from Supabase (`fetchWebhookSettingsWithStatusFromDb()`) before dispatching notifications (`src/lib/teamsWebhook.ts`). URLs must use `https://` and pass SSRF checks (no loopback/private IP/local hostnames). Delivery attempts a standard `application/json` `POST` and automatically falls back to `mode: 'no-cors'` (`text/plain`) for Power Automate / Logic Apps endpoints that restrict browser CORS preflight.

### 5.1 Webhook Channel Keys & Routing Matrix

| Setting Key (`system_settings.key`) | Channel Purpose | Event Triggers |
| :--- | :--- | :--- |
| **`webhook_hice`** | **Product HICE Channel** (Server Storage, Laptop, PC & Accessories, Cloud, Gadget) | `RFQ_CREATED`, `RFQ_EDITED`, `RENEGOTIATION` (for items whose category belongs to `HICE`), plus fallback for `RFQ_ACCEPTED`/`PRODUCT_PRICED`/`QUOTATION_PUBLISHED` if `webhook_sales` is empty. |
| **`webhook_genind`** | **Product General Industrial Channel** (Electrical, Voucher & LM, Otomotif, Pupuk) | `RFQ_CREATED`, `RFQ_EDITED`, `RENEGOTIATION` (for items whose category belongs to `General Industrial` / `GI`), plus fallback if `webhook_sales` is empty. |
| **`webhook_sales_admin`** | **Sales Admin Channel** (Quotation Desk) | `QUOTATION_REQUESTED` when Sales submits a Quotation Request (`DIRECT` or `BROADCAST`). |
| **`webhook_sales`** | **Sales Team Channel** | `RFQ_ACCEPTED` (with 24h SLA color & timestamp), `PRODUCT_PRICED` (COGS submitted), `QUOTATION_PUBLISHED` (PDF ready with Grand Total), `OUTCOME_CLOSED` (`Win`/`Loss`). |
| **`webhook_global`** | **Global Executive / Win-Loss Channel** | `OUTCOME_CLOSED` whenever an RFQ closes as `Win` or `Loss`. |

### 5.2 Complete Event Trigger Reference

| Event / Function | Target Channel(s) | Adaptive Card Highlights & Mentions |
| :--- | :--- | :--- |
| `RFQ_CREATED` (`sendTeamsNotification`) | `webhook_hice` and/or `webhook_genind` (one consolidated card per channel) | Mentions assigned Product PICs via `<at>Name</at>` (or `All Product PICs (Broadcast Pool)`), lists Customer, TOP Days, Sector, Categories, up to 10 items, and `Open RFQ` button. |
| `RFQ_EDITED` (`notifyTeamsRfqSubmittedOrEdited`) | `webhook_hice` and/or `webhook_genind` | Triggered on edits within the 24-hour window (`RFQ Updated (24h Window)` badge) with `<at>` mentions and `Open RFQ`. |
| `RFQ_ACCEPTED` (`sendTeamsNotification`) | `webhook_sales` (with fallback) | Mentions Sales Owner via `<at>Name</at>`, displays color-coded 24h SLA Session Status (`Good`/`Accent`/`Warning`/`Attention`), accepted timestamp, and `Open RFQ`. |
| `PRODUCT_PRICED` (`notifyTeamsProductPriced`) | `webhook_sales` (with fallback) | Notifies Sales of priced item ratio (`X / Y`), current RFQ status, and `Open RFQ`. |
| `QUOTATION_REQUESTED` (`notifyTeamsQuotationRequested`) | `webhook_sales_admin` (with fallback) | Alerts Sales Admin of new `QUO-...` batch (`Waiting Sales Admin`), assignment mode (`DIRECT` vs `BROADCAST`), item count, and `Open RFQ`. |
| `QUOTATION_PUBLISHED` (`notifyTeamsQuotationPublished`) | `webhook_sales` (with fallback) | Announces published `QUO-...` batch, preparer, and `Grand Total (Include PPN X%)`, with `Open RFQ`. |
| `OUTCOME_CLOSED` (`notifyTeamsOutcomeClosed`) | `webhook_global` + `webhook_sales` | Deal closed (`WIN` / `LOSS`), deal value, win/loss notes, and `Open RFQ`. |
| `RENEGOTIATION` (`notifyTeamsReNegotiation`) | `webhook_hice` and/or `webhook_genind` | Lists round number (`Round #1`, `#2`, …), Qty/Target COGS diffs per modified item, TOP days, sales note, `<at>` mentions, and `Open RFQ`. |
| `Test Connection` (`testTeamsWebhookChannel`) | Any single configured channel | Sends a diagnostic Adaptive Card v1.4 verifying channel key and delivery. |

### 5.3 Adaptive Card Payload & Deep-Link Structure

Every workflow Adaptive Card (v1.4) generated by `buildAdaptiveCardPayload` + `buildRfqDeepLinkUrl` embeds a clickable **`Action.OpenUrl`** button pointing to `${window.location.origin}/?rfq=${encodeURIComponent(rfq.id)}`:

```json
{
  "type": "message",
  "attachments": [
    {
      "contentType": "application/vnd.microsoft.card.adaptive",
      "content": {
        "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
        "type": "AdaptiveCard",
        "version": "1.4",
        "body": [
          {
            "type": "TextBlock",
            "text": "BFBPerjuangan · New Incoming RFQ (24h SLA Active)",
            "weight": "Bolder",
            "size": "Small",
            "color": "Accent",
            "wrap": true
          },
          {
            "type": "TextBlock",
            "text": "RFQ-20261218-001 — Procurement Title",
            "weight": "Bolder",
            "size": "Medium",
            "wrap": true
          },
          {
            "type": "FactSet",
            "facts": [
              { "title": "Customer", "value": "PT Customer Name" },
              { "title": "Terms of Payment", "value": "TOP 30 Days" },
              { "title": "RFQ Status", "value": "Submitted" }
            ]
          }
        ],
        "actions": [
          {
            "type": "Action.OpenUrl",
            "title": "Open RFQ",
            "url": "https://<app-origin>/?rfq=RFQ-20261218-001"
          }
        ],
        "msteams": {
          "width": "Full",
          "entities": [
            {
              "type": "mention",
              "text": "<at>Product PIC</at>",
              "mentioned": {
                "id": "pic@company.com",
                "name": "Product PIC"
              }
            }
          ]
        }
      }
    }
  ]
}
```

#### Deep-Link Resolution on App Load (`src/App.tsx`)
1. On initial mount, `App.tsx` reads `new URLSearchParams(window.location.search).get('rfq')`.
2. Once authenticated (`currentUser` present and not on `/activate-account`), it queries Supabase via `fetchRfqDetailFromDb(targetKey)` (matching either `rfqs.id` or `rfqs.rfq_number`) with local fallback.
3. Based on `currentUser.role`, it automatically navigates and opens the target RFQ:
   * `SALES` -> **On-Going RFQs** tab + opens `SalesRfqModal`
   * `PRODUCT_PIC` -> **Incoming & Active Queue** tab + opens `ProductPricingModal`
   * `SALES_ADMIN` -> **Quotation Builder** tab pre-loaded with that RFQ & matching request
   * `SUPER_ADMIN` / Executives -> **Dashboard** tab + opens `ExecutiveRfqDetailModal`
4. Finally, it removes `?rfq=` from the browser URL using `window.history.replaceState` to prevent re-triggering on refresh.
