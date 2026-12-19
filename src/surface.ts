/**
 * The tool surface: 26 tools, one per product area and risk class.
 *
 * Built from two inputs and nothing else: `manifest.json` (which tools exist,
 * their risk, their actions, a line of framing each) and `openapi.json` (every
 * action's input schema, its description and how to call it). The hosted
 * server (`app/mcp/tools.py`) builds the same list from the same two inputs,
 * and `test/surface.snapshot.json` is the list both are held to.
 *
 * Kept apart from `server.ts` so tests can read it: importing the server
 * starts it, and without an API key it exits.
 *
 * Two shapes of tool:
 *
 * - **One action** (`document_render`, `document_issue`, ...): the operation's
 *   own flat input schema, and its handler's full docstring.
 * - **Several actions**: `{action, params}`. `action` is an operationId from
 *   the tool's enum; `params` holds that operation's fields, flattened exactly
 *   as a one-action tool's would be. The description lists each action with
 *   the fields it needs; `params` is checked here against the chosen action,
 *   and a mismatch runs nothing and answers with that action's exact schema.
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";

import { ACTION_OWNERS, EXCLUDED, RISKS, TOOLS, type ToolSpec } from "./manifest.js";
import { BY_ID, type Operation } from "./operations.js";

/** Optional fields an action line names before it just counts them. */
export const OPTIONAL_NAMED: number = 6;
export const API_ONLY: string = " (REST API only)";

const BACKTICKED: RegExp = /`([a-z][a-z0-9_]*)`/g;

export class DispatchError extends Error {}

/** The hints a client uses to decide what it may run without asking. */
export function annotations(spec: ToolSpec) {
  const risk = RISKS[spec.risk];
  return {
    title: spec.title,
    readOnlyHint: risk.readOnlyHint,
    destructiveHint: risk.destructiveHint,
    openWorldHint: risk.openWorldHint,
  };
}

function buildReferences(): Record<string, string> {
  const references: Record<string, string> = {};
  for (const id of Object.keys(EXCLUDED)) references[id] = `\`${id}\`${API_ONLY}`;
  for (const spec of TOOLS) {
    for (const action of spec.actions) {
      references[action] = spec.grouped
        ? `\`${spec.name}\` action \`${action}\``
        : `\`${spec.name}\``;
    }
  }
  return references;
}

export const REFERENCES: Record<string, string> = buildReferences();

/**
 * Prose with every operation it names called by its tool. Only backticked
 * identifiers that are operation ids change; field names and states in
 * backticks (`download_url`, `draft`) are left as written.
 */
export function describe(text: string): string {
  return text.replace(BACKTICKED, (whole: string, id: string) => REFERENCES[id] ?? whole);
}

/** A docstring's first paragraph, unwrapped onto one line. */
export function firstParagraph(text: string): string {
  const paragraph: string = text.trim().split("\n\n")[0];
  return paragraph
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line)
    .join(" ");
}

const fields = (names: string[]): string => names.map((n) => `\`${n}\``).join(", ");

function properties(op: Operation): Record<string, unknown> {
  return ((op.inputSchema as { properties?: Record<string, unknown> }).properties) ?? {};
}

function requiredOf(op: Operation): string[] {
  return ((op.inputSchema as { required?: string[] }).required) ?? [];
}

/** One action as a grouped tool lists it: what it does, and what it takes. */
export function actionLine(op: Operation): string {
  const summary: string = describe(firstParagraph(op.description || op.summary));
  const names: string[] = Object.keys(properties(op)).filter(
    (n) => !op.headerParams.includes(n),
  );
  const required: string[] = requiredOf(op).filter((n) => names.includes(n));
  const optional: string[] = names.filter((n) => !required.includes(n));
  let line = `- \`${op.operationId}\` — ${summary}`;
  if (required.length) line += ` Needs ${fields(required)}.`;
  if (optional.length && optional.length <= OPTIONAL_NAMED) {
    line += ` Optional: ${fields(optional)}.`;
  } else if (optional.length) {
    line += ` Plus ${optional.length} optional fields.`;
  }
  return line;
}

function operation(spec: ToolSpec, action: string): Operation {
  const op: Operation | undefined = BY_ID[action];
  if (!op) {
    // The drift test fails first in CI. Kept so a hand-edited manifest fails
    // loudly at startup rather than serving a tool that 404s on first use.
    throw new Error(
      `${spec.name} names "${action}", which is not in openapi.json — update manifest.json`,
    );
  }
  return op;
}

export function toolDescription(spec: ToolSpec): string {
  const parts: string[] = [];
  if (spec.intro) parts.push(describe(spec.intro));
  if (spec.grouped) {
    const lines: string = spec.actions.map((a) => actionLine(operation(spec, a))).join("\n");
    parts.push(`Set \`action\` to one of these and put its fields in \`params\`:\n${lines}`);
  } else {
    const op: Operation = operation(spec, spec.actions[0]);
    parts.push(describe(op.description || op.summary));
  }
  if (spec.note) parts.push(describe(spec.note));
  if (spec.next) parts.push(`Next: ${describe(spec.next)}`);
  if (spec.grouped) {
    parts.push(
      "If `params` does not fit the action, nothing runs and the error returns " +
        "the action's JSON schema.",
    );
  }
  return parts.join("\n\n");
}

export function inputSchema(spec: ToolSpec): Record<string, unknown> {
  if (!spec.grouped) return operation(spec, spec.actions[0]).inputSchema;
  for (const action of spec.actions) operation(spec, action);
  return {
    type: "object",
    properties: {
      action: {
        type: "string",
        enum: [...spec.actions],
        description: "The operation to run; each is described above.",
      },
      params: {
        type: "object",
        description:
          "The action's fields — path, query and body fields side by side. " +
          "Omit when the action needs none.",
        additionalProperties: true,
      },
    },
    required: ["action"],
  };
}

/** The advertised surface, or only its read tools. */
export function buildTools(options: { readOnly?: boolean } = {}): Tool[] {
  return TOOLS.filter((spec) => !options.readOnly || spec.risk === "read").map((spec) => ({
    name: spec.name,
    title: spec.title,
    annotations: annotations(spec),
    description: toolDescription(spec),
    inputSchema: inputSchema(spec) as Tool["inputSchema"],
  }));
}

/** An action's exact input schema, compact, as an error carries it. */
export function schemaText(op: Operation): string {
  return JSON.stringify(op.inputSchema);
}

function where(spec: ToolSpec, op: Operation): string {
  return spec.grouped
    ? `\`${spec.name}\` action \`${op.operationId}\``
    : `\`${spec.name}\``;
}

/** What an action does and the exact shape it takes, for a model to retry with. */
export function schemaHelp(spec: ToolSpec, op: Operation): string {
  const field: string = spec.grouped ? "`params`" : "The arguments";
  return (
    `${where(spec, op)}: ${describe(op.description || op.summary)}\n\n` +
    `${field} must match this JSON schema:\n${schemaText(op)}`
  );
}

/**
 * The operation a call runs and its arguments, or a DispatchError saying why
 * not. An unknown field is refused rather than silently dropped, and a missing
 * required one is named; values are left to the API, whose own validation is
 * the authority. Same rules as the hosted server (app/mcp/tools.py::resolve).
 */
export function resolve(
  spec: ToolSpec,
  args: Record<string, unknown>,
): { op: Operation; params: Record<string, unknown> } {
  let op: Operation;
  let params: Record<string, unknown>;
  if (spec.grouped) {
    const { action, params: given, ...rest } = args as {
      action?: unknown;
      params?: unknown;
    } & Record<string, unknown>;
    if (given !== undefined && given !== null && (typeof given !== "object" || Array.isArray(given))) {
      throw new DispatchError(`\`${spec.name}\`: \`params\` must be an object.`);
    }
    // Fields put beside `action` instead of inside `params` are taken as
    // params; `params` wins where both name one.
    params = { ...rest, ...((given as Record<string, unknown>) ?? {}) };
    const listed: string = spec.actions.join(", ");
    if (typeof action !== "string" || !spec.actions.includes(action)) {
      if (action === undefined || action === null) {
        throw new DispatchError(`\`${spec.name}\` needs \`action\`, one of: ${listed}.`);
      }
      const owner: string | undefined = ACTION_OWNERS[String(action)];
      if (owner) {
        throw new DispatchError(
          `\`${action}\` is an action of \`${owner}\`, not \`${spec.name}\`. ` +
            `Call \`${owner}\` with it. Actions here: ${listed}.`,
        );
      }
      throw new DispatchError(
        `\`${spec.name}\` has no action \`${action}\`. Actions here: ${listed}.`,
      );
    }
    op = BY_ID[action];
  } else {
    op = BY_ID[spec.actions[0]];
    params = { ...args };
  }

  const known: Record<string, unknown> = properties(op);
  const unknown: string[] = Object.keys(params).filter((n) => !(n in known));
  const missing: string[] = requiredOf(op).filter(
    (n) => !(n in params) || (params[n] === null && !op.bodyParams.includes(n)),
  );
  if (unknown.length || missing.length) {
    const problems: string[] = [];
    if (missing.length) problems.push(`missing ${fields(missing)}`);
    if (unknown.length) problems.push(`unknown ${fields(unknown)}`);
    throw new DispatchError(
      `${where(spec, op)} was not run: ${problems.join("; ")}.\n\n${schemaHelp(spec, op)}`,
    );
  }
  return { op, params };
}
