/**
 * Which operations are promoted to first-class tools, and what they are called.
 *
 * The data lives in `manifest.json`, not here, because the hosted server
 * (`app/mcp/` in the API repo) serves the same tool surface and two copies of
 * a product decision drift. This file is the typed reader for it.
 *
 * Why promote at all rather than expose all 161: every client caps the tool
 * list. Cursor is around 40, Junie 100, Copilot 128. A server that offers 161
 * either breaks or crowds out every other server the user has connected. So a
 * small promoted set covers the common path and `find_operation` reaches the
 * rest on demand — a lazy load implemented here rather than relying on the
 * client to support one.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface PromotedTool {
  /** Tool name shown to the model. */
  name: string;
  /** The generated operation it runs. */
  operationId: string;
  /** Which part of the product it belongs to; see `groups` in the JSON. */
  group: string;
}

/**
 * Several lifecycle operations surfaced as one tool, keyed by target state —
 * `document_transition` and `recurring_transition`. Everything here is the
 * tool's framing; what each state does is the handler's own first sentence,
 * read from the spec.
 */
export interface TransitionTool {
  name: string;
  title: string;
  /** The one path parameter every operation under the tool takes. */
  idParam: string;
  intro: string;
  note: string;
  /** Target state -> the operation that reaches it. */
  states: Record<string, string>;
}

interface Manifest {
  promoted: PromotedTool[];
  transitions: Record<string, Omit<TransitionTool, "name">>;
  readOnlyPost: string[];
  additive: string[];
}

/**
 * Next to the package, the same shape as the spec loader in operations.ts —
 * one level up from both `dist/` and `src/`.
 */
function load(): Manifest {
  const here: string = dirname(fileURLToPath(import.meta.url));
  return JSON.parse(
    readFileSync(join(here, "..", "manifest.json"), "utf8"),
  ) as Manifest;
}

const manifest: Manifest = load();

/**
 * Named `document_*` rather than `invoice_*` because the product models eight
 * document types — credit notes, quotes, receipts, purchase orders and more.
 * Naming the tools after one of them would hide the other seven from a model
 * reading only the tool list.
 */
export const PROMOTED: PromotedTool[] = manifest.promoted;

/** Operation ids the manifest names — checked against the spec at build time. */
export const PROMOTED_IDS: string[] = PROMOTED.map((t) => t.operationId);

/**
 * POST operations that compute and answer without creating anything in the
 * account or using a render (like every call, they still reach the API log). Every GET is read-only already; see `$readOnlyComment`
 * in the JSON, which the hosted server reads too.
 */
export const READ_ONLY_POST: ReadonlySet<string> = new Set(manifest.readOnlyPost);

/** Writes that only create something new; see `$additiveComment` in the JSON. */
export const ADDITIVE: ReadonlySet<string> = new Set(manifest.additive);

/** Every transition tool, in manifest order. */
export const TRANSITION_TOOLS: TransitionTool[] = Object.entries(
  manifest.transitions,
).map(([name, spec]) => ({ name, ...spec }));

/** Operation id -> the transition tool and the state that runs it. */
export const TRANSITION_OPERATIONS: Record<string, { tool: string; state: string }> =
  Object.fromEntries(
    TRANSITION_TOOLS.flatMap((tool) =>
      Object.entries(tool.states).map(([state, operationId]) => [
        operationId,
        { tool: tool.name, state },
      ]),
    ),
  );
