---
name: invoicepdfs
description: Make invoices, quotes, receipts, credit notes, purchase orders and other commercial documents with the InvoicePDFs tools, and check e-invoices against EN 16931. Use when the user asks to bill someone, produce a PDF of a commercial document, or check or export an e-invoice (Peppol, XRechnung, Factur-X).
---

# Commercial documents with InvoicePDFs

The InvoicePDFs tools do the arithmetic and the layout. Your job is to collect the
facts and pass them through. Never work out a subtotal, discount, tax or total
yourself and type it into a field: send quantities and unit prices, and read the
totals back from the tool's answer.

## How the tools are shaped

Each tool covers one area and one kind of action: `setup_read` finds customers
and business profiles, `setup_create` adds them, `document_create` stores and
renders documents, and so on. A tool with several operations takes `action` (an
operation name from its description) and `params` (that operation's fields). If
`params` is wrong, nothing runs and the error returns the exact schema: fix what
it names and call again.

## Pick the path

- **One PDF, nothing to keep:** `document_render` with the full document inline.
  It needs no customer or business profile on the account.
- **A document to keep, number, send and mark paid:** the stored path below.
- **Only the numbers:** `document_check` with `calculate_document` returns the
  totals without drawing anything. Use it to show the user the figures before
  they commit.

## The stored path

1. `setup_read` with `list_business_profiles` for the seller, and
   `list_customers` for the buyer, each with `search` set to a name or email.
   If either is missing, `setup_create` with `create_business_profile` or
   `create_customer`. Each create makes a new one, so look first.
2. `document_create` with `create_document`: the profile id, the customer id,
   an issue date, a currency and the line items. Leave `number` out and the
   next one in the account's sequence is taken (`INV-0001`, `INV-0002`, …). It
   is a `draft`;
   `document_change` with `update_document` edits it.
3. `document_create` with `create_document_render` for a preview, and give the
   user the `download_url`. A draft prints as "Draft — not payable". The link is
   signed and expires.
4. When the user confirms, `document_issue` with `email: {"to": [...]}`. It
   finalizes the document, renders the final PDF and queues an email of exactly
   that PDF, all or nothing; the document is marked sent once the email goes. Confirm the recipients with the user first: an
   email cannot be recalled. Read back the `payee` it returns, the account the
   PDF asks the customer to pay into. `email: null` finalizes and renders
   without emailing.

`document_transition` records `mark_paid`, `void_document`, `archive_document`
and the other status moves. `document_create` with `duplicate_document` copies a
document into a new draft to bill the same thing again; `document_deliver` with
`send_document` emails a document that was already issued.

## Money

- Amounts and quantities are decimal strings: `"1200.00"`, `"8.875"`, `"2"`.
- Currency is a three-letter ISO 4217 code.
- If the user gives a total instead of a unit price, ask; do not divide it out.

## E-invoices

1. `document_check` with `validate_compliance` against the profile the user
   names (Peppol BIS, XRechnung, EN 16931). It answers with findings; fix exactly
   what they name and check again.
2. Once it passes, `document_check` with `render_document_xml` for UBL or CII, or
   `document_create` with `create_document_render` and `format: facturx_pdf` for
   a Factur-X PDF of a stored document.

`tax_scheme` has no default. An e-invoice needs it, and it must be `VAT`. Ask the user
rather than assuming it.

## Anything else

Branding, templates, recurring schedules, webhooks, payments, usage and API keys
each have their own tools; their descriptions list every operation. Confirm with
the user before anything that deletes.

## Limits

Over the monthly render quota or the rate limit, a call is refused with 429 and a
reset time. Tell the user when it resets; do not retry in a loop.
