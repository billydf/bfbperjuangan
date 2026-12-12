import { getProductGroupForCategory } from '../data/seedData';
import {
  ProductCategoryConfig,
  QuotationBatch,
  RFQ,
  TeamsWebhookKey,
  TeamsWebhookSettings,
} from '../types/rfq';
import { formatIdr } from '../utils/formatters';

export interface TeamsWebhookChannelMeta {
  key: TeamsWebhookKey;
  label: string;
  description: string;
  placeholder: string;
}

export const TEAMS_WEBHOOK_CHANNELS: TeamsWebhookChannelMeta[] = [
  {
    key: 'webhook_hice',
    label: 'Product HICE Channel Webhook URL',
    description:
      'Receives Adaptive Card alerts when Sales creates or edits RFQs containing Server Storage, Laptop, PC & Accessories, or Cloud.',
    placeholder: 'https://prod-xx.southeastasia.logic.azure.com/workflows/...',
  },
  {
    key: 'webhook_genind',
    label: 'Product General Industrial Channel Webhook URL',
    description:
      'Receives Adaptive Card alerts when Sales creates or edits RFQs containing Electrical, Voucher & LM, Otomotif, or Pupuk.',
    placeholder: 'https://prod-xx.southeastasia.logic.azure.com/workflows/...',
  },
  {
    key: 'webhook_sales_admin',
    label: 'Sales Admin Channel Webhook URL',
    description:
      'Receives Adaptive Card alerts when Sales sends a quotation handoff (direct PIC or Broadcast Pool).',
    placeholder: 'https://prod-xx.southeastasia.logic.azure.com/workflows/...',
  },
  {
    key: 'webhook_sales',
    label: 'Sales Team Channel Webhook URL',
    description:
      'Receives alerts when Product PIC submits COGS, Sales Admin publishes Quotation PDF, or RFQ closes Win/Loss.',
    placeholder: 'https://prod-xx.southeastasia.logic.azure.com/workflows/...',
  },
  {
    key: 'webhook_global',
    label: 'Global Executive / Win-Loss Channel Webhook URL',
    description:
      'Receives executive deal closure notifications whenever an RFQ is marked Win or Loss.',
    placeholder: 'https://prod-xx.southeastasia.logic.azure.com/workflows/...',
  },
];

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // IPv4 private / link-local / loopback ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function validateTeamsWebhookUrl(url: string): { valid: boolean; error?: string } {
  const trimmed = url.trim();
  if (!trimmed) return { valid: true };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: 'Webhook URL must use https:// encryption.' };
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return {
        valid: false,
        error: 'Private, loopback, or internal hostnames are not permitted for webhook URLs.',
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: 'Please enter a valid HTTPS webhook URL.' };
  }
}

interface AdaptiveCardFact {
  title: string;
  value: string;
}

function buildAdaptiveCardPayload(params: {
  badge: string;
  accentColor: 'Accent' | 'Good' | 'Attention' | 'Warning';
  title: string;
  subtitle: string;
  facts: AdaptiveCardFact[];
  summaryText?: string;
}) {
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body: [
            {
              type: 'TextBlock',
              text: params.badge,
              weight: 'Bolder',
              size: 'Small',
              color: params.accentColor,
              wrap: true,
            },
            {
              type: 'TextBlock',
              text: params.title,
              weight: 'Bolder',
              size: 'Medium',
              wrap: true,
              spacing: 'Small',
            },
            {
              type: 'TextBlock',
              text: params.subtitle,
              isSubtle: true,
              wrap: true,
              spacing: 'None',
            },
            {
              type: 'FactSet',
              facts: params.facts,
              spacing: 'Medium',
            },
            ...(params.summaryText
              ? [
                  {
                    type: 'TextBlock',
                    text: params.summaryText,
                    wrap: true,
                    size: 'Small',
                    spacing: 'Small',
                  },
                ]
              : []),
          ],
        },
      },
    ],
  };
}

async function postTeamsCard(
  webhookUrl: string,
  payload: ReturnType<typeof buildAdaptiveCardPayload>,
): Promise<{ ok: boolean; note: string }> {
  const trimmed = webhookUrl.trim();
  if (!trimmed) {
    return { ok: false, note: 'Webhook URL is empty.' };
  }
  const check = validateTeamsWebhookUrl(trimmed);
  if (!check.valid) {
    return { ok: false, note: check.error || 'Invalid webhook URL.' };
  }

  try {
    const response = await fetch(trimmed, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      return {
        ok: false,
        note: `Teams endpoint returned HTTP ${response.status}.`,
      };
    }
    return {
      ok: true,
      note: 'Adaptive Card delivered to Microsoft Teams.',
    };
  } catch {
    // Power Automate / Logic Apps webhooks sometimes reject browser CORS preflight
    // while still accepting simple POST payloads in no-cors mode.
    try {
      await fetch(trimmed, {
        method: 'POST',
        mode: 'no-cors',
        headers: {
          'Content-Type': 'text/plain;charset=UTF-8',
        },
        body: JSON.stringify(payload),
      });
      return {
        ok: true,
        note: 'Webhook POST dispatched (browser CORS prevented reading response status).',
      };
    } catch {
      return {
        ok: false,
        note: 'Network error contacting Microsoft Teams webhook URL.',
      };
    }
  }
}

export async function testTeamsWebhookChannel(
  channel: TeamsWebhookChannelMeta,
  webhookUrl: string,
): Promise<{ ok: boolean; note: string }> {
  const card = buildAdaptiveCardPayload({
    badge: 'BFBPerjuangan · Test Connection',
    accentColor: 'Accent',
    title: `Webhook Test — ${channel.label}`,
    subtitle: 'Connected from B2B RFQ Management Super Admin Console',
    facts: [
      { title: 'Channel Key', value: channel.key },
      { title: 'Timestamp', value: new Date().toLocaleString('en-GB') },
      { title: 'Card Format', value: 'Adaptive Card v1.4' },
    ],
    summaryText:
      'If you see this message in Microsoft Teams, automated RFQ workflow notifications are ready.',
  });

  return postTeamsCard(webhookUrl, card);
}

// 1. New or Edited RFQ -> HICE & General Industrial channels
export async function notifyTeamsRfqSubmittedOrEdited(params: {
  webhooks: TeamsWebhookSettings;
  rfq: RFQ;
  categoryConfigs: ProductCategoryConfig[];
  isEdit: boolean;
}): Promise<void> {
  try {
    const groups = new Set(
      params.rfq.items.map((item) =>
        getProductGroupForCategory(item.category, params.categoryConfigs),
      ),
    );
    const categoriesList = Array.from(new Set(params.rfq.items.map((i) => i.category))).join(
      ', ',
    );

    const card = buildAdaptiveCardPayload({
      badge: params.isEdit
        ? 'BFBPerjuangan · RFQ Updated (24h Window)'
        : 'BFBPerjuangan · New Incoming RFQ',
      accentColor: 'Accent',
      title: `${params.rfq.rfqNumber} — ${params.rfq.title}`,
      subtitle: params.isEdit
        ? `Updated by ${params.rfq.salesName} (${params.rfq.salesSector} Sector)`
        : `Submitted by ${params.rfq.salesName} (${params.rfq.salesSector} Sector)`,
      facts: [
        { title: 'Customer', value: params.rfq.customerName },
        { title: 'Categories', value: categoriesList || '-' },
        { title: 'Line Items', value: `${params.rfq.items.length} item(s)` },
        { title: 'RFQ Status', value: params.rfq.status },
      ],
    });

    if (groups.has('HICE') && params.webhooks.webhook_hice.trim()) {
      await postTeamsCard(params.webhooks.webhook_hice, card);
    }
    if (groups.has('General Industrial') && params.webhooks.webhook_genind.trim()) {
      await postTeamsCard(params.webhooks.webhook_genind, card);
    }
  } catch {
    // Never block main workflow
  }
}

// 2. Product PIC marks item Priced -> Sales channel
export async function notifyTeamsProductPriced(params: {
  webhooks: TeamsWebhookSettings;
  rfq: RFQ;
  picName: string;
}): Promise<void> {
  try {
    if (!params.webhooks.webhook_sales.trim()) return;
    const pricedCount = params.rfq.items.filter(
      (i) => i.pricingStatus === 'Priced' || i.pricingStatus === 'Quoted',
    ).length;

    const card = buildAdaptiveCardPayload({
      badge: 'BFBPerjuangan · COGS Pricing Submitted',
      accentColor: 'Good',
      title: `${params.rfq.rfqNumber} — Pricing Updated by ${params.picName}`,
      subtitle: `${params.rfq.title} (${params.rfq.customerName})`,
      facts: [
        { title: 'Sales Owner', value: `${params.rfq.salesName} (${params.rfq.salesSector})` },
        { title: 'Priced Items', value: `${pricedCount} / ${params.rfq.items.length}` },
        { title: 'Current Status', value: params.rfq.status },
      ],
      summaryText:
        'Sales can now review COGS and request a Customer Quotation via Sales Admin.',
    });

    await postTeamsCard(params.webhooks.webhook_sales, card);
  } catch {
    // Non-blocking
  }
}

// 3. Sales requests quotation (Waiting Sales Admin) -> Sales Admin channel
export async function notifyTeamsQuotationRequested(params: {
  webhooks: TeamsWebhookSettings;
  rfq: RFQ;
  quotationNumber: string;
  itemCount: number;
  assignmentMode: 'DIRECT' | 'BROADCAST';
  assignedAdminName?: string;
}): Promise<void> {
  try {
    if (!params.webhooks.webhook_sales_admin.trim()) return;
    const recipientLabel =
      params.assignmentMode === 'BROADCAST'
        ? 'All Sales Admins (Broadcast Pool)'
        : params.assignedAdminName || 'Assigned Sales Admin';

    const card = buildAdaptiveCardPayload({
      badge: 'BFBPerjuangan · Quotation Request (Waiting Sales Admin)',
      accentColor: 'Warning',
      title: `${params.quotationNumber} — ${params.rfq.customerName}`,
      subtitle: `${params.rfq.rfqNumber}: ${params.rfq.title}`,
      facts: [
        { title: 'Assigned To', value: recipientLabel },
        { title: 'Requested By', value: `${params.rfq.salesName} (${params.rfq.salesSector})` },
        { title: 'Items in Batch', value: `${params.itemCount} item(s)` },
        { title: 'Status', value: 'Waiting Sales Admin' },
      ],
    });

    await postTeamsCard(params.webhooks.webhook_sales_admin, card);
  } catch {
    // Non-blocking
  }
}

// 4. Sales Admin generates PDF Quotation -> Sales channel
export async function notifyTeamsQuotationPublished(params: {
  webhooks: TeamsWebhookSettings;
  rfq: RFQ;
  batch: QuotationBatch;
}): Promise<void> {
  try {
    if (!params.webhooks.webhook_sales.trim()) return;
    const ppnRate = params.batch.ppn_rate ?? params.batch.ppnRate ?? 11;
    const grandTotal = params.batch.grand_total_incl_ppn ?? params.batch.totalIdr;

    const card = buildAdaptiveCardPayload({
      badge: 'BFBPerjuangan · Customer Quotation PDF Ready',
      accentColor: 'Good',
      title: `${params.batch.quotationNumber} Published`,
      subtitle: `${params.rfq.rfqNumber} — ${params.rfq.customerName}`,
      facts: [
        { title: 'Prepared By', value: params.batch.salesAdminName || 'Sales Admin' },
        { title: 'Sales Rep', value: `${params.rfq.salesName} (${params.rfq.salesSector})` },
        {
          title: `Grand Total (Include PPN ${ppnRate}%)`,
          value: formatIdr(grandTotal),
        },
      ],
      summaryText: 'Download the Customer Quotation PDF directly from On-Going RFQs.',
    });

    await postTeamsCard(params.webhooks.webhook_sales, card);
  } catch {
    // Non-blocking
  }
}

// 5. RFQ marked Win or Loss -> Global Executive & Sales channels
export async function notifyTeamsOutcomeClosed(params: {
  webhooks: TeamsWebhookSettings;
  rfq: RFQ;
  outcome: 'Win' | 'Loss';
  reason: string;
}): Promise<void> {
  try {
    const latestBatch = params.rfq.quotations[params.rfq.quotations.length - 1];
    const valueLabel = latestBatch
      ? formatIdr(latestBatch.grand_total_incl_ppn ?? latestBatch.totalIdr)
      : formatIdr(
          params.rfq.items.reduce(
            (sum, i) => sum + ((i.sellingPriceIdr || i.cogsIdr || 0) * i.quantity),
            0,
          ),
        );

    const card = buildAdaptiveCardPayload({
      badge: `BFBPerjuangan · Deal Closed (${params.outcome.toUpperCase()})`,
      accentColor: params.outcome === 'Win' ? 'Good' : 'Attention',
      title: `${params.rfq.rfqNumber} marked ${params.outcome} — ${params.rfq.customerName}`,
      subtitle: params.rfq.title,
      facts: [
        { title: 'Sales Owner', value: `${params.rfq.salesName} (${params.rfq.salesSector})` },
        { title: 'Outcome', value: params.outcome },
        { title: 'Deal Value', value: valueLabel },
        { title: 'Notes / Reason', value: params.reason || '-' },
      ],
    });

    if (params.webhooks.webhook_global.trim()) {
      await postTeamsCard(params.webhooks.webhook_global, card);
    }
    if (params.webhooks.webhook_sales.trim()) {
      await postTeamsCard(params.webhooks.webhook_sales, card);
    }
  } catch {
    // Non-blocking
  }
}
