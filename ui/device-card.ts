/**
 * Iframe bridge + renderer for the Datto BCDR device card (MCP Apps, SEP-1865).
 *
 * Runs inside the host's sandboxed iframe. Uses the official MCP Apps client
 * (`App`) to receive the tool result from the host. The card is read-only —
 * it renders the appliance's backup status and exposes no write actions.
 *
 * The server attaches a normalized `_card` payload to datto_bcdr_get_device
 * results (see src/device-card.ts) so this renderer never needs to interpret
 * raw device objects itself.
 *
 * Rendering uses DOM construction (no innerHTML) — hostnames and client
 * company names are untrusted vendor data, so text only ever lands in text
 * nodes.
 *
 * White-label: the card is neutral by default and applies an injected
 * `window.__BRAND__` override (set by the MCP server via MCP_BRAND_* env
 * vars or, eventually, the gateway per-org) so the same card can render in
 * any customer's brand. No injection = neutral card with no brand identity.
 */
import { App } from "@modelcontextprotocol/ext-apps";

interface Brand {
  name?: string;
  logoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  bg?: string;
  text?: string;
}
declare global {
  interface Window {
    __BRAND__?: Brand;
  }
}

/** Mirror of DeviceCard in src/device-card.ts — keep in sync. */
interface DeviceCard {
  serialNumber: string;
  title: string;
  model?: string;
  client?: string;
  internalIp?: string;
  lastSeen?: string;
  registered?: string;
  uptime?: string;
  servicePlan?: string;
  serviceUntil?: string;
  warrantyExpires?: string;
  localStorage?: string;
  localStoragePercent?: number;
  offsiteStorage?: string;
  alertCount?: number;
  activeTickets?: number;
  agentCount?: number;
  agents?: Array<{ name: string; os?: string }>;
  portalUrl?: string;
}

/** Local storage at or above this percentage gets a warning badge. */
const STORAGE_WARN_PERCENT = 85;

function fmtDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function isPast(iso: string | undefined): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t < Date.now();
}

const brand: Brand = window.__BRAND__ ?? {};

// Apply any injected brand overrides onto the CSS custom properties.
function applyBrand(): void {
  const root = document.documentElement.style;
  if (brand.primaryColor) root.setProperty("--brand-primary", brand.primaryColor);
  if (brand.accentColor) root.setProperty("--brand-accent", brand.accentColor);
  if (brand.bg) root.setProperty("--brand-bg", brand.bg);
  if (brand.text) root.setProperty("--brand-text", brand.text);
}

const app = new App({ name: "Datto BCDR Device Card", version: "1.0.0" });

/** Create an element with a class and (safe, text-node) children. */
function el(
  tag: string,
  className = "",
  ...children: Array<Node | string | null>
): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const child of children) {
    if (child == null) continue;
    node.append(child); // strings become text nodes — never parsed as HTML
  }
  return node;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function field(label: string, value: string | undefined, withDot = false): HTMLElement | null {
  if (!value) return null;
  const valueEl = el("div", withDot ? "field__value seen" : "field__value");
  if (withDot) valueEl.append(el("span", "dot"));
  valueEl.append(value);
  return el("div", "field", el("div", "field__label", label), valueEl);
}

function badge(text: string | undefined, cls: string): HTMLElement | null {
  return text ? el("span", `badge ${cls}`, text) : null;
}

function render(d: DeviceCard): void {
  // Brand identity only renders when a brand was injected — the neutral
  // default card carries no identity at all.
  const brandId = el("span", "brandid");
  if (brand.logoUrl) {
    const logo = document.createElement("img");
    logo.src = brand.logoUrl;
    logo.alt = brand.name ?? "";
    logo.style.display = "inline-block";
    brandId.append(logo);
  }
  if (brand.name) brandId.append(el("span", "brand", brand.name));

  const warrantyExpired = isPast(d.warrantyExpires);
  const storageHigh =
    typeof d.localStoragePercent === "number" && d.localStoragePercent >= STORAGE_WARN_PERCENT;
  const storageText =
    d.localStorage &&
    (typeof d.localStoragePercent === "number"
      ? `${d.localStorage} (${d.localStoragePercent}%)`
      : d.localStorage);

  let agentsSection: HTMLElement | null = null;
  if (d.agents && d.agents.length > 0) {
    const total = d.agentCount ?? d.agents.length;
    const heading =
      total > d.agents.length
        ? `Protected systems (${d.agents.length} of ${total})`
        : `Protected systems (${total})`;
    agentsSection = el(
      "div",
      "agents",
      el("div", "field__label", heading),
      el(
        "ul",
        "agents__list",
        ...d.agents.map((a) =>
          el("li", "", el("span", "agent__name", a.name), a.os ? el("span", "agent__os", a.os) : null),
        ),
      ),
    );
  }

  let actions: HTMLElement | null = null;
  if (d.portalUrl) {
    const url = d.portalUrl;
    const link = el("button", "btn btn--link", "Open in Datto portal") as HTMLButtonElement;
    const copy = el("button", "btn btn--copy", "Copy link") as HTMLButtonElement;
    // The address is always shown: hosts open links in their embedded browser,
    // which managed-device policies may block, so the URL itself is the useful part.
    const urlText = el("div", "linkurl", url);
    link.addEventListener("click", async () => {
      try {
        await app.openLink({ url });
      } catch {
        // The address is already visible to copy.
      }
    });
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(url);
        copy.textContent = "Copied";
      } catch {
        // The sandbox may block the clipboard: select the text for Ctrl+C.
        const range = document.createRange();
        range.selectNodeContents(urlText);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        copy.textContent = "Press Ctrl+C";
      }
      setTimeout(() => {
        copy.textContent = "Copy link";
      }, 2000);
    });
    actions = el("div", "actions", el("div", "actions__row", link, copy), urlText);
  }

  const body = el(
    "div",
    "card__body",
    el(
      "div",
      "brandrow",
      brandId,
      el("span", "deviceid", `${d.serialNumber} · Datto BCDR`),
    ),
    el("h1", "", d.title),
    el(
      "div",
      "badges",
      badge(d.model, "badge--model"),
      badge(d.uptime && `Up ${d.uptime}`, "badge--up"),
      badge(warrantyExpired ? "Warranty expired" : undefined, "badge--warn"),
      badge(storageHigh ? `Storage ${d.localStoragePercent}% full` : undefined, "badge--warn"),
      badge(d.alertCount ? `${d.alertCount} alert${d.alertCount === 1 ? "" : "s"}` : undefined, "badge--warn"),
    ),
    el(
      "div",
      "grid",
      field("Client", d.client),
      field("Internal IP", d.internalIp),
      field("Last seen", d.lastSeen && fmtDate(d.lastSeen), true),
      field("Registered", d.registered && fmtDay(d.registered)),
      field("Local storage", storageText),
      field("Offsite storage", d.offsiteStorage),
      field("Service plan", d.servicePlan),
      field("Service until", d.serviceUntil && fmtDay(d.serviceUntil)),
      field(warrantyExpired ? "Warranty expired" : "Warranty until", d.warrantyExpires && fmtDay(d.warrantyExpires)),
      field("Alerts", d.alertCount === undefined ? undefined : String(d.alertCount)),
      field("Active tickets", d.activeTickets === undefined ? undefined : String(d.activeTickets)),
    ),
    agentsSection,
    actions,
  );

  const root = document.getElementById("root")!;
  root.replaceChildren(el("div", "card", el("div", "card__bar"), body));
}

// datto-bcdr-mcp returns the device JSON directly, with the normalized card
// attached as a top-level _card field.
function extractCard(obj: unknown): DeviceCard | null {
  const card = (obj as { _card?: DeviceCard })?._card;
  return card && typeof card.serialNumber === "string" && card.title ? card : null;
}

applyBrand();

// Must be set before connect() so the initial tool-result isn't missed.
app.ontoolresult = (result: { content?: Array<{ type: string; text?: string }> }) => {
  const payload = (result.content ?? []).find((c) => c.type === "text");
  if (!payload?.text) return;
  try {
    const card = extractCard(JSON.parse(payload.text));
    if (card) render(card);
  } catch {
    /* ignore malformed payloads */
  }
};

app.connect();
