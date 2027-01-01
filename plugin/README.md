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

## Data

The plugin sends data to one place: the InvoicePDFs server at `https://invoicepdfs.com/mcp`.
The skill is text and runs no code.

- **What is sent:** what you ask Claude to put in a document or look up: your business
  details, your customers' names, email and postal addresses, line items, prices and taxes.
  Each call carries the access token from your sign-in.
- **What is kept:** your account, business profiles, customers, documents, and the PDFs and
  e-invoices rendered from them, for as long as your account exists. Each call is also kept in
  your account's API request log with its request and response bodies, as a rolling window of
  your most recent entries.
- **Who else receives it:** the hosting, storage and email providers named in the privacy
  policy. When you ask for a document to be emailed, the recipient's address and the message
  go to the email provider for delivery. Data is stored in the United States.
- **Deletion:** email support@invoicepdfs.com and your account's data is deleted within 30
  days, except where the law requires it to be kept.

The privacy policy has the full list: https://invoicepdfs.com/privacy

## What is in it

- `.mcp.json`: the InvoicePDFs MCP server (remote, streamable HTTP).
- `skills/invoicepdfs`: guidance for making and checking documents with its tools.

## Links

- Guide: https://invoicepdfs.com/docs/guides/mcp/
- Privacy: https://invoicepdfs.com/privacy
- Terms: https://invoicepdfs.com/terms
- Support: support@invoicepdfs.com
