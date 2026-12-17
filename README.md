# InvoicePDFs MCP server

Gives an AI agent the InvoicePDFs API as tools: create invoices, quotes,
receipts, purchase orders and other commercial documents as PDFs and
e-invoices, check them for EN 16931 compliance, manage customers, and reach
the rest of the API on demand.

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

Twenty-eight tools. Twenty-three name a common operation outright —
`document_render`, `document_create`, `compliance_check`, `customer_list` and so
on — `document_transition` covers the seven-state document lifecycle through one
`to` argument, `recurring_transition` pauses, resumes or cancels a recurring
schedule, and three reach everything else:

- **`find_operation`** — search all 161 operations by what they do and get the
  full input schema of each match, including which tool runs it.
- **`call_operation`** — run one that only reads (list, get, calculate, validate).
- **`call_write_operation`** — run one that creates, changes, deletes or sends.

Each tool carries a title and one of three marks: **read-only** (lists, gets,
calculations, checks), **destructive** (anything that changes or deletes
something that exists, or sends an email), or neither, for a tool that only adds
something new (a customer, a document, a schedule, a render). Your client can
use the marks to decide what to let through; whether it asks you before a call
is the client's setting, not this server's.

The whole API is reachable; only the common path is listed up front. Every
client caps the tool list (Cursor around 40, Junie 100, Copilot 128), so a
server advertising 161 tools would either break or crowd out every other server
you have connected.

`document_render` renders asynchronously and waits for the result, so it returns
a finished render rather than a queued one. Rendering is CPU-bound and served by
a single worker, so prefer one render at a time over starting many in parallel.

## How it is built

**The tool surface is built from `openapi.json` at startup.** `src/operations.ts`
reads the spec and derives each operation's name, input schema and description;
`src/client.ts` is one executor that can run any of them. Adding an endpoint to
the API adds a working tool with no code change here.

It is built at runtime rather than generated into a committed file on purpose.
The first version of this emitted 16,000 lines of TypeScript that had to be
regenerated and committed whenever the API changed — a second copy of the spec,
with its own way of going stale. Parsing the spec costs about 10ms, once, in a
process that starts once.

Only three things are written by hand:

| File | Why it cannot come from the spec |
|---|---|
| `src/manifest.ts` | Which operations are promoted, and what they are called |
| `src/tools/documentRender.ts` | Async default and poll-until-terminal |
| `src/tools/findOperation.ts` | The search, and the lazy load |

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
