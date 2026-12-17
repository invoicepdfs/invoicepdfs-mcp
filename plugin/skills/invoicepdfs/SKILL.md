---
name: invoicepdfs
description: Make invoices, quotes, receipts, credit notes, purchase orders and other commercial documents with the InvoicePDFs tools, and check e-invoices against EN 16931. Use when the user asks to bill someone, produce a PDF of a commercial document, or check or export an e-invoice (Peppol, XRechnung, Factur-X).
---

# Commercial documents with InvoicePDFs

The InvoicePDFs tools do the arithmetic and the layout. Your job is to collect the
facts and pass them through. Never work out a subtotal, discount, tax or total
yourself and type it into a field: send quantities and unit prices, and read the
totals back from the tool's answer.

## Pick the path

- **One PDF, nothing to keep:** `document_render` with the full document inline.
  It needs no customer or business profile on the account.
- **A document to keep, number, send and mark paid:** the stored path below.
- **Only the numbers:** `document_calculate` returns the totals without drawing
  anything. Use it to show the user the figures before they commit.

## The stored path

1. `business_profile_list` for the seller. If there is none, `business_profile_create`.
2. `customer_list` for the buyer, or `customer_create`.
3. `document_create` with the profile id, customer id, a number, an issue date, a
   currency and the line items. It is a `draft`; `document_update` changes it.
4. `document_transition` to `finalized` when the user is happy. After that it is a
   record and cannot be edited.
5. `document_render_stored` for the PDF. The link it returns is signed and expires.
6. `document_send` emails it, with that render attached. Confirm the recipient
   with the user first: an email cannot be recalled.

`document_transition` also records `sent`, `paid`, `void` and `archived`.
`document_duplicate` copies a document into a new draft to bill the same thing again.

## Money

- Amounts and quantities are decimal strings: `"1200.00"`, `"8.875"`, `"2"`.
- Currency is a three-letter ISO 4217 code.
- If the user gives a total instead of a unit price, ask; do not divide it out.

## E-invoices

1. `compliance_check` against the profile the user names (Peppol BIS, XRechnung,
   EN 16931). It answers with findings; fix exactly what they name and check again.
2. Once it passes, `compliance_xml` for UBL or CII, or `document_render_stored`
   with `format: facturx_pdf` for a Factur-X PDF.

`tax_scheme` has no default. An e-invoice needs it, and it must be `VAT`. Ask the user
rather than assuming it.

## Anything else

Every other API operation is reachable: `find_operation` describes it, then
`call_operation` runs it if it only reads, `call_write_operation` if it changes
something. Confirm with the user before anything that deletes.

## Limits

Over the monthly render quota or the rate limit, a call is refused with 429 and a
reset time. Tell the user when it resets; do not retry in a loop.
