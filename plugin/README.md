# InvoicePDFs plugin for Claude

Make invoices, quotes, receipts, credit notes, purchase orders and other commercial
documents from a conversation, and check e-invoices against the published EN 16931,
Peppol BIS and XRechnung rules.

The plugin connects Claude to the hosted InvoicePDFs MCP server at
`https://invoicepdfs.com/mcp` and adds a skill that tells Claude how to use it well:
which tool to pick, the order of the stored-document lifecycle, and why it must never
compute a total itself. The server does every subtotal, discount, tax and total in
Decimal, and a fixed template draws the PDF, so the numbers do not depend on the model.

## Setup

In Claude Code:

```
/plugin install invoicepdfs --marketplace invoicepdfs/invoicepdfs-mcp
```

Then sign in to InvoicePDFs when Claude asks. Sign-in is OAuth;
there is no API key to paste. The free plan includes every feature and 100,000 renders
a month, with no credit card.

## What is in it

- `.mcp.json`: the InvoicePDFs MCP server (remote, streamable HTTP).
- `skills/invoicepdfs`: guidance for making and checking documents with its tools.

## Links

- Guide: https://invoicepdfs.com/docs/guides/mcp/
- Privacy: https://invoicepdfs.com/privacy
- Terms: https://invoicepdfs.com/terms
- Support: support@invoicepdfs.com
