/**
 * Pure helpers for reading a tool result in the device card UI.
 *
 * Side-effect-free (no `window`/`document`) so vitest can import it under the
 * default node environment, unlike device-card.ts.
 *
 * datto_bcdr_get_device is an UNTRUSTED_CONTENT_TOOLS tool, so its text is
 * wrapped in a data boundary and a bare JSON.parse would throw. Strip it with
 * the server's own function rather than re-declaring the marker format here.
 */
import { stripUntrustedContentWrapper } from "../src/utils/untrusted-content.js";
import type { DeviceCard } from "../src/device-card.js";

export function parseToolText(text: string): unknown {
  return JSON.parse(stripUntrustedContentWrapper(text));
}

function validCard(card: unknown): DeviceCard | null {
  const c = card as Partial<DeviceCard> | null | undefined;
  return c && typeof c.serialNumber === "string" && c.title ? (c as DeviceCard) : null;
}

export interface ToolResultLike {
  content?: Array<{ type: string; text?: string }>;
  _meta?: Record<string, unknown>;
}

/**
 * Prefer the card in result `_meta["itsl/card"]`; otherwise fall back to the
 * `_card` field inside the (possibly wrapped) JSON text.
 */
export function cardFromResult(result: ToolResultLike): DeviceCard | null {
  const fromMeta = validCard(result._meta?.["itsl/card"]);
  if (fromMeta) return fromMeta;
  const payload = (result.content ?? []).find((c) => c.type === "text");
  if (!payload?.text) return null;
  try {
    return validCard((parseToolText(payload.text) as { _card?: unknown })?._card);
  } catch {
    return null;
  }
}
