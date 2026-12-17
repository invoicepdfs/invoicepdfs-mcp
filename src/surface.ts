/**
 * The advertised tool list, kept apart from `server.ts` so tests can read it:
 * importing the server starts it, and without an API key it exits.
 *
 * Same tools, same descriptions as the hosted server (`app/mcp/server.py`).
 * The words of the find and call tools are written out in both places, and
 * `test/drift.test.ts` holds this half to the invariants the Python suite
 * holds the other to.
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";

import { describe } from "./describe.js";
import { ADDITIVE, PROMOTED, TRANSITION_OPERATIONS, TRANSITION_TOOLS } from "./manifest.js";
import { BY_ID, OPERATIONS } from "./operations.js";
import {
  CALL_OPERATION_SCHEMA,
  CALL_READ_TOOL,
  CALL_WRITE_TOOL,
  FIND_OPERATION_SCHEMA,
  annotations,
  isReadOnly,
} from "./tools/findOperation.js";
import {
  DOCUMENT_RENDER_DESCRIPTION,
  documentRenderSchema,
} from "./tools/documentRender.js";
import { transitionDescription, transitionSchema } from "./tools/transition.js";

export const RENDER_TOOL = "document_render";
export const FIND_TOOL = "find_operation";

/**
 * What the named tools leave to the escape hatch, said once so a model knows
 * the hatch exists for something. Real operation ids with no tool of their
 * own; the drift test checks both.
 */
export const UNCOVERED_EXAMPLES: readonly string[] = [
  "delete_customer",
  "update_business_profile",
  "update_recurring_invoice",
  "list_custom_templates",
];

export function findDescription(): string {
  const examples: string = UNCOVERED_EXAMPLES.map((op) => `\`${op}\``).join(", ");
  return (
    `Search all ${OPERATIONS.length} InvoicePDFs API operations by what they do, and ` +
    "get the full input schema of each match. Use this when no named tool fits — " +
    `for example ${examples}. Each match names the tool that runs it: ` +
    `\`${CALL_READ_TOOL}\` for operations that only read, \`${CALL_WRITE_TOOL}\` for ` +
    "ones that create, change, delete or send."
  );
}

export const CALL_READ_DESCRIPTION: string =
  "Run an InvoicePDFs API operation (https://invoicepdfs.com/api/v1/docs) that only " +
  "reads — list, get, calculate, validate, preview — " +
  `by its id. Get the id and its input schema from \`${FIND_TOOL}\` first. Operations ` +
  "that create, change, delete or send are refused here; run those with " +
  `\`${CALL_WRITE_TOOL}\`.`;

export const CALL_WRITE_DESCRIPTION: string =
  "Run an InvoicePDFs API operation (https://invoicepdfs.com/api/v1/docs) that " +
  "creates, changes, deletes or sends something, by its " +
  `id. Get the id and its input schema from \`${FIND_TOOL}\` first. Read-only ` +
  `operations are refused here; run those with \`${CALL_READ_TOOL}\`.`;

export function buildTools(): Tool[] {
  const tools: Tool[] = PROMOTED.map(({ name, operationId }) => {
    const op = BY_ID[operationId];
    if (!op) {
      // The drift test fails first in CI. Kept so a hand-edited manifest fails
      // loudly at startup rather than serving a tool that 404s on first use.
      throw new Error(
        `manifest names "${operationId}", which is not in openapi.json — update manifest.json`,
      );
    }
    if (TRANSITION_OPERATIONS[operationId]) {
      throw new Error(`${operationId} is promoted and also a transition step`);
    }
    const title: string = op.summary || operationId;
    return {
      name,
      title,
      annotations: annotations(title, isReadOnly(op), ADDITIVE.has(operationId)),
      description: describe(
        name === RENDER_TOOL ? DOCUMENT_RENDER_DESCRIPTION : op.description,
      ),
      inputSchema: (name === RENDER_TOOL
        ? documentRenderSchema()
        : op.inputSchema) as Tool["inputSchema"],
    };
  });

  for (const transition of TRANSITION_TOOLS) {
    tools.push({
      name: transition.name,
      title: transition.title,
      annotations: annotations(transition.title, false),
      description: transitionDescription(transition),
      inputSchema: transitionSchema(transition) as Tool["inputSchema"],
    });
  }

  tools.push(
    {
      name: FIND_TOOL,
      title: "Find API Operation",
      annotations: annotations("Find API Operation", true),
      description: findDescription(),
      inputSchema: FIND_OPERATION_SCHEMA as Tool["inputSchema"],
    },
    {
      name: CALL_READ_TOOL,
      title: "Run Read-Only API Operation",
      annotations: annotations("Run Read-Only API Operation", true),
      description: CALL_READ_DESCRIPTION,
      inputSchema: CALL_OPERATION_SCHEMA as Tool["inputSchema"],
    },
    {
      name: CALL_WRITE_TOOL,
      title: "Run API Operation That Changes Data",
      annotations: annotations("Run API Operation That Changes Data", false),
      description: CALL_WRITE_DESCRIPTION,
      inputSchema: CALL_OPERATION_SCHEMA as Tool["inputSchema"],
    },
  );

  return tools;
}
