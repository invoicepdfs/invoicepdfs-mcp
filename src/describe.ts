/**
 * Handler docstrings, with every operation they name called by its tool.
 *
 * Descriptions come from the API's own docs, written for API users, so they
 * name operations — `create_document_render`, `mark_paid`. The tools a model
 * sees are called something else, and until 0.1.6 nothing renamed the
 * references inside the text: twelve of them in eleven tools sent a model
 * looking for tools that do not exist. Same rule as the hosted server
 * (`app/mcp/server.py::describe`), derived from the shared manifest:
 *
 *   - a promoted operation is its tool;
 *   - a lifecycle step is its transition tool with the state that reaches it;
 *   - anything else carries its route, `call_operation` or
 *     `call_write_operation`, so no description ends in a name the model
 *     cannot call.
 */

import { PROMOTED, TRANSITION_OPERATIONS } from "./manifest.js";
import { OPERATIONS } from "./operations.js";
import { callToolFor } from "./tools/findOperation.js";

const BACKTICKED: RegExp = /`([a-z][a-z0-9_]*)`/g;

function buildReferences(): Record<string, string> {
  const references: Record<string, string> = {};
  for (const op of OPERATIONS) {
    references[op.operationId] =
      `\`${op.operationId}\` (run it with \`${callToolFor(op)}\`)`;
  }
  for (const [operationId, { tool, state }] of Object.entries(TRANSITION_OPERATIONS)) {
    references[operationId] = `\`${tool}\` with \`to: "${state}"\``;
  }
  for (const { name, operationId } of PROMOTED) {
    references[operationId] = `\`${name}\``;
  }
  return references;
}

export const REFERENCES: Record<string, string> = buildReferences();

/**
 * Only backticked identifiers that are operation ids change. Field names and
 * states in backticks (`download_url`, `draft`) are left as written.
 */
export function describe(text: string): string {
  return text.replace(BACKTICKED, (whole: string, id: string) => REFERENCES[id] ?? whole);
}
