/**
 * `document_transition` and `recurring_transition` — lifecycle operations as
 * one tool each, keyed by the state they reach.
 *
 * `finalize_document`, `mark_sent`, `mark_paid`, `mark_unpaid`,
 * `void_document`, `archive_document` and `restore_document` are all the same
 * idea: move a document from one state to another. So are
 * `pause_recurring_invoice`, `resume_recurring_invoice` and
 * `cancel_recurring_invoice` for a schedule. Each takes one id and nothing else.
 *
 * As sibling tools they are the wrong shape for a model. It has to know which
 * transition exists before it can pick one, the flat list conveys no ordering,
 * and some read as duplicates of things they are not:
 *
 *   - `mark_sent` sits next to `document_send` and looks like the same tool.
 *     One records that delivery happened; the other actually emails a customer.
 *   - `mark_unpaid` looks like a way to refuse a payment rather than to undo a
 *     status set in error.
 *
 * **Nothing here describes an operation.** The state names, the title, a
 * one-line intro and a closing note come from the manifest, which the hosted
 * server reads too; every word about what a transition does is the handler's
 * own first sentence, read from the spec — so a docstring edited in `app/`
 * changes this tool without anyone touching it.
 */

import type { InvoicePdfsClient } from "../client.js";
import { describe } from "../describe.js";
import { TRANSITION_TOOLS, type TransitionTool } from "../manifest.js";
import { BY_ID, type Operation } from "../operations.js";

export function transitionTool(name: string): TransitionTool {
  const tool: TransitionTool | undefined = TRANSITION_TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`no transition tool named ${name}`);
  return tool;
}

/** The operations behind the tool, or a loud failure naming what moved. */
function targets(tool: TransitionTool): Array<[string, Operation]> {
  return Object.entries(tool.states).map(([state, id]) => {
    const op: Operation | undefined = BY_ID[id];
    if (!op) {
      throw new Error(
        `${tool.name} maps "${state}" to ${id}, which is not in the spec — update manifest.json`,
      );
    }
    // Collapsing is only sound while they take the same input. If one grows a
    // body or a query parameter, one schema can no longer stand for all of
    // them and it must stop being a single tool.
    if (
      op.hasBody ||
      op.queryParams.length ||
      op.pathParams.length !== 1 ||
      op.pathParams[0] !== tool.idParam
    ) {
      throw new Error(
        `${id} no longer takes just ${tool.idParam} (body=${op.hasBody}, query=${op.queryParams.length}, path=${op.pathParams.join(",")}) — it cannot be collapsed into ${tool.name}`,
      );
    }
    return [state, op];
  });
}

export async function runTransition(
  client: InvoicePdfsClient,
  tool: TransitionTool,
  args: Record<string, unknown>,
): Promise<unknown> {
  const to: string = String(args.to ?? "");
  const operationId: string | undefined = tool.states[to];
  if (!operationId) {
    throw new Error(
      `Unknown target state "${to}". Valid states: ${Object.keys(tool.states).join(", ")}.`,
    );
  }
  return client.call(BY_ID[operationId], { [tool.idParam]: args[tool.idParam] });
}

/** Built from the underlying operations, never hand-written. */
export function transitionSchema(tool: TransitionTool): Record<string, unknown> {
  const pairs: Array<[string, Operation]> = targets(tool);
  const [, first] = pairs[0];
  const properties = (first.inputSchema as { properties: Record<string, unknown> })
    .properties;
  return {
    type: "object",
    properties: {
      // The id as the API itself describes it.
      [tool.idParam]: properties[tool.idParam],
      to: {
        type: "string",
        enum: pairs.map(([state]) => state),
        description: "The state to reach.",
      },
    },
    required: [tool.idParam, "to"],
  };
}

/** An operation's own first line, which is what the handler docstring says. */
export function firstLine(op: Operation): string {
  return (op.description || op.summary).split("\n")[0].trim();
}

/** The same text the hosted server builds, line for line. */
export function transitionDescription(tool: TransitionTool): string {
  const lines: string = targets(tool)
    .map(([state, op]) => `- \`"${state}"\` — ${describe(firstLine(op))}`)
    .join("\n");
  return `${tool.intro}\n\n${lines}\n\n${tool.note}`;
}
