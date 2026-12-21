/**
 * The stdio server's prompts, through a real MCP client over stdio.
 *
 * Prompts need no API call, so a placeholder key is enough: nothing here
 * reaches the network.
 */

import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root: string = join(dirname(fileURLToPath(import.meta.url)), "..");

async function connect(env: Record<string, string> = {}): Promise<Client> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", join(root, "src", "server.ts")],
    cwd: root,
    env: { PATH: process.env.PATH ?? "", INVOICEPDFS_API_KEY: "inv_test_placeholder", ...env },
    stderr: "ignore",
  });
  const client = new Client({ name: "prompts-test", version: "0" });
  await client.connect(transport);
  return client;
}

test("prompts/list and prompts/get over stdio", async () => {
  const client: Client = await connect();
  try {
    assert.ok(client.getServerCapabilities()?.prompts);
    const listed = await client.listPrompts();
    assert.deepEqual(
      listed.prompts.map((p) => p.name),
      ["invoice_from_receipt", "quote_with_discount", "check_einvoice", "monthly_recurring_invoice"],
    );
    const got = await client.getPrompt({
      name: "check_einvoice",
      arguments: { document: "the invoice", profile: "xrechnung_ubl" },
    });
    assert.equal(got.messages.length, 1);
    assert.equal(got.messages[0].role, "user");
    const content = got.messages[0].content as { type: string; text: string };
    assert.ok(content.text.includes("Ruleset: xrechnung_ubl"));
    await assert.rejects(
      client.getPrompt({ name: "quote_with_discount", arguments: { items: "x", discount: "5%" } }),
      /needs 'customer'/,
    );
  } finally {
    await client.close();
  }
});

test("a read-only server offers only the prompt that changes nothing", async () => {
  const client: Client = await connect({ INVOICEPDFS_READ_ONLY: "1" });
  try {
    const listed = await client.listPrompts();
    assert.deepEqual(listed.prompts.map((p) => p.name), ["check_einvoice"]);
  } finally {
    await client.close();
  }
});
