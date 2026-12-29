/** The same rules as the hosted server's, held there by tests/test_mcp_templates.py. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { FULL_ROWS, shortTemplateList, templateNotes } from "../src/answers.ts";

const row = (i: number) => ({
  template_id: `tpl_${i}`,
  name: `T ${i}`,
  description: "Plain",
  category: "basic",
  preview_url: "https://x.test/a.webp",
});
const list = (n: number) => ({ data: Array.from({ length: n }, (_, i) => row(i)) });

test("only a long gallery list is shortened, one design a line", () => {
  assert.equal(shortTemplateList("list_templates", list(FULL_ROWS)), null);
  assert.equal(shortTemplateList("list_customers", list(200)), null);
  const lines = shortTemplateList("list_templates", list(195))!.split("\n");
  assert.equal(lines.length, 195);
  assert.deepEqual(Object.keys(JSON.parse(lines[0]!)), [
    "template_id",
    "name",
    "description",
    "category",
  ]);
});

test("a list says what to do next, and a read-only server names no write", () => {
  assert.equal(templateNotes("list_templates", {}, list(195), false).length, 2);
  assert.equal(templateNotes("list_templates", {}, list(195), true).length, 1);
  assert.match(templateNotes("list_templates", {}, list(0), false)[0]!, /No design matches/);
});

test("a template that does not exist is said, a name is not", () => {
  const used = (template_id: string) => ({ data: { template_id } });
  const ask = (id: string, payload: unknown) =>
    templateNotes("create_document", { template_id: id }, payload, false);
  assert.match(ask("tpl_modern", used("tpl_graphite"))[0]!, /no template `tpl_modern`/);
  assert.deepEqual(ask("Volt Basic", used("tpl_volt_basic")), []);
  const inline = { template: { id: "tpl_modern" } };
  const rendered = { render: { template_id: "tpl_graphite" } };
  assert.equal(templateNotes("render_document", inline, rendered, false).length, 1);
});

test("a saved template says how to see it and use it", () => {
  const [text] = templateNotes("create_template", {}, { data: { id: "ctpl_1" } }, false);
  assert.match(text!, /get_template_preview.*`ctpl_1`/);
});
