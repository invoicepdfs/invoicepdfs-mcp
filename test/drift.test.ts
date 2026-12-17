/**
 * The guard M0 exists for.
 *
 * The manifest names operation ids as strings. Rename a handler in `app/` and
 * nothing here would fail on its own — the server would start, list a tool, and
 * 404 the first time a model used it. These tests turn that into a build
 * failure in the pull request that renames the handler.
 *
 * The surface is built from openapi.json at startup rather than generated into
 * a committed file, so there is no second copy to go stale — which removes the
 * class of bug an earlier version of this test had to guard against.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { BY_ID, OPERATIONS, specPath } from "../src/operations.ts";
import {
  ADDITIVE,
  PROMOTED,
  PROMOTED_IDS,
  READ_ONLY_POST,
  TRANSITION_OPERATIONS,
  TRANSITION_TOOLS,
} from "../src/manifest.ts";
import {
  CALL_READ_TOOL,
  CALL_WRITE_TOOL,
  callToolFor,
  findOperation,
  isReadOnly,
} from "../src/tools/findOperation.ts";
import { documentRenderSchema } from "../src/tools/documentRender.ts";
import { describe } from "../src/describe.ts";
import { UNCOVERED_EXAMPLES, buildTools } from "../src/surface.ts";
import {
  firstLine,
  transitionDescription,
  transitionSchema,
  transitionTool,
} from "../src/tools/transition.ts";

const here: string = dirname(fileURLToPath(import.meta.url));

/**
 * Operation ids straight from the spec, never the generated copy.
 *
 * Found through the server's own resolver rather than a path from here: the
 * spec sits two levels up in the monorepo and one level up in the published
 * mirror, and a test that only knew the first spelling would fail in the repo
 * that publishes the package.
 */
function operationIdsInSpec(): Set<string> {
  const spec = JSON.parse(readFileSync(specPath(), "utf8"));
  const verbs = new Set(["get", "post", "put", "patch", "delete"]);
  const ids = new Set<string>();
  for (const methods of Object.values(spec.paths as Record<string, any>)) {
    for (const [verb, op] of Object.entries(methods as Record<string, any>)) {
      if (verbs.has(verb) && op.operationId) ids.add(op.operationId);
    }
  }
  return ids;
}

test("every operation the manifest names still exists", () => {
  // Read from openapi.json rather than BY_ID: if the generated file is stale
  // it still contains the old name, so checking against it would pass exactly
  // when a handler has just been renamed — the case this test is for.
  const inSpec: Set<string> = operationIdsInSpec();
  // Includes the ten the transition tools hide: they are named as strings too,
  // so they drift exactly the same way and are easier to forget.
  const named: string[] = [...PROMOTED_IDS, ...Object.keys(TRANSITION_OPERATIONS)];
  const missing: string[] = named.filter((id) => !inSpec.has(id));
  assert.deepEqual(
    missing,
    [],
    `the manifest names operations that are not in the spec: ${missing.join(", ")}. ` +
      "A handler was renamed or removed in app/ — update src/manifest.ts.",
  );
});

test("every operation in the spec reaches the tool surface", () => {
  const spec = JSON.parse(readFileSync(specPath(), "utf8"));
  const verbs = new Set(["get", "post", "put", "patch", "delete"]);
  const inSpec: string[] = [];
  for (const methods of Object.values(spec.paths as Record<string, any>)) {
    for (const [verb, op] of Object.entries(methods as Record<string, any>)) {
      if (verbs.has(verb) && op.operationId) inSpec.push(op.operationId);
    }
  }
  assert.equal(OPERATIONS.length, inSpec.length);
  const absent: string[] = inSpec.filter((id) => !BY_ID[id]);
  assert.deepEqual(absent, [], `not generated: ${absent.join(", ")}`);
});

test("no tool is offered without a description a model can act on", () => {
  const bare: string[] = OPERATIONS.filter(
    (o) => !o.description || o.description.length < 20,
  ).map((o) => o.operationId);
  assert.deepEqual(bare, [], `these would be unusable as tools: ${bare.join(", ")}`);
});

test("promoted tool names are unique and do not collide with the built-ins", () => {
  const names: string[] = [
    ...PROMOTED.map((t) => t.name),
    ...TRANSITION_TOOLS.map((t) => t.name),
    "find_operation",
    CALL_READ_TOOL,
    CALL_WRITE_TOOL,
  ];
  assert.equal(new Set(names).size, names.length, "duplicate tool name");
});

test("the tool list stays under the smallest client cap", () => {
  // Cursor is the tightest at roughly 40. Exceeding it silently truncates the
  // list, which is worse than failing here.
  const total: number = buildTools().length;
  assert.ok(total <= 40, `${total} tools offered — over Cursor's ~40 cap`);
  // Pinned, so a change to the surface is a decision someone sees in review.
  // 31 until 0.1.6. The hosted server pins the same number.
  assert.equal(total, 28);
});

test("document_render keeps the polling switch and the operation's own fields", () => {
  const schema = documentRenderSchema() as {
    properties: Record<string, unknown>;
  };
  assert.ok(schema.properties.pollUntilTerminal, "polling switch missing");
  assert.ok(schema.properties.data, "the operation's own fields were dropped");
});

test("find_operation reaches something outside the promoted set", () => {
  const promoted = new Set(PROMOTED_IDS);
  const result = findOperation("cancel a recurring invoice");
  assert.ok(result.matches.length > 0, "no match for a real operation");
  assert.ok(
    result.matches.some((m) => !promoted.has(m.operation)),
    "find_operation only surfaced already-promoted operations",
  );
  const first = result.matches[0];
  assert.ok(first.inputSchema, "a match must carry its input schema");
  assert.ok(first.description.length > 0, "a match must carry its description");
});

test("find_operation answers the way a model actually asks", () => {
  // This test replaces one that asserted every query word had to appear. That
  // rule made "how do I cancel a recurring invoice" return nothing while
  // "cancel a recurring invoice" worked — the words that turn a phrase into a
  // question are exactly the ones absent from an API description, and models
  // ask in sentences. The old test encoded the bug, so it passed throughout.
  const expected: Array<[string, string]> = [
    ["what tax categories exist", "list_tax_categories"],
    ["how do I cancel a recurring invoice", "cancel_recurring_invoice"],
    ["I want to see my webhook deliveries", "list_webhook_deliveries"],
    ["pause a recurring invoice", "pause_recurring_invoice"],
  ];
  for (const [query, operation] of expected) {
    const result = findOperation(query);
    assert.ok(
      result.matches.some((m) => m.operation === operation),
      `"${query}" did not surface ${operation} (got: ${result.matches.map((m) => m.operation).join(", ") || "nothing"})`,
    );
  }
});

test("find_operation still discriminates", () => {
  // The counterweight: loosening the match must not make everything match
  // everything. A term hitting only prose is not enough — something has to
  // land on the operation name or its tag.
  assert.equal(findOperation("zzzzqqq").matches.length, 0);
  assert.equal(findOperation("").matches.length, 0);

  const customers = findOperation("customers");
  assert.ok(
    customers.matches.every((m) => m.operation.includes("customer")),
    "a resource query returned operations unrelated to that resource",
  );
});


test("each lifecycle operation is reachable one way only", () => {
  // Promoting one of these as well would put two tools on the same operation,
  // which is the confusion the collapse exists to remove.
  const alsoPromoted: string[] = PROMOTED_IDS.filter((id) => TRANSITION_OPERATIONS[id]);
  assert.deepEqual(
    alsoPromoted,
    [],
    `reachable as a tool and as a transition: ${alsoPromoted.join(", ")}`,
  );
  assert.equal(Object.keys(transitionTool("document_transition").states).length, 7);
  assert.deepEqual(transitionTool("recurring_transition").states, {
    paused: "pause_recurring_invoice",
    active: "resume_recurring_invoice",
    cancelled: "cancel_recurring_invoice",
  });
});

test("document_transition explains itself from the handlers' own words", () => {
  const description: string = transitionDescription(transitionTool("document_transition"));
  for (const state of Object.keys(transitionTool("document_transition").states)) {
    assert.ok(
      description.includes(`\`"${state}"\``),
      `the description never mentions the "${state}" target`,
    );
  }
  // The trap this collapse exists to close: a model must not read
  // to: "sent" as a way to email the customer.
  assert.match(description, /document_send/);
  assert.match(description, /sends nothing/);
});

test("a transition tool describes nothing in its own words", () => {
  // Every line about a transition must be the handler's own first sentence
  // (with its references renamed), so editing a docstring in app/ changes the
  // tool and the two can never disagree.
  for (const tool of TRANSITION_TOOLS) {
    const described: string = transitionDescription(tool);
    for (const [state, id] of Object.entries(tool.states)) {
      assert.ok(
        described.includes(describe(firstLine(BY_ID[id]))),
        `the "${state}" line of ${tool.name} is not ${id}'s own words`,
      );
    }
    // The id's schema comes from the API too, rather than being restated here.
    const schema = transitionSchema(tool) as { properties: Record<string, unknown> };
    const first: string = Object.values(tool.states)[0];
    assert.deepEqual(
      schema.properties[tool.idParam],
      (BY_ID[first].inputSchema as { properties: Record<string, unknown> }).properties[
        tool.idParam
      ],
    );
  }
});

test("collapsing stops being offered if the operations stop matching", () => {
  // Operations share one schema only while they share one input shape.
  for (const tool of TRANSITION_TOOLS) {
    for (const id of Object.values(tool.states)) {
      const op = BY_ID[id];
      assert.equal(op.hasBody, false, `${id} grew a body`);
      assert.deepEqual(op.queryParams, [], `${id} grew a query parameter`);
      assert.deepEqual(op.pathParams, [tool.idParam], `${id} changed its path`);
    }
  }
});

// The escape hatch speaks in operation ids: that is what it finds and runs.
const HATCH: ReadonlySet<string> = new Set([
  "find_operation",
  CALL_READ_TOOL,
  CALL_WRITE_TOOL,
]);

test("every name a description mentions is a tool, or says how to reach it", () => {
  // Descriptions are handler docstrings, written for API users, so they name
  // operations. Until 0.1.6 twelve such references in eleven tools named
  // nothing a model could call.
  const tools = buildTools();
  const names: Set<string> = new Set(tools.map((t) => t.name));
  const dangling: string[] = [];
  for (const tool of tools) {
    if (HATCH.has(tool.name)) continue;
    const text: string = tool.description ?? "";
    for (const match of text.matchAll(/`([a-z][a-z0-9_]*)`/g)) {
      const ref: string = match[1];
      const after: string = text.slice((match.index ?? 0) + match[0].length);
      const routed: boolean = after.startsWith(" (run it with `call_");
      if (BY_ID[ref] && !names.has(ref) && !routed) dangling.push(`${tool.name} -> ${ref}`);
    }
  }
  assert.deepEqual(dangling, [], `descriptions naming tools that do not exist: ${dangling}`);
});

test("the escape hatch examples are real operations with no tool of their own", () => {
  const covered = new Set([...PROMOTED_IDS, ...Object.keys(TRANSITION_OPERATIONS)]);
  for (const id of UNCOVERED_EXAMPLES) {
    assert.ok(BY_ID[id], `${id} is not an operation`);
    assert.ok(!covered.has(id), `${id} has a tool of its own`);
  }
});

test("no promoted tool answers only with a PDF", () => {
  // document_download_render did until 0.1.6, as text a model cannot read.
  const spec = JSON.parse(readFileSync(specPath(), "utf8"));
  const promoted = new Set(PROMOTED_IDS);
  const pdfOnly: string[] = [];
  for (const methods of Object.values(spec.paths as Record<string, any>)) {
    for (const op of Object.values(methods as Record<string, any>)) {
      if (!op?.operationId || !promoted.has(op.operationId)) continue;
      const content = op.responses?.["200"]?.content ?? {};
      if ("application/pdf" in content && !("application/json" in content)) {
        pdfOnly.push(op.operationId);
      }
    }
  }
  assert.deepEqual(pdfOnly, []);
});

test("the version advertised over MCP is the package's", () => {
  const pkg = JSON.parse(
    readFileSync(join(here, "..", "package.json"), "utf8"),
  ) as { version?: unknown };
  assert.equal(
    typeof pkg.version,
    "string",
    "package.json must carry a version — it is what the server announces.",
  );
  const source: string = readFileSync(join(here, "..", "src", "server.ts"), "utf8");
  assert.match(
    source,
    /version: packageVersion\(\)/,
    "server.ts must read its version from package.json. A literal there goes " +
      "stale the first time `npm version` runs, and the release then announces " +
      "the previous one over MCP.",
  );
});


test("every additive operation is a real write that only creates", () => {
  // destructiveHint false is a promise that nothing existing is deleted or
  // overwritten. Only a POST can keep it; a PATCH, PUT or DELETE cannot.
  for (const id of ADDITIVE) {
    const op = BY_ID[id];
    assert.ok(op, `additive names "${id}", which is not in openapi.json`);
    assert.equal(op.method.toLowerCase(), "post", `${id} is not a POST`);
    assert.ok(!isReadOnly(op), `${id} is read-only already`);
    assert.ok(!TRANSITION_OPERATIONS[id], `${id} is a lifecycle step, which changes state`);
  }
  const hints = Object.fromEntries(buildTools().map((t) => [t.name, t.annotations!]));
  assert.equal(hints.customer_create.destructiveHint, false);
  assert.equal(hints.document_duplicate.destructiveHint, false);
  assert.equal(hints.customer_update.destructiveHint, true);
  assert.equal(hints.document_send.destructiveHint, true);
  assert.equal(hints.document_transition.destructiveHint, true);
});

test("every read-only POST the manifest names is a real POST operation", () => {
  // A renamed handler would otherwise silently turn a pure computation back
  // into a "destructive" tool, or worse, leave a stale id that means nothing.
  for (const id of READ_ONLY_POST) {
    assert.ok(BY_ID[id], `readOnlyPost names "${id}", which is not in openapi.json`);
    assert.equal(BY_ID[id].method.toLowerCase(), "post", `${id} is not a POST`);
  }
});

test("reads go to call_operation and everything else to call_write_operation", () => {
  // Anthropic's Connectors Directory rejects one tool that can both read and
  // change data; the split is only honest if every operation lands on one side.
  const get = OPERATIONS.find((o) => o.method.toLowerCase() === "get")!;
  const del = OPERATIONS.find((o) => o.method.toLowerCase() === "delete")!;
  assert.equal(callToolFor(get), CALL_READ_TOOL);
  assert.equal(callToolFor(del), CALL_WRITE_TOOL);
  assert.equal(isReadOnly(BY_ID.calculate_document), true, "a pure POST is read-only");
  assert.equal(isReadOnly(BY_ID.preview_template), false, "preview_template renders and meters");
  for (const op of OPERATIONS) {
    assert.ok([CALL_READ_TOOL, CALL_WRITE_TOOL].includes(callToolFor(op)), op.operationId);
  }
});

test("find_operation tells the model which tool runs each match", () => {
  const result = findOperation("delete customer");
  assert.ok(result.matches.length, "nothing matched");
  for (const match of result.matches) {
    assert.equal(match.runWith, callToolFor(BY_ID[match.operation]), match.operation);
  }
});

test("every tool parameter states its type", () => {
  // The Claude directory review reads each parameter's top level and flags one
  // with no `type`, which a bare `$ref` is. A union counts when every branch is
  // typed, because that is how the review reads it.
  const typed = (schema: any): boolean => {
    if (schema && typeof schema === "object" && "type" in schema) return true;
    const branches: unknown[] = schema?.anyOf ?? schema?.oneOf ?? [];
    return branches.length > 0 && branches.every(typed);
  };
  const untyped: string[] = [];
  for (const tool of buildTools()) {
    const properties = (tool.inputSchema.properties ?? {}) as Record<string, unknown>;
    for (const [name, schema] of Object.entries(properties)) {
      if (!typed(schema)) untyped.push(`${tool.name}.${name}`);
    }
  }
  assert.deepEqual(untyped, [], `tool parameters with no type: ${untyped.join(", ")}`);
});
