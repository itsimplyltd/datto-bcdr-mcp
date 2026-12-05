/**
 * CARD_MODEL_NOTE is server-authored, so it must never land inside the
 * untrusted-content wrapper — even if datto_bcdr_get_device is later added
 * to UNTRUSTED_CONTENT_TOOLS. This file mocks the wrapper to mark every tool
 * and checks the note is appended after wrapping, unchanged.
 */

import { describe, it, expect, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../src/mcp-server.js";
import { CARD_MODEL_NOTE } from "../src/device-card.js";

const mockDevicesGet = vi.fn();

vi.mock("../src/datto-api.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/datto-api.js")>();
  return {
    ...actual,
    DattoBcdrClient: class {
      getDevice = mockDevicesGet;
    },
  };
});

vi.mock("../src/utils/untrusted-content.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/utils/untrusted-content.js")>();
  return {
    ...actual,
    wrapUntrustedContent: (_name: string, text: string) => `<wrapped>${text}</wrapped>`,
  };
});

async function callGetDevice(device: unknown) {
  mockDevicesGet.mockResolvedValue(device);
  const server = createMcpServer({ publicKey: "public-key", privateKey: "private-key" });
  const client = new Client({ name: "test-host", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return (await client.callTool({
    name: "datto_bcdr_get_device",
    arguments: { serialNumber: "D0000000001" },
  })) as { isError?: boolean; content: Array<{ type: string; text?: string }> };
}

describe("card display note and untrusted wrapping", () => {
  it("wraps the payload and appends the note unwrapped, last", async () => {
    const result = await callGetDevice({ serialNumber: "D0000000001", name: "TEST-APPLIANCE" });
    expect(result.isError).toBeFalsy();
    expect(result.content).toHaveLength(2);
    expect(result.content[0]?.text).toMatch(/^<wrapped>[\s\S]*<\/wrapped>$/);
    expect(result.content[1]).toEqual({ type: "text", text: CARD_MODEL_NOTE });
  });

  it("adds no note when no card was built", async () => {
    const result = await callGetDevice({ name: "no-serial" });
    expect(result.content).toHaveLength(1);
    expect(result.content[0]?.text).toMatch(/^<wrapped>/);
  });
});
