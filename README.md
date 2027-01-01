# InvoicePDFs MCP server

Gives an AI agent the InvoicePDFs API as tools: create invoices, quotes,
receipts, purchase orders and other commercial documents as PDFs and
e-invoices, check them for EN 16931 compliance, manage customers, and issue
and email documents.

It is an ordinary HTTPS client of the public API. No database, no extra service
to deploy, nothing added to `render.yaml`. It runs on your machine.

## Use it

Add to your MCP client's configuration — Claude Desktop, Cursor, or anything
else that speaks MCP over stdio:

```json
{
  "mcpServers": {
    "invoicepdfs": {
      "command": "npx",
      "args": ["-y", "@invoicepdfs/mcp"],
      "env": { "INVOICEPDFS_API_KEY": "inv_live_..." }
    }
  }
}
```

Create a key at <https://invoicepdfs.com>. `INVOICEPDFS_BASE_URL` overrides the
host if you are pointing at a local server.

**An API key is not scoped.** Any key you give this server can do anything your
account can, including deleting data. That is a property of the key, not of this
server — there is no narrower credential to hand it. Whether your MCP client asks
you before a call depends on the client and how you set it up.

## What it offers

Twenty-six tools, one per product area and kind of action, covering 135 API
operations: all of them except the two file downloads (a model cannot read a
PDF or ZIP; it gets a download link instead), a duplicate of the template
lookup, and the bulk-import workflow.

| Area | Read | Create | Change | Send |
|---|---|---|---|---|
| Documents | `documents_read`, `document_check` | `document_create`, `document_render` | `document_change`, `document_transition` | `document_issue`, `document_deliver` |
| Customers, sellers, numbering, tax rates | `setup_read` | `setup_create` | `setup_change` | |
| Branding, templates, files | `appearance_read` | `appearance_create` | `appearance_change` | |
| Batches, recurring schedules, jobs | `automation_read` | `automation_create` | `automation_change` | |
| Webhooks | `webhooks_read` | `webhooks_create` | `webhooks_change` | `webhooks_deliver` |
| Account, usage, logs | `account_read` | | | |
| API keys | `api_keys_read` | `api_keys_create` | `api_keys_change` | |
| Reference data | `reference_read` | | | |

A tool with several operations takes `action` (the operation's name, from the
tool's list) and `params` (that operation's fields). Its description lists every
action with what it needs. If `params` does not fit the action, nothing runs and
the error carries the action's full JSON schema, so one retry fixes it. The most
common jobs, `document_render` and `document_issue`, take their operation's own
fields directly.

Every operation in a tool is the same kind of action, so the tool's marks are
true for all of them: **read** tools are marked read-only; **create** tools only
add something new and are marked neither read-only nor destructive; **change**
tools (updates, deletes, status moves) are marked destructive; **send** tools,
which email a person or call a webhook, are marked destructive and open-world.
Your client can use the marks to decide what to let through; whether it asks you
before a call is the client's setting, not this server's.

Set `INVOICEPDFS_READ_ONLY=1` to serve only the nine read tools. The hosted
server offers the same at `https://invoicepdfs.com/mcp/readonly`.

The server also sends instructions when a client connects: how to invoice a
customer from start to finish — find or create the seller and the buyer, create
the invoice, share a preview PDF, and issue it once the user confirms.

`document_render` renders asynchronously and waits for the result, so it returns
a finished render rather than a queued one. Rendering is CPU-bound, so prefer one
render at a time over starting many in parallel.

## How it is built

**API version 0.4.0.** The package bundles the spec of InvoicePDFs API
0.4.0, the same number `server.json` records under `_meta`. `npm test` fails
when either disagrees with the bundled `openapi.json`.

**The tool surface is built from `openapi.json` and `manifest.json` at startup.**
`src/operations.ts` reads the spec and derives each operation's input schema,
description and HTTP call; `src/client.ts` is one executor that can run any of
them; `src/surface.ts` assembles the 26 tools. `manifest.json` says which tools
exist, the kind of action each holds, and which operations it runs; the hosted
server reads the same file, and both are tested against
`test/surface.snapshot.json`, so the two cannot offer different tools.

It is built at runtime rather than generated into a committed file on purpose.
The first version of this emitted 16,000 lines of TypeScript that had to be
regenerated and committed whenever the API changed — a second copy of the spec,
with its own way of going stale. Parsing the spec costs about 10ms, once, in a
process that starts once.

Only two things are written by hand:

| File | Why it cannot come from the spec |
|---|---|
| `manifest.json` | Which tools exist, the kind of action each holds, and a line of framing each |
| `src/tools/documentRender.ts` | Async default and poll-until-terminal |

Tool descriptions come from the API's handler docstrings, through the spec. They
are not written here, because prose about an operation kept in two places drifts.

## Develop

```bash
npm install
npm test        # drift and tool-surface checks
npm run build   # compiles
npm pack        # vendors openapi.json into the tarball, then cleans up
```

**This repository is generated.** The source lives in the InvoicePDFs API
monorepo under `mcp/`, and every commit here is a sync from there — so a change
made in this repository is overwritten by the next one. Open an issue instead
and it gets made where it survives.

The reason for the split is that the two things want different homes. The code
belongs next to the API it describes: tool descriptions are the API handlers'
own docstrings, and `npm test` fails when the manifest names an operation the
spec no longer has, which is a guard that only works if it runs in the pull
request that renames the handler. The *package* belongs in a public repository,
because npm build provenance requires one, and because a registry listing with
no readable source behind it is worth less.

So the drift guard runs upstream on every API change, and this repository
publishes.
