#!/usr/bin/env node
/**
 * The InvoicePDFs MCP server.
 *
 * A stdio server that is an ordinary HTTPS client of the API: no database, no
 * new service, nothing added to render.yaml. It runs on the user's machine
 * under `npx`.
 *
 * The tool surface (`surface.ts`) is 26 tools built from `manifest.json` and
 * `openapi.json`, the same list the hosted server at https://invoicepdfs.com/mcp
 * serves. Set INVOICEPDFS_READ_ONLY=1 to serve only the read tools.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
  McpError,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";

import { ImageAnswer, InvoicePdfsClient, describeError } from "./client.js";
import {
  INSTRUCTIONS,
  PromptArgumentError,
  listedPrompt,
  TOOLS,
  promptsFor,
  renderPrompt,
  type PromptSpec,
  type ToolSpec,
} from "./manifest.js";
import { DispatchError, buildTools, resolve, schemaHelp } from "./surface.js";
import { shortTemplateList, templateNotes } from "./answers.js";
import { documentRender } from "./tools/documentRender.js";

const RENDER_TOOL = "document_render";

function textResult(value: unknown, isError = false) {
  return {
    content: [
      {
        type: "text" as const,
        text:
          typeof value === "string" ? value : JSON.stringify(value, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

/** The answer to a call, with the next steps it leads to. */
function answerResult(op: string, args: Record<string, unknown>, value: unknown, readOnly: boolean) {
  const { content } = textResult(shortTemplateList(op, value) ?? value);
  const notes = templateNotes(op, args, value, readOnly).map((text) => ({
    type: "text" as const,
    text,
  }));
  return { content: [...content, ...notes] };
}

/** Same words as the hosted server (app/mcp/server.py). */
function imageResult(answer: ImageAnswer) {
  const text: string = answer.link ? `Link to show the user: ${answer.link}` : answer.mediaType;
  return {
    content: [
      { type: "text" as const, text },
      { type: "image" as const, data: answer.base64, mimeType: answer.mediaType },
    ],
  };
}

/**
 * The version we advertise over MCP, read from package.json rather than typed
 * here, so `npm version` cannot leave the server announcing the old release.
 *
 * Same relative position in both layouts: dist/server.js and src/server.ts are
 * each one level below the package root.
 */
function packageVersion(): string {
  const here: string = dirname(fileURLToPath(import.meta.url));
  const raw: string = readFileSync(join(here, "..", "package.json"), "utf8");
  const version: unknown = (JSON.parse(raw) as { version?: unknown }).version;
  if (typeof version !== "string") {
    throw new Error("package.json has no version string");
  }
  return version;
}

async function main(): Promise<void> {
  const apiKey: string | undefined = process.env.INVOICEPDFS_API_KEY;
  if (!apiKey) {
    // stderr, not stdout: stdout is the protocol channel.
    console.error(
      "INVOICEPDFS_API_KEY is not set. Create a key at https://invoicepdfs.com " +
        "and set it in your MCP client's server configuration.",
    );
    process.exit(1);
  }

  const client = new InvoicePdfsClient(
    apiKey,
    process.env.INVOICEPDFS_BASE_URL || undefined,
    `invoicepdfs-mcp/${packageVersion()}`,
  );
  const readOnly: boolean = ["1", "true", "yes"].includes(
    (process.env.INVOICEPDFS_READ_ONLY ?? "").toLowerCase(),
  );
  const tools: Tool[] = buildTools({ readOnly });
  const specs = new Map<string, ToolSpec>(
    TOOLS.filter((t) => !readOnly || t.risk === "read").map((t) => [t.name, t]),
  );

  const server = new Server(
    { name: "invoicepdfs", version: packageVersion() },
    { capabilities: { tools: {}, prompts: {} }, instructions: INSTRUCTIONS },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

  const prompts = new Map<string, PromptSpec>(promptsFor(readOnly).map((p) => [p.name, p]));

  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: [...prompts.values()].map(listedPrompt),
  }));

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const spec: PromptSpec | undefined = prompts.get(request.params.name);
    if (!spec) {
      throw new McpError(ErrorCode.InvalidParams, `No prompt named '${request.params.name}'.`);
    }
    let text: string;
    try {
      text = renderPrompt(spec, request.params.arguments ?? {});
    } catch (err) {
      if (err instanceof PromptArgumentError) {
        throw new McpError(ErrorCode.InvalidParams, err.message);
      }
      throw err;
    }
    return {
      description: spec.description,
      messages: [{ role: "user" as const, content: { type: "text" as const, text } }],
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name: string = request.params.name;
    const args: Record<string, unknown> =
      (request.params.arguments as Record<string, unknown>) ?? {};

    const spec: ToolSpec | undefined = specs.get(name);
    if (!spec) {
      const hint: string =
        readOnly && TOOLS.some((t) => t.name === name)
          ? " This server is read-only (INVOICEPDFS_READ_ONLY); unset it for the rest."
          : "";
      return textResult(`No tool named '${name}'.${hint}`, true);
    }

    let resolved: ReturnType<typeof resolve>;
    try {
      resolved = resolve(spec, args);
    } catch (err) {
      if (err instanceof DispatchError) return textResult(err.message, true);
      throw err;
    }

    try {
      if (name === RENDER_TOOL) {
        const rendered = await documentRender(client, resolved.params);
        return answerResult(resolved.op.operationId, resolved.params, rendered, readOnly);
      }
      const answer: unknown = await client.call(resolved.op, resolved.params);
      return answer instanceof ImageAnswer
        ? imageResult(answer)
        : answerResult(resolved.op.operationId, resolved.params, answer, readOnly);
    } catch (err) {
      // Returned as an error result rather than thrown: the model can act on a
      // 429 or a validation message, but a transport-level failure it cannot see.
      let message: string = describeError(err);
      // A request the API's own validation refused: hand back the shape it
      // wanted, so the retry is the last one.
      const apiError = (err as { apiError?: { status: number; details?: unknown } }).apiError;
      const details = apiError?.details as Record<string, unknown> | undefined;
      if (apiError?.status === 422 && details && typeof details === "object" && "fields" in details) {
        message += `\n\n${schemaHelp(spec, resolved.op)}`;
      }
      return textResult(message, true);
    }
  });

  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
