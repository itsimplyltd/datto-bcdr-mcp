/**
 * ui/device-card.ts touches `window` at module load, so the pure parsing the
 * browser bundle does lives in ui/parse-tool-text.ts and is tested here.
 * datto_bcdr_get_device text arrives wrapped as untrusted content; the card
 * comes from result _meta first, then from the wrapped JSON `_card` fallback.
 */
import { describe, it, expect } from "vitest";
import { cardFromResult, parseToolText } from "../ui/parse-tool-text.js";
import { wrapUntrustedContent } from "../src/utils/untrusted-content.js";

const card = { serialNumber: "D0000000001", title: "TEST-APPLIANCE" };
const wrapped = wrapUntrustedContent(
  "datto_bcdr_get_device",
  JSON.stringify({ serialNumber: "D0000000001", _card: card }),
);

describe("device card ui parsing", () => {
  it("round-trips wrapped text", () => {
    expect(wrapped.startsWith("<datto-bcdr-data>")).toBe(true);
    expect((parseToolText(wrapped) as { _card: unknown })._card).toEqual(card);
  });

  it("prefers _meta", () => {
    const meta = { serialNumber: "D0000000002", title: "FROM-META" };
    expect(cardFromResult({ _meta: { "itsl/card": meta }, content: [{ type: "text", text: wrapped }] })).toEqual(meta);
  });

  it("falls back to wrapped content[0] when _meta is absent or invalid", () => {
    expect(cardFromResult({ content: [{ type: "text", text: wrapped }] })).toEqual(card);
    expect(cardFromResult({ _meta: { "itsl/card": { nope: 1 } }, content: [{ type: "text", text: wrapped }] })).toEqual(card);
  });

  it("returns null for malformed payloads", () => {
    expect(cardFromResult({ content: [{ type: "text", text: "not json" }] })).toBeNull();
    expect(cardFromResult({})).toBeNull();
  });
});
