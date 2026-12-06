/**
 * Device-card payload builder for the MCP Apps (SEP-1865) UI surface.
 *
 * datto_bcdr_get_device results get a normalized `_card` object attached
 * (see mcp-server.ts) that the ui:// device card renders from. The card is
 * progressive enhancement: normalization is best-effort, and a null return
 * simply means the host renders no card while the JSON payload is unchanged.
 */

import type { BcdrDevice } from "./datto-api.js";

export const DEVICE_CARD_RESOURCE_URI = "ui://datto-bcdr/device-card.html";

/** MCP Apps resource MIME (RESOURCE_MIME_TYPE in @modelcontextprotocol/ext-apps). */
export const MCP_APP_RESOURCE_MIME = "text/html;profile=mcp-app";

/**
 * Tool `_meta` advertising the card. Carries both the canonical flat key
 * (RESOURCE_URI_META_KEY in ext-apps) and the nested form ext-apps'
 * registerAppTool emits, so any MCP Apps host revision finds it.
 */
export const DEVICE_CARD_META = {
  "ui/resourceUri": DEVICE_CARD_RESOURCE_URI,
  ui: { resourceUri: DEVICE_CARD_RESOURCE_URI },
} as const;

/**
 * Second text item on a datto_bcdr_get_device result when a card was attached.
 * Hosts that render the card show it to the user; this tells the model not to
 * restate the same fields. Server-authored, so it is never untrusted-wrapped.
 */
export const CARD_MODEL_NOTE =
  "Display note: in clients that support MCP Apps cards, this result is also shown to the user as an interactive card with the fields above. If the card is shown, do not restate its fields or put them in a table. Reply with a short summary of what needs attention and anything the card does not make obvious. If the user asks for the details, give them.";

const CARD_LINK_NOTE =
  " Also give the user the link below as a markdown link in your reply, using the device name from the result as the link text.";

/**
 * The server-authored note. With a link, the note gains a `Link: <url>` line.
 * The link must come from safePortalLink, which rebuilds it from validated
 * parts, because this text sits OUTSIDE the untrusted-content wrapper.
 */
export function cardModelNote(link?: string): string {
  return link ? `${CARD_MODEL_NOTE}${CARD_LINK_NOTE}\nLink: ${link}` : CARD_MODEL_NOTE;
}

/** Mirror of DeviceCard in ui/device-card.ts — keep in sync. */
export interface DeviceCard {
  serialNumber: string;
  /** Display heading: device name, falling back to hostname, model, then serial. */
  title: string;
  model?: string;
  client?: string;
  internalIp?: string;
  /** ISO 8601 — the card formats it locale-aware. */
  lastSeen?: string;
  /** ISO 8601 — the card formats it locale-aware. */
  registered?: string;
  /** Humanized, e.g. "12d 4h". */
  uptime?: string;
  servicePlan?: string;
  /** ISO 8601 end of the current service period. */
  serviceUntil?: string;
  /** ISO 8601 warranty expiry. The card compares it to the viewer's clock. */
  warrantyExpires?: string;
  /** e.g. "1.5 TB used · 234 GB free". */
  localStorage?: string;
  /** 0–100, used / (used + free). */
  localStoragePercent?: number;
  /** e.g. "0 B". Present only when the API reports it. */
  offsiteStorage?: string;
  alertCount?: number;
  activeTickets?: number;
  agentCount?: number;
  /** Protected systems, capped at CARD_AGENT_MAX. */
  agents?: Array<{ name: string; os?: string }>;
}

/** Brand overrides injected into the card as `window.__BRAND__`. */
export interface CardBrand {
  name?: string;
  logoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  bg?: string;
  text?: string;
}

/** The comment marker in ui/index.html that serve-time injection replaces. */
const BRAND_INJECT_MARKER = /<!-- BRAND_INJECT:[\s\S]*?-->/;

/**
 * Replace the card's BRAND_INJECT comment with a `window.__BRAND__` script.
 * The card ships neutral; this is the customization mechanism. An empty
 * brand returns the HTML unchanged. `<` is escaped so brand values can
 * never break out of the injected script tag.
 */
export function applyBrandInjection(html: string, brand: CardBrand): string {
  const entries = Object.entries(brand).filter(
    ([, value]) => typeof value === "string" && value !== ""
  );
  if (entries.length === 0) return html;
  const json = JSON.stringify(Object.fromEntries(entries)).replace(/</g, "\\u003c");
  return html.replace(BRAND_INJECT_MARKER, `<script>window.__BRAND__=${json}</script>`);
}

/**
 * Resolve brand overrides from MCP_BRAND_* environment variables. Returns
 * an empty brand (HTML served unchanged) when none are set, or on runtimes
 * without `process.env`.
 */
export function brandFromEnv(): CardBrand {
  if (typeof process === "undefined" || !process.env) return {};
  const env = process.env;
  const brand: CardBrand = {};
  if (env.MCP_BRAND_NAME) brand.name = env.MCP_BRAND_NAME;
  if (env.MCP_BRAND_LOGO_URL) brand.logoUrl = env.MCP_BRAND_LOGO_URL;
  if (env.MCP_BRAND_PRIMARY_COLOR) brand.primaryColor = env.MCP_BRAND_PRIMARY_COLOR;
  if (env.MCP_BRAND_ACCENT_COLOR) brand.accentColor = env.MCP_BRAND_ACCENT_COLOR;
  if (env.MCP_BRAND_BG) brand.bg = env.MCP_BRAND_BG;
  if (env.MCP_BRAND_TEXT) brand.text = env.MCP_BRAND_TEXT;
  return brand;
}

const CARD_AGENT_MAX = 20;
const CARD_TEXT_MAX = 120;

/**
 * Normalize a timestamp to ISO 8601. The live /bcdr/device API returns ISO
 * strings with an offset ("2026-12-05T21:42:21+13:00"); epoch seconds or
 * milliseconds are still accepted.
 */
function toIso(raw: unknown): string | undefined {
  if (typeof raw === "string" && raw.trim() !== "") {
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return undefined;
  const date = new Date(raw < 1e12 ? raw * 1000 : raw);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Humanize an uptime in seconds, e.g. 1050500 -> "12d 3h". */
function humanizeUptime(seconds: unknown): string | undefined {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return undefined;
  }
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

const UNIT_POWER: Record<string, number> = { B: 0, KB: 1, MB: 2, GB: 3, TB: 4, PB: 5 };

/**
 * Bytes from the live API's `{ units, size }` storage objects (units are
 * binary multiples, as the portal shows them). A bare number is read as bytes.
 */
function toBytes(raw: unknown): number | undefined {
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? raw : undefined;
  if (!raw || typeof raw !== "object") return undefined;
  const { units, size } = raw as { units?: unknown; size?: unknown };
  if (typeof size !== "number" || !Number.isFinite(size) || size < 0) return undefined;
  const power = typeof units === "string" ? UNIT_POWER[units.toUpperCase()] : undefined;
  if (power === undefined) return undefined;
  return size * 1024 ** power;
}

/** Format bytes with binary multiples, e.g. 1610612736 -> "1.5 GB". */
function formatBytes(bytes: number): string {
  const labels = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < labels.length - 1) {
    value /= 1024;
    i++;
  }
  const digits = i === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${labels[i]}`;
}

function text(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed === "" ? undefined : trimmed.slice(0, CARD_TEXT_MAX);
}

function count(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 ? raw : undefined;
}

/**
 * Normalize a BCDR appliance into the flat payload the ui:// device card
 * renders from. Field names follow the live /v2/bcdr/device response; the
 * older guessed names (hostname, epoch dates) stay as fallbacks.
 */
export function buildDeviceCard(
  device: Partial<BcdrDevice> | null | undefined
): DeviceCard | null {
  if (!device || typeof device.serialNumber !== "string" || device.serialNumber === "") {
    return null;
  }
  const d = device as Record<string, unknown>;

  const name = text(d.name) ?? text(d.hostname);
  const model = text(d.model);

  const card: DeviceCard = {
    serialNumber: device.serialNumber,
    title: name ?? model ?? device.serialNumber,
  };

  if (model) card.model = model;
  const client = text(d.clientCompanyName) ?? text(d.organizationName);
  if (client) card.client = client;
  const ip = text(d.internalIP);
  if (ip) card.internalIp = ip;
  const lastSeen = toIso(d.lastSeenDate);
  if (lastSeen) card.lastSeen = lastSeen;
  const registered = toIso(d.registrationDate);
  if (registered) card.registered = registered;
  const uptime = humanizeUptime(d.uptime);
  if (uptime) card.uptime = uptime;

  const plan = text(d.servicePlan);
  if (plan) card.servicePlan = plan;
  const serviceUntil = toIso(d.servicePeriod);
  if (serviceUntil) card.serviceUntil = serviceUntil;
  const warranty = toIso(d.warrantyExpire);
  if (warranty) card.warrantyExpires = warranty;

  const used = toBytes(d.localStorageUsed);
  const free = toBytes(d.localStorageAvailable);
  if (used !== undefined && free !== undefined) {
    card.localStorage = `${formatBytes(used)} used · ${formatBytes(free)} free`;
    if (used + free > 0) card.localStoragePercent = Math.round((used / (used + free)) * 100);
  } else if (used !== undefined) {
    card.localStorage = `${formatBytes(used)} used`;
  }
  const offsite = toBytes(d.offsiteStorageUsed);
  if (offsite !== undefined) card.offsiteStorage = formatBytes(offsite);

  const alerts = Array.isArray(d.alerts) ? d.alerts.length : count(d.alertCount);
  if (alerts !== undefined) card.alertCount = alerts;
  const tickets = count(d.activeTickets);
  if (tickets !== undefined) card.activeTickets = tickets;

  if (Array.isArray(d.agents)) {
    const agents: Array<{ name: string; os?: string }> = [];
    for (const raw of d.agents) {
      if (agents.length >= CARD_AGENT_MAX) break;
      const a = raw as { name?: unknown; os?: unknown } | null;
      const agentName = text(a?.name);
      if (!agentName) continue;
      const os = text(a?.os);
      agents.push(os ? { name: agentName, os } : { name: agentName });
    }
    if (agents.length > 0) card.agents = agents;
  }
  const agentCount = count(d.agentCount) ?? (Array.isArray(d.agents) ? d.agents.length : undefined);
  if (agentCount !== undefined) card.agentCount = agentCount;

  return card;
}

const CARD_URL_MAX_LENGTH = 300;
const SERIAL_PATTERN = /^[A-Za-z0-9]{6,40}$/;
const PORTAL_REMOTE_WEB =
  /^https:\/\/((?:[a-z0-9-]+\.)?dattobackup\.com)\/device\/([A-Za-z0-9]{6,40})\/remote-web$/;

/**
 * Build the model-visible portal link from the device's remoteWebUrl. Matches
 * the raw string (no URL parsing, which silently strips newlines and
 * normalises slashes) against exactly
 * https://<dattobackup.com host>/device/<serial>/remote-web, requires the
 * serial in the path to equal the device's own serialNumber (itself matching
 * ^[A-Za-z0-9]{6,40}$), and reconstructs the URL from the validated parts.
 * Anything else gives undefined and no link.
 */
export function safePortalLink(raw: unknown, serialNumber: unknown): string | undefined {
  if (typeof raw !== "string" || raw.length > CARD_URL_MAX_LENGTH) return undefined;
  if (typeof serialNumber !== "string" || !SERIAL_PATTERN.test(serialNumber)) return undefined;
  const m = PORTAL_REMOTE_WEB.exec(raw);
  if (!m || m[2] !== serialNumber) return undefined;
  return `https://${m[1]}/device/${serialNumber}/remote-web`;
}
