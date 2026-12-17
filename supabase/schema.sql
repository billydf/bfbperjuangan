-- BFBPerjuangan B2B RFQ Management — Supabase Schema & Storage Setup
-- Run this script in your Supabase Project SQL Editor before deploying.

-- 1. APP USERS
CREATE TABLE IF NOT EXISTS public.app_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL DEFAULT 'sarjay8b',
  role TEXT NOT NULL,
  title TEXT DEFAULT '',
  sector TEXT,
  product_group TEXT,
  department TEXT,
  manager_id TEXT,
  assigned_categories TEXT[] DEFAULT '{}',
  managed_sectors TEXT[] DEFAULT '{}',
  managed_groups TEXT[] DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Pending Activation')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. PRODUCT CATEGORIES
CREATE TABLE IF NOT EXISTS public.product_categories (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  product_group TEXT NOT NULL CHECK (product_group IN ('HICE', 'General Industrial')),
  sector_access TEXT NOT NULL DEFAULT 'NON_PUPUK',
  restricted_sector TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. CUSTOMERS
CREATE TABLE IF NOT EXISTS public.customers (
  id TEXT PRIMARY KEY,
  company_code TEXT,
  company_name TEXT NOT NULL,
  address TEXT NOT NULL,
  pic_email TEXT NOT NULL,
  top_days INTEGER NOT NULL DEFAULT 30,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. RFQS
CREATE TABLE IF NOT EXISTS public.rfqs (
  id TEXT PRIMARY KEY,
  rfq_number TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  customer_id TEXT,
  customer_name TEXT NOT NULL DEFAULT '',
  customer_address TEXT NOT NULL DEFAULT '',
  customer_pic_email TEXT NOT NULL DEFAULT '',
  top_days INTEGER DEFAULT 30,
  parent_rfq_id TEXT,
  negotiation_round INTEGER NOT NULL DEFAULT 0,
  other_cost_idr NUMERIC NOT NULL DEFAULT 0,
  other_cost_description TEXT DEFAULT '',
  needs_shipping_calc BOOLEAN NOT NULL DEFAULT FALSE,
  sales_id TEXT,
  sales_email TEXT NOT NULL,
  sales_name TEXT NOT NULL,
  sales_sector TEXT NOT NULL,
  status TEXT NOT NULL,
  assigned_sales_admin TEXT,
  include_tax_ppn BOOLEAN DEFAULT TRUE,
  ppn_rate NUMERIC NOT NULL DEFAULT 11,
  ppn_amount NUMERIC NOT NULL DEFAULT 0,
  grand_total_incl_ppn NUMERIC NOT NULL DEFAULT 0,
  win_loss_reason TEXT,
  has_revision_request BOOLEAN NOT NULL DEFAULT FALSE,
  revision_summary TEXT,
  accepted_at TIMESTAMPTZ,
  accepted_by TEXT,
  accepted_by_pic_ids TEXT[] DEFAULT '{}',
  quotation_requests JSONB DEFAULT '[]'::jsonb,
  quotations JSONB DEFAULT '[]'::jsonb,
  reference_image_name TEXT,
  reference_image_url TEXT,
  quotation_generated_at TIMESTAMPTZ,
  created_date TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. RFQ ITEMS
CREATE TABLE IF NOT EXISTS public.rfq_items (
  id TEXT PRIMARY KEY,
  rfq_id TEXT NOT NULL REFERENCES public.rfqs(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  item_title TEXT NOT NULL,
  original_item_name TEXT,
  blibli_sku TEXT,
  sales_notes TEXT DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  previous_quantity INTEGER,
  est_quotation_date TEXT,
  reference_image_name TEXT,
  reference_image_url TEXT,
  cogs NUMERIC NOT NULL DEFAULT 0,
  previous_cogs_idr NUMERIC,
  length_cm NUMERIC NOT NULL DEFAULT 0,
  width_cm NUMERIC NOT NULL DEFAULT 0,
  height_cm NUMERIC NOT NULL DEFAULT 0,
  weight_kg NUMERIC NOT NULL DEFAULT 0,
  is_software BOOLEAN NOT NULL DEFAULT FALSE,
  is_dropship BOOLEAN NOT NULL DEFAULT FALSE,
  supplier_cbd BOOLEAN NOT NULL DEFAULT FALSE,
  shipping_type TEXT,
  valid_until TEXT,
  product_notes TEXT DEFAULT '',
  attachment_name TEXT,
  requested_margin NUMERIC DEFAULT 0,
  margin_below_minimum BOOLEAN DEFAULT FALSE,
  final_margin NUMERIC DEFAULT 0,
  target_margin_amount_idr NUMERIC DEFAULT 0,
  margin_amount_idr NUMERIC DEFAULT 0,
  cof_percent NUMERIC DEFAULT 0,
  cof_amount_idr NUMERIC DEFAULT 0,
  sales_admin_request_note TEXT,
  shipping_rate_per_kg_idr NUMERIC DEFAULT 0,
  shipping_manual_override BOOLEAN DEFAULT FALSE,
  chargeable_weight_kg NUMERIC DEFAULT 0,
  shipping_cost NUMERIC NOT NULL DEFAULT 0,
  selling_price NUMERIC DEFAULT 0,
  final_line_total_idr NUMERIC DEFAULT 0,
  item_status TEXT NOT NULL DEFAULT 'Pending Pricing',
  accepted_at TIMESTAMPTZ,
  accepted_by TEXT,
  delayed_reason TEXT,
  qty_modified_reverify BOOLEAN DEFAULT FALSE,
  needs_revision BOOLEAN NOT NULL DEFAULT FALSE,
  revision_note TEXT DEFAULT '',
  quotation_batch TEXT,
  assigned_pic_id TEXT DEFAULT '',
  assigned_pic_name TEXT DEFAULT '',
  assigned_pic_ids TEXT[] DEFAULT '{}',
  assigned_pic_names TEXT[] DEFAULT '{}',
  priced_by_pic_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. SYSTEM SETTINGS (MS Teams Webhooks & Global Config)
CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. STORAGE BUCKET FOR REFERENCE IMAGES
INSERT INTO storage.buckets (id, name, public)
VALUES ('rfq-references', 'rfq-references', true)
ON CONFLICT (id) DO NOTHING;

-- Enable Row-Level Security with open UAT policies (tighten per auth claims in production)
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rfqs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rfq_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow full UAT access app_users') THEN
    CREATE POLICY "Allow full UAT access app_users" ON public.app_users FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow full UAT access product_categories') THEN
    CREATE POLICY "Allow full UAT access product_categories" ON public.product_categories FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow full UAT access customers') THEN
    CREATE POLICY "Allow full UAT access customers" ON public.customers FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow full UAT access rfqs') THEN
    CREATE POLICY "Allow full UAT access rfqs" ON public.rfqs FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow full UAT access rfq_items') THEN
    CREATE POLICY "Allow full UAT access rfq_items" ON public.rfq_items FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow full UAT access system_settings') THEN
    CREATE POLICY "Allow full UAT access system_settings" ON public.system_settings FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Public read rfq-references') THEN
    CREATE POLICY "Public read rfq-references" ON storage.objects FOR SELECT USING (bucket_id = 'rfq-references');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Public insert rfq-references') THEN
    CREATE POLICY "Public insert rfq-references" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'rfq-references');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Public update rfq-references') THEN
    CREATE POLICY "Public update rfq-references" ON storage.objects FOR UPDATE USING (bucket_id = 'rfq-references');
  END IF;
END $$;

-- 8. REALTIME PUBLICATION
ALTER PUBLICATION supabase_realtime ADD TABLE public.app_users;
ALTER PUBLICATION supabase_realtime ADD TABLE public.product_categories;
ALTER PUBLICATION supabase_realtime ADD TABLE public.customers;
ALTER PUBLICATION supabase_realtime ADD TABLE public.rfqs;
ALTER PUBLICATION supabase_realtime ADD TABLE public.rfq_items;
ALTER PUBLICATION supabase_realtime ADD TABLE public.system_settings;

-- 9. IDEMPOTENT COLUMN MIGRATIONS (24-Hour Acceptance SLA Tracker)
ALTER TABLE public.rfqs
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accepted_by TEXT;

ALTER TABLE public.rfq_items
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accepted_by TEXT;

-- 10. IDEMPOTENT COLUMN MIGRATIONS (Team Hierarchy & Department Mapping)
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS manager_id TEXT;

-- 11. IDEMPOTENT COLUMN MIGRATIONS (Blibli TOP, CoF, Item Rename, CBD, Other Costs, Negotiation & Repeat Order)
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS top_days INTEGER NOT NULL DEFAULT 30;

ALTER TABLE public.rfqs
  ADD COLUMN IF NOT EXISTS top_days INTEGER DEFAULT 30,
  ADD COLUMN IF NOT EXISTS parent_rfq_id TEXT,
  ADD COLUMN IF NOT EXISTS negotiation_round INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS other_cost_idr NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS other_cost_description TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS needs_shipping_calc BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.rfq_items
  ADD COLUMN IF NOT EXISTS original_item_name TEXT,
  ADD COLUMN IF NOT EXISTS blibli_sku TEXT,
  ADD COLUMN IF NOT EXISTS sales_notes TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS previous_quantity INTEGER,
  ADD COLUMN IF NOT EXISTS previous_cogs_idr NUMERIC,
  ADD COLUMN IF NOT EXISTS supplier_cbd BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS margin_below_minimum BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS margin_amount_idr NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cof_percent NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cof_amount_idr NUMERIC DEFAULT 0;

-- 12. MULTI-LOCATION RFQ WORKFLOW, 3-ROLE SEPARATION & SHARED-POOL WORKLOAD
ALTER TABLE public.rfqs
  ADD COLUMN IF NOT EXISTS assigned_sales_admin_id TEXT,
  ADD COLUMN IF NOT EXISTS cost_calc_status TEXT NOT NULL DEFAULT 'UNASSIGNED',
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cost_completed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.rfq_sku_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rfq_id TEXT NOT NULL REFERENCES public.rfqs(id) ON DELETE CASCADE,
  sku_code TEXT NOT NULL,
  item_name TEXT NOT NULL,
  total_qty INTEGER NOT NULL DEFAULT 0,
  actual_weight_kg NUMERIC NOT NULL DEFAULT 0,
  length_cm NUMERIC NOT NULL DEFAULT 0,
  width_cm NUMERIC NOT NULL DEFAULT 0,
  height_cm NUMERIC NOT NULL DEFAULT 0,
  dg_level SMALLINT NOT NULL DEFAULT 0 CHECK (dg_level IN (0, 1, 2)),
  unit_cogs NUMERIC NOT NULL DEFAULT 0,
  target_margin_pct NUMERIC NOT NULL DEFAULT 8,
  include_ppn BOOLEAN NOT NULL DEFAULT TRUE,
  pricing_mode TEXT NOT NULL DEFAULT 'ITEMIZED' CHECK (pricing_mode IN ('BLENDED', 'ITEMIZED')),
  assigned_sales_admin_id TEXT,
  calc_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (calc_status IN ('PENDING', 'IN_PROGRESS', 'DONE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (rfq_id, sku_code)
);

CREATE TABLE IF NOT EXISTS public.rfq_shipment_splits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rfq_sku_item_id UUID NOT NULL REFERENCES public.rfq_sku_items(id) ON DELETE CASCADE,
  rfq_id TEXT NOT NULL REFERENCES public.rfqs(id) ON DELETE CASCADE,
  destination_province TEXT NOT NULL,
  destination_city TEXT NOT NULL,
  postal_code TEXT DEFAULT '',
  delivery_address TEXT DEFAULT '',
  split_qty INTEGER NOT NULL DEFAULT 1,
  fulfillment_method TEXT NOT NULL DEFAULT 'WAREHOUSE' CHECK (fulfillment_method IN ('DROPSHIP', 'WAREHOUSE')),
  courier_service TEXT,
  base_rate_per_kg NUMERIC NOT NULL DEFAULT 0,
  corporate_discount_pct NUMERIC NOT NULL DEFAULT 0,
  use_insurance BOOLEAN NOT NULL DEFAULT FALSE,
  wooden_packing BOOLEAN NOT NULL DEFAULT FALSE,
  require_physical_pod BOOLEAN NOT NULL DEFAULT FALSE,
  net_logistics_cost NUMERIC NOT NULL DEFAULT 0,
  final_selling_price_unit NUMERIC NOT NULL DEFAULT 0,
  final_selling_price_total NUMERIC NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.rfq_shipment_splits
  ADD COLUMN IF NOT EXISTS fulfillment_method TEXT NOT NULL DEFAULT 'WAREHOUSE' CHECK (fulfillment_method IN ('DROPSHIP', 'WAREHOUSE'));

CREATE TABLE IF NOT EXISTS public.shipping_rates_city (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  courier_service TEXT NOT NULL,
  origin_city TEXT NOT NULL DEFAULT 'JAKARTA',
  destination_city TEXT NOT NULL,
  rate_per_kg NUMERIC NOT NULL DEFAULT 0,
  min_weight_kg NUMERIC NOT NULL DEFAULT 1,
  min_charge NUMERIC
);

CREATE TABLE IF NOT EXISTS public.shipping_rates_postalcode (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  courier_service TEXT NOT NULL,
  origin_city TEXT NOT NULL DEFAULT 'JAKARTA',
  destination_city TEXT NOT NULL,
  postal_code TEXT NOT NULL,
  rate_per_kg NUMERIC NOT NULL DEFAULT 0,
  min_weight_kg NUMERIC NOT NULL DEFAULT 1,
  min_charge NUMERIC
);

CREATE OR REPLACE VIEW public.vw_rfq_customer_quote AS
SELECT
  sp.id AS split_id,
  sp.rfq_id,
  sp.rfq_sku_item_id,
  sku.sku_code,
  sku.item_name,
  sp.destination_province,
  sp.destination_city,
  sp.postal_code,
  sp.delivery_address,
  sp.split_qty,
  sp.fulfillment_method,
  sp.courier_service,
  sku.pricing_mode,
  sku.include_ppn,
  sp.final_selling_price_unit,
  sp.final_selling_price_total,
  sku.calc_status
FROM public.rfq_shipment_splits sp
JOIN public.rfq_sku_items sku ON sku.id = sp.rfq_sku_item_id;

CREATE OR REPLACE VIEW public.vw_sales_admin_workload AS
SELECT
  u.id AS sales_admin_id,
  u.email AS sales_admin_email,
  COUNT(DISTINCT CASE WHEN r.cost_calc_status <> 'COMPLETED' AND sp.fulfillment_method = 'WAREHOUSE' THEN r.id END) AS active_rfq_count,
  COUNT(DISTINCT CASE WHEN sku.calc_status <> 'DONE' AND sp.fulfillment_method = 'WAREHOUSE' THEN sku.id END) AS active_sku_load,
  COUNT(DISTINCT CASE WHEN sku.calc_status <> 'DONE' AND sp.fulfillment_method = 'WAREHOUSE' THEN sp.id END) AS active_shipment_points,
  COALESCE(SUM(CASE WHEN sku.calc_status <> 'DONE' AND sp.fulfillment_method = 'WAREHOUSE' THEN sp.split_qty ELSE 0 END), 0) AS active_warehouse_qty,
  COUNT(DISTINCT CASE WHEN sku.calc_status = 'DONE' AND sp.fulfillment_method = 'WAREHOUSE' THEN sku.id END) AS completed_sku_count
FROM public.app_users u
LEFT JOIN public.profiles p ON (p.id::text = u.id OR LOWER(p.email) = LOWER(u.email))
LEFT JOIN public.rfqs r ON r.assigned_sales_admin_id = u.id
LEFT JOIN public.rfq_sku_items sku ON sku.assigned_sales_admin_id = u.id
LEFT JOIN public.rfq_shipment_splits sp ON sp.rfq_sku_item_id = sku.id
WHERE LOWER(u.role) IN ('sales_admin', 'sales admin')
  AND COALESCE(p.is_active, TRUE) = TRUE
  AND COALESCE(u.status, 'Active') <> 'Deactivated'
GROUP BY u.id, u.email;

-- 13. USER PROFILES (Soft-Delete / Deactivation)
CREATE TABLE IF NOT EXISTS public.profiles (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deactivated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow full UAT access profiles') THEN
    CREATE POLICY "Allow full UAT access profiles" ON public.profiles FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;
END $$;


