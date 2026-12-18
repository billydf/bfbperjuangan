import { getProductGroupForCategory } from '../data/seedData';
import {
  AppUser,
  ProductCategoryConfig,
  ProductGroup,
  QuotationBatch,
  RFQ,
  RfqItem,
  TeamsWebhookKey,
  TeamsWebhookSettings,
} from '../types/rfq';
import {
  formatIdr,
  formatSlaTimestamp,
  getSlaSessionInfo,
  SlaSessionInfo,
} from '../utils/formatters';
import { fetchWebhookSettingsFromDb } from './supabaseData';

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
      'Receives alerts when Product PIC accepts an RFQ (24h SLA status), submits COGS, Sales Admin publishes Quotation PDF, or RFQ closes Win/Loss.',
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

export interface TeamsMentionRecipient {
  name: string;
  email: string;
}

interface TeamsMentionEntity {
  type: 'mention';
  text: string;
  mentioned: {
    id: string;
    name: string;
  };
}

interface AdaptiveCardFact {
  title: string;
  value: string;
}

type AdaptiveCardTextColor = 'Default' | 'Dark' | 'Light' | 'Accent' | 'Good' | 'Warning' | 'Attention';

interface AdaptiveCardBlock {
  type: 'TextBlock' | 'FactSet';
  text?: string;
  weight?: 'Default' | 'Lighter' | 'Bolder';
  size?: 'Small' | 'Default' | 'Medium' | 'Large' | 'ExtraLarge';
  color?: AdaptiveCardTextColor;
  isSubtle?: boolean;
  wrap?: boolean;
  spacing?: 'None' | 'Small' | 'Default' | 'Medium' | 'Large';
  separator?: boolean;
  facts?: AdaptiveCardFact[];
}

function buildMentionEntities(recipients: TeamsMentionRecipient[]): TeamsMentionEntity[] {
  const seen = new Set<string>();
  const entities: TeamsMentionEntity[] = [];

  for (const r of recipients) {
    const name = (r.name || '').trim();
    const email = (r.email || '').trim();
    if (!name || !email || !email.includes('@')) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entities.push({
      type: 'mention',
      text: `<at>${name}</at>`,
      mentioned: {
        id: email,
        name,
      },
    });
  }

  return entities;
}

function getAppBaseUrl(customBaseUrl?: string): string {
  const trimmed = customBaseUrl?.trim();
  if (trimmed) return trimmed.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return '';
}

export function buildRfqDeepLinkUrl(
  rfqOrId: Pick<RFQ, 'id' | 'rfqNumber'> | string,
  baseUrlOverride?: string,
): string {
  const baseUrl = getAppBaseUrl(baseUrlOverride);
  const rfqKey =
    typeof rfqOrId === 'string' ? rfqOrId : rfqOrId.id || rfqOrId.rfqNumber;
  if (!baseUrl || !rfqKey) return '';
  return `${baseUrl}/?rfq=${encodeURIComponent(rfqKey)}`;
}

function buildAdaptiveCardPayload(params: {
  badge: string;
  accentColor: 'Accent' | 'Good' | 'Attention' | 'Warning';
  title: string;
  subtitle: string;
  mentionText?: string;
  highlightText?: string;
  highlightColor?: AdaptiveCardTextColor;
  facts: AdaptiveCardFact[];
  detailSectionTitle?: string;
  detailSectionBody?: string;
  summaryText?: string;
  mentions?: TeamsMentionRecipient[];
  actionUrl?: string;
  actionTitle?: string;
}) {
  const body: AdaptiveCardBlock[] = [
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
  ];

  if (params.mentionText) {
    body.push({
      type: 'TextBlock',
      text: params.mentionText,
      wrap: true,
      size: 'Default',
      spacing: 'Small',
    });
  }

  if (params.highlightText) {
    body.push({
      type: 'TextBlock',
      text: params.highlightText,
      weight: 'Bolder',
      size: 'Default',
      color: params.highlightColor ?? params.accentColor,
      wrap: true,
      spacing: 'Small',
    });
  }

  body.push({
    type: 'FactSet',
    facts: params.facts,
    spacing: 'Medium',
  });

  if (params.detailSectionTitle && params.detailSectionBody) {
    body.push({
      type: 'TextBlock',
      text: params.detailSectionTitle,
      weight: 'Bolder',
      size: 'Small',
      wrap: true,
      spacing: 'Medium',
      separator: true,
    });
    body.push({
      type: 'TextBlock',
      text: params.detailSectionBody,
      wrap: true,
      size: 'Small',
      spacing: 'Small',
    });
  }

  if (params.summaryText) {
    body.push({
      type: 'TextBlock',
      text: params.summaryText,
      wrap: true,
      size: 'Small',
      spacing: 'Small',
    });
  }

  const entities = params.mentions ? buildMentionEntities(params.mentions) : [];
  const msteams: { width: 'Full'; entities?: TeamsMentionEntity[] } =
    entities.length > 0 ? { width: 'Full', entities } : { width: 'Full' };
  const trimmedActionUrl = params.actionUrl?.trim();
  const actions = trimmedActionUrl
    ? [
        {
          type: 'Action.OpenUrl' as const,
          title: params.actionTitle || 'Open RFQ',
          url: trimmedActionUrl,
        },
      ]
    : undefined;

  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body,
          ...(actions ? { actions } : {}),
          msteams,
        },
      },
    ],
  };
}

function getAnyConfiguredWebhook(webhooks: TeamsWebhookSettings): string {
  return (
    webhooks.webhook_hice.trim() ||
    webhooks.webhook_genind.trim() ||
    webhooks.webhook_sales.trim() ||
    webhooks.webhook_sales_admin.trim() ||
    webhooks.webhook_global.trim() ||
    ''
  );
}

async function ensureEffectiveWebhooks(
  webhooks: TeamsWebhookSettings,
): Promise<TeamsWebhookSettings> {
  const fromDb = await fetchWebhookSettingsFromDb();
  if (fromDb) {
    return fromDb;
  }
  return webhooks;
}

function normalizeProductGroup(
  group: ProductGroup | string | undefined,
): 'HICE' | 'GI' | 'OTHER' {
  const normalized = String(group ?? '').trim().toUpperCase();
  if (normalized === 'HICE') return 'HICE';
  if (normalized === 'GENERAL INDUSTRIAL' || normalized === 'GI') return 'GI';
  return 'OTHER';
}

function resolveWebhookForProductGroup(
  group: ProductGroup | string | undefined,
  webhooks: TeamsWebhookSettings,
): { url: string; channelKey: TeamsWebhookKey | null } {
  const normalized = normalizeProductGroup(group);
  if (normalized === 'HICE') {
    return {
      url: webhooks.webhook_hice.trim(),
      channelKey: 'webhook_hice',
    };
  }
  if (normalized === 'GI') {
    return {
      url: webhooks.webhook_genind.trim(),
      channelKey: 'webhook_genind',
    };
  }
  return {
    url: getAnyConfiguredWebhook(webhooks),
    channelKey: null,
  };
}

function resolveWebhookForSales(webhooks: TeamsWebhookSettings): string {
  return (
    webhooks.webhook_sales.trim() ||
    webhooks.webhook_hice.trim() ||
    webhooks.webhook_genind.trim() ||
    webhooks.webhook_sales_admin.trim() ||
    webhooks.webhook_global.trim() ||
    ''
  );
}

function formatClockHms(durationMs: number): string {
  const totalSeconds = Math.floor(Math.max(0, durationMs) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function getSlaAdaptiveColor(session: SlaSessionInfo): 'Good' | 'Accent' | 'Warning' | 'Attention' {
  if (session.isOverdue || session.sessionNumber >= 7) return 'Attention'; // Red
  if (session.sessionNumber <= 2) return 'Good'; // Green (0-8h)
  if (session.sessionNumber === 3) return 'Accent'; // Blue (8-12h)
  return 'Warning'; // Amber/Orange (12-24h)
}

async function postTeamsCard(
  webhookUrl: string,
  payload: ReturnType<typeof buildAdaptiveCardPayload>,
  contextLabel = '',
): Promise<{ ok: boolean; note: string }> {
  const trimmed = webhookUrl.trim();
  if (!trimmed) {
    console.log('[Teams Webhook] Status:', `Skipped ${contextLabel} — empty webhook URL`);
    return { ok: false, note: 'Webhook URL is empty.' };
  }
  const check = validateTeamsWebhookUrl(trimmed);
  if (!check.valid) {
    console.log('[Teams Webhook] Status:', `Skipped ${contextLabel} — ${check.error}`);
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
      console.error(
        '[Teams Webhook] Status:',
        `Failed (HTTP ${response.status}) — ${contextLabel}`,
      );
      return {
        ok: false,
        note: `Teams endpoint returned HTTP ${response.status}.`,
      };
    }
    console.log(
      '[Teams Webhook] Status:',
      `Sent (HTTP ${response.status}) — ${contextLabel}`,
    );
    return {
      ok: true,
      note: 'Adaptive Card delivered to Microsoft Teams.',
    };
  } catch (err) {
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
      console.log(
        '[Teams Webhook] Status:',
        `Sent (no-cors opaque response) — ${contextLabel}`,
      );
      return {
        ok: true,
        note: 'Webhook POST dispatched (browser CORS prevented reading response status).',
      };
    } catch (fallbackErr) {
      console.error(
        '[Teams Webhook] Status:',
        `Failed (${fallbackErr instanceof Error ? fallbackErr.message : String(err)}) — ${contextLabel}`,
      );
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

  return postTeamsCard(webhookUrl, card, `Test:${channel.key}`);
}

const MAX_ADAPTIVE_CARD_ITEMS = 10;

function resolveItemAssignedPics(item: RfqItem, users: AppUser[]): {
  matchedUsers: AppUser[];
  isBroadcastPool: boolean;
} {
  const userMap = new Map(users.map((u) => [u.id, u]));
  const matchedUsers: AppUser[] = [];
  const seenIds = new Set<string>();

  const candidateIds = new Set<string>();
  if (
    item.assignedPicId &&
    item.assignedPicId !== 'BROADCAST' &&
    item.assignedPicId !== 'POOL' &&
    item.assignedPicId !== 'Unassigned'
  ) {
    candidateIds.add(item.assignedPicId);
  }
  for (const id of item.assignedPicIds ?? []) {
    if (id && id !== 'BROADCAST' && id !== 'POOL' && id !== 'Unassigned') {
      candidateIds.add(id);
    }
  }

  for (const id of candidateIds) {
    const user = userMap.get(id);
    if (user && !seenIds.has(user.id)) {
      seenIds.add(user.id);
      matchedUsers.push(user);
    }
  }

  const isBroadcastPool = matchedUsers.length === 0;
  return { matchedUsers, isBroadcastPool };
}

export type TeamsNotificationPayload =
  | {
      event: 'RFQ_CREATED';
      webhooks: TeamsWebhookSettings;
      rfq: RFQ;
      users: AppUser[];
      categoryConfigs: ProductCategoryConfig[];
    }
  | {
      event: 'RFQ_EDITED';
      webhooks: TeamsWebhookSettings;
      rfq: RFQ;
      users: AppUser[];
      categoryConfigs: ProductCategoryConfig[];
    }
  | {
      event: 'RFQ_ACCEPTED';
      webhooks: TeamsWebhookSettings;
      rfq: RFQ;
      users: AppUser[];
      acceptedByUser: AppUser;
      acceptedAtIso: string;
    };

export async function sendTeamsNotification(
  payload: TeamsNotificationPayload,
): Promise<void> {
  try {
    const effectiveWebhooks = await ensureEffectiveWebhooks(payload.webhooks);

    if (payload.event === 'RFQ_CREATED' || payload.event === 'RFQ_EDITED') {
      const isEdit = payload.event === 'RFQ_EDITED';
      const { rfq, users, categoryConfigs } = payload;

      // Group items by resolved target webhook URL so we send ONE consolidated card per target channel
      const channelBuckets = new Map<string, RfqItem[]>();
      const missingChannels = new Set<string>();

      if (rfq.items.length === 0) {
        const fallbackUrl = getAnyConfiguredWebhook(effectiveWebhooks);
        if (fallbackUrl) {
          channelBuckets.set(fallbackUrl, []);
        }
      } else {
        for (const item of rfq.items) {
          const group = getProductGroupForCategory(item.category, categoryConfigs);
          const { url: targetUrl, channelKey } = resolveWebhookForProductGroup(
            group,
            effectiveWebhooks,
          );
          if (!targetUrl) {
            missingChannels.add(
              channelKey ? `${channelKey} (${group})` : String(group || 'Unknown'),
            );
            continue;
          }
          const existing = channelBuckets.get(targetUrl) ?? [];
          existing.push(item);
          channelBuckets.set(targetUrl, existing);
        }
      }

      if (missingChannels.size > 0 && channelBuckets.size > 0) {
        console.log(
          '[Teams Webhook] Status:',
          `Skipped partial ${payload.event} (${rfq.rfqNumber}) — missing webhook URL in system_settings for: ${Array.from(missingChannels).join(', ')}`,
        );
      }

      if (channelBuckets.size === 0) {
        console.log(
          '[Teams Webhook] Status:',
          `Skipped ${payload.event} (${rfq.rfqNumber}) — no webhook URL configured in system_settings${
            missingChannels.size > 0 ? ` (${Array.from(missingChannels).join(', ')})` : ''
          }`,
        );
        return;
      }

      for (const [targetUrl, channelItems] of channelBuckets.entries()) {
        const uniquePicsMap = new Map<string, AppUser>();
        let hasBroadcastPoolItem = false;

        for (const item of channelItems) {
          const { matchedUsers, isBroadcastPool } = resolveItemAssignedPics(item, users);
          if (isBroadcastPool) {
            hasBroadcastPoolItem = true;
          }
          for (const pic of matchedUsers) {
            uniquePicsMap.set(pic.id, pic);
          }
        }

        const uniquePics = Array.from(uniquePicsMap.values());
        const mentionRecipients: TeamsMentionRecipient[] = uniquePics
          .filter((u) => Boolean(u.name?.trim()) && Boolean(u.email?.trim()) && u.email.includes('@'))
          .map((u) => ({ name: u.name.trim(), email: u.email.trim() }));

        const mentionParts: string[] = [];
        for (const pic of uniquePics) {
          if (pic.email?.trim() && pic.email.includes('@')) {
            mentionParts.push(`<at>${pic.name.trim()}</at>`);
          } else if (pic.name?.trim()) {
            mentionParts.push(pic.name.trim());
          }
        }
        if (hasBroadcastPoolItem || mentionParts.length === 0) {
          mentionParts.push('All Product PICs (Broadcast Pool)');
        }

        const recipientText = `Attention: ${mentionParts.join(', ')}`;
        const categoriesList =
          Array.from(new Set(channelItems.map((i) => i.category))).join(', ') || '-';

        // Cap displayed line items to the first 10 items to stay well below Teams' 28 KB limit
        const displayedItems = channelItems.slice(0, MAX_ADAPTIVE_CARD_ITEMS);
        const remainingItemsCount = channelItems.length - displayedItems.length;
        const itemLines = displayedItems.map(
          (item, idx) =>
            `${idx + 1}. **${item.title}** (${item.category}) — Qty: ${item.quantity}`,
        );
        if (remainingItemsCount > 0) {
          itemLines.push(`+ ${remainingItemsCount} more items — view full list in portal`);
        }

        const card = buildAdaptiveCardPayload({
          badge: isEdit
            ? 'BFBPerjuangan · RFQ Updated (24h Window)'
            : rfq.parentRfqId
            ? 'BFBPerjuangan · Repeat Order RFQ Created (24h SLA Active)'
            : 'BFBPerjuangan · New Incoming RFQ (24h SLA Active)',
          accentColor: 'Accent',
          title: `${rfq.rfqNumber} — ${rfq.title}`,
          subtitle: isEdit
            ? `Updated by ${rfq.salesName} (${rfq.salesSector} Sector)`
            : `Submitted by ${rfq.salesName} (${rfq.salesSector} Sector)`,
          mentionText: recipientText,
          facts: [
            { title: 'Customer', value: rfq.customerName },
            {
              title: 'Terms of Payment',
              value: `TOP ${rfq.topDays !== null && rfq.topDays !== undefined ? Number(rfq.topDays) : 0} Days`,
            },
            { title: 'Sales Sector', value: rfq.salesSector },
            { title: 'Categories', value: categoriesList },
            { title: 'Total Line Items', value: `${channelItems.length} item(s)` },
            { title: 'RFQ Status', value: rfq.status },
          ],
          detailSectionTitle:
            channelItems.length > 0 ? `Requested Items (${channelItems.length})` : undefined,
          detailSectionBody: itemLines.length > 0 ? itemLines.join('\n\n') : undefined,
          mentions: mentionRecipients,
          actionUrl: buildRfqDeepLinkUrl(rfq),
          actionTitle: 'Open RFQ',
        });

        await postTeamsCard(
          targetUrl,
          card,
          `${payload.event}:${rfq.rfqNumber}`,
        );
      }
      return;
    }

    if (payload.event === 'RFQ_ACCEPTED') {
      const { rfq, users, acceptedByUser, acceptedAtIso } = payload;
      const targetUrl = resolveWebhookForSales(effectiveWebhooks);
      if (!targetUrl) {
        console.log(
          '[Teams Webhook] Status:',
          `Skipped RFQ_ACCEPTED (${rfq.rfqNumber}) — no webhook URL configured in system_settings`,
        );
        return;
      }

      const salesOwner =
        users.find((u) => u.id === rfq.salesId) ??
        users.find(
          (u) =>
            Boolean(rfq.salesEmail) &&
            u.email.toLowerCase() === rfq.salesEmail.toLowerCase(),
        );

      const salesName = (salesOwner?.name || rfq.salesName || 'Sales Owner').trim();
      const salesEmail = (salesOwner?.email || rfq.salesEmail || '').trim();
      const hasValidSalesEmail = Boolean(salesName && salesEmail && salesEmail.includes('@'));

      const mentionRecipients: TeamsMentionRecipient[] = hasValidSalesEmail
        ? [{ name: salesName, email: salesEmail }]
        : [];
      const mentionText = hasValidSalesEmail
        ? `Sales Owner: <at>${salesName}</at>`
        : `Sales Owner: ${salesName}`;

      const acceptedMs = new Date(acceptedAtIso).getTime();
      const slaInfo = getSlaSessionInfo(
        rfq.createdAt,
        acceptedAtIso,
        Number.isNaN(acceptedMs) ? Date.now() : acceptedMs,
      );
      const slaColor = getSlaAdaptiveColor(slaInfo);
      const durationClock = slaInfo.isOverdue
        ? `Overdue +${formatClockHms(slaInfo.overdueMs)}`
        : `Remaining ${formatClockHms(slaInfo.remainingMs)}`;
      const slaSessionSummary = `${slaInfo.label} · ${durationClock}`;
      const acceptedTimestampDisplay = formatSlaTimestamp(acceptedAtIso, true);

      const card = buildAdaptiveCardPayload({
        badge: 'BFBPerjuangan · RFQ Accepted by Product PIC',
        accentColor: slaColor,
        title: `${rfq.rfqNumber} — ${rfq.customerName}`,
        subtitle: rfq.title,
        mentionText,
        highlightText: `24h SLA Session Status: ${slaSessionSummary}`,
        highlightColor: slaColor,
        facts: [
          { title: 'RFQ Number', value: rfq.rfqNumber },
          { title: 'Customer Name', value: rfq.customerName },
          { title: 'Accepted By', value: acceptedByUser.name },
          { title: 'Accepted Timestamp', value: acceptedTimestampDisplay },
          { title: '24h SLA Session', value: slaSessionSummary },
        ],
        summaryText:
          'The 24-hour acceptance SLA clock is now frozen. Product PIC is preparing COGS pricing.',
        mentions: mentionRecipients,
        actionUrl: buildRfqDeepLinkUrl(rfq),
        actionTitle: 'Open RFQ',
      });

      await postTeamsCard(targetUrl, card, `RFQ_ACCEPTED:${rfq.rfqNumber}`);
    }
  } catch (err) {
    console.log(
      '[Teams Webhook] Status:',
      'ERROR in sendTeamsNotification',
      err instanceof Error ? err.message : err,
    );
  }
}

// 1. New or Edited RFQ -> HICE & General Industrial channels (with automatic fallback)
export async function notifyTeamsRfqSubmittedOrEdited(params: {
  webhooks: TeamsWebhookSettings;
  rfq: RFQ;
  users?: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  isEdit: boolean;
}): Promise<void> {
  await sendTeamsNotification({
    event: params.isEdit ? 'RFQ_EDITED' : 'RFQ_CREATED',
    webhooks: params.webhooks,
    rfq: params.rfq,
    users: params.users ?? [],
    categoryConfigs: params.categoryConfigs,
  });
}

// 2. Product PIC marks item Priced -> Sales channel (with fallback)
export async function notifyTeamsProductPriced(params: {
  webhooks: TeamsWebhookSettings;
  rfq: RFQ;
  picName: string;
}): Promise<void> {
  try {
    const effectiveWebhooks = await ensureEffectiveWebhooks(params.webhooks);
    const targetUrl = resolveWebhookForSales(effectiveWebhooks);
    if (!targetUrl) return;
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
      actionUrl: buildRfqDeepLinkUrl(params.rfq),
      actionTitle: 'Open RFQ',
    });

    await postTeamsCard(targetUrl, card, `PRODUCT_PRICED:${params.rfq.rfqNumber}`);
  } catch {
    // Non-blocking
  }
}

// 3. Sales requests quotation (Waiting Sales Admin) -> Sales Admin channel (with fallback)
export async function notifyTeamsQuotationRequested(params: {
  webhooks: TeamsWebhookSettings;
  rfq: RFQ;
  quotationNumber: string;
  itemCount: number;
  assignmentMode: 'DIRECT' | 'BROADCAST';
  assignedAdminName?: string;
}): Promise<void> {
  try {
    const effectiveWebhooks = await ensureEffectiveWebhooks(params.webhooks);
    const targetUrl =
      effectiveWebhooks.webhook_sales_admin.trim() ||
      getAnyConfiguredWebhook(effectiveWebhooks);
    if (!targetUrl) return;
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
      actionUrl: buildRfqDeepLinkUrl(params.rfq),
      actionTitle: 'Open RFQ',
    });

    await postTeamsCard(targetUrl, card, `QUOTATION_REQUESTED:${params.quotationNumber}`);
  } catch {
    // Non-blocking
  }
}

// 4. Sales Admin generates PDF Quotation -> Sales channel (with fallback)
export async function notifyTeamsQuotationPublished(params: {
  webhooks: TeamsWebhookSettings;
  rfq: RFQ;
  batch: QuotationBatch;
}): Promise<void> {
  try {
    const effectiveWebhooks = await ensureEffectiveWebhooks(params.webhooks);
    const targetUrl = resolveWebhookForSales(effectiveWebhooks);
    if (!targetUrl) return;
    const rawPpn = Number(params.batch.ppn_rate ?? params.batch.ppnRate ?? 0);
    const ppnRate = params.batch.includeTaxPpn ? (rawPpn > 0 ? rawPpn : 11) : 0;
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
      actionUrl: buildRfqDeepLinkUrl(params.rfq),
      actionTitle: 'Open RFQ',
    });

    await postTeamsCard(targetUrl, card, `QUOTATION_PUBLISHED:${params.batch.quotationNumber}`);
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
    const effectiveWebhooks = await ensureEffectiveWebhooks(params.webhooks);
    const latestBatch = params.rfq.quotations[params.rfq.quotations.length - 1];
    const valueLabel = latestBatch
      ? formatIdr(latestBatch.grand_total_incl_ppn ?? latestBatch.totalIdr)
      : formatIdr(
          params.rfq.items.reduce(
            (sum, i) => sum + (i.sellingPriceIdr || i.cogsIdr || 0) * i.quantity,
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
      actionUrl: buildRfqDeepLinkUrl(params.rfq),
      actionTitle: 'Open RFQ',
    });

    const targets = new Set<string>();
    if (effectiveWebhooks.webhook_global.trim()) {
      targets.add(effectiveWebhooks.webhook_global.trim());
    }
    if (effectiveWebhooks.webhook_sales.trim()) {
      targets.add(effectiveWebhooks.webhook_sales.trim());
    }
    if (targets.size === 0) {
      const fallback = getAnyConfiguredWebhook(effectiveWebhooks);
      if (fallback) targets.add(fallback);
    }

    for (const url of targets) {
      await postTeamsCard(url, card, `OUTCOME_CLOSED:${params.rfq.rfqNumber}`);
    }
  } catch {
    // Non-blocking
  }
}

// 6. Sales modifies Quantity or Target COGS during negotiation -> Product PIC channel(s)
export async function notifyTeamsReNegotiation(params: {
  webhooks: TeamsWebhookSettings;
  rfq: RFQ;
  changedItems: RfqItem[];
  users: AppUser[];
  categoryConfigs: ProductCategoryConfig[];
  round: number;
  note?: string;
}): Promise<void> {
  try {
    const effectiveWebhooks = await ensureEffectiveWebhooks(params.webhooks);
    const channelBuckets = new Map<string, RfqItem[]>();

    for (const item of params.changedItems) {
      const group = getProductGroupForCategory(item.category, params.categoryConfigs);
      const { url: targetUrl } = resolveWebhookForProductGroup(group, effectiveWebhooks);
      if (!targetUrl) continue;
      const list = channelBuckets.get(targetUrl) ?? [];
      list.push(item);
      channelBuckets.set(targetUrl, list);
    }

    for (const [targetUrl, items] of channelBuckets.entries()) {
      const uniquePicsMap = new Map<string, AppUser>();
      for (const item of items) {
        const { matchedUsers } = resolveItemAssignedPics(item, params.users);
        for (const u of matchedUsers) uniquePicsMap.set(u.id, u);
      }
      const uniquePics = Array.from(uniquePicsMap.values());
      const mentionRecipients: TeamsMentionRecipient[] = uniquePics
        .filter((u) => Boolean(u.name?.trim()) && Boolean(u.email?.trim()) && u.email.includes('@'))
        .map((u) => ({ name: u.name.trim(), email: u.email.trim() }));
      const mentionText =
        mentionRecipients.length > 0
          ? `Attention: ${mentionRecipients.map((m) => `<at>${m.name}</at>`).join(', ')}`
          : 'Attention: Assigned Product PIC';

      const detailLines = items.slice(0, MAX_ADAPTIVE_CARD_ITEMS).map((item, idx) => {
        const qtyDiff =
          item.previousQuantity != null && item.previousQuantity !== item.quantity
            ? `Qty: ${item.previousQuantity} -> ${item.quantity}`
            : `Qty: ${item.quantity}`;
        const cogsDiff =
          item.previousCogsIdr != null && item.previousCogsIdr !== item.cogsIdr
            ? `Target COGS: ${formatIdr(item.previousCogsIdr)} -> ${formatIdr(item.cogsIdr)}`
            : `Current COGS: ${formatIdr(item.cogsIdr)}`;
        return `${idx + 1}. **${item.title}** (${item.category}) — ${qtyDiff} | ${cogsDiff}`;
      });

      const card = buildAdaptiveCardPayload({
        badge: `BFBPerjuangan · Re-Negotiation Round #${params.round}`,
        accentColor: 'Warning',
        title: `${params.rfq.rfqNumber} — Product Re-Review Required`,
        subtitle: `${params.rfq.customerName} · Sales: ${params.rfq.salesName}`,
        mentionText,
        highlightText:
          'Sales updated Quantity or Target COGS during negotiation. Please verify & confirm supplier pricing.',
        highlightColor: 'Warning',
        facts: [
          { title: 'Customer', value: params.rfq.customerName },
          {
            title: 'Terms of Payment',
            value: `TOP ${
              params.rfq.topDays !== null && params.rfq.topDays !== undefined
                ? Number(params.rfq.topDays)
                : 0
            } Days`,
          },
          { title: 'Round', value: `Round #${params.round}` },
          { title: 'Items Affected', value: `${items.length} item(s)` },
          { title: 'Sales Note', value: params.note || '-' },
        ],
        detailSectionTitle: 'Re-Negotiated Items',
        detailSectionBody: detailLines.join('\n\n'),
        mentions: mentionRecipients,
        actionUrl: buildRfqDeepLinkUrl(params.rfq),
        actionTitle: 'Open RFQ',
      });

      await postTeamsCard(targetUrl, card, `RENEGOTIATION:${params.rfq.rfqNumber}`);
    }
  } catch {
    // Non-blocking
  }
}
