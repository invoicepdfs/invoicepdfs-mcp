/**
 * What the executor puts on the wire for the shapes the old surface never sent:
 * a multipart upload built from base64, and a required field whose null is the
 * answer. A throwaway HTTP server stands in for the API, as in ratelimit.test.ts.
 */

import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";

import { ImageAnswer, InvoicePdfsClient, mediaTypeFor } from "../src/client.ts";
import { BY_ID } from "../src/operations.ts";

let server: Server;
let baseUrl: string;
let last: { url: string; type: string; body: string } = { url: "", type: "", body: "" };

before(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      last = {
        url: req.url!,
        type: String(req.headers["content-type"] ?? ""),
        body: Buffer.concat(chunks).toString("latin1"),
      };
      if (req.url!.endsWith("/preview")) {
        res.writeHead(200, { "Content-Type": "image/webp", "Content-Location": "https://x.test/a.webp" });
        res.end(Buffer.from([0x52, 0x49, 0xff, 0x00]));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"data":{}}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (typeof address === "string" || address === null) throw new Error("no port");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(() => {
  server.close();
});

const client = () => new InvoicePdfsClient("inv_live_test_not_a_real_key", baseUrl);

test("an upload is sent as a multipart file with the type its name implies", async () => {
  const png: Buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  await client().call(BY_ID.upload_branding_logo, {
    profile_id: "brand_1",
    file: png.toString("base64"),
    filename: "logo.png",
  });
  assert.equal(last.url, "/api/v1/branding-profiles/brand_1/logo");
  assert.match(last.type, /^multipart\/form-data; boundary=/);
  assert.match(last.body, /name="file"; filename="logo\.png"/);
  assert.match(last.body, /Content-Type: image\/png/);
  assert.ok(last.body.includes(png.toString("latin1")), "the decoded bytes are sent");
});

test("bad base64 is refused before anything is sent", async () => {
  last = { url: "", type: "", body: "" };
  await assert.rejects(
    client().call(BY_ID.upload_file, { file: "not base64!!", filename: "a.pdf" }),
    /not valid base64/,
  );
  assert.equal(last.url, "", "nothing reached the API");
});

test("a required null body field is sent as null; an optional one is dropped", async () => {
  await client().call(BY_ID.issue_document, { document_id: "doc_1", email: null, render: null });
  assert.equal(last.url, "/api/v1/documents/doc_1/issue");
  assert.deepEqual(JSON.parse(last.body), { email: null });
});

test("media types come from the extension", () => {
  assert.equal(mediaTypeFor("Logo.JPG"), "image/jpeg");
  assert.equal(mediaTypeFor("noext"), "application/octet-stream");
});

test("a picture comes back whole, with its public link", async () => {
  const answer: unknown = await client().call(BY_ID.get_template_preview, {
    template_id: "tpl_graphite",
  });
  assert.ok(answer instanceof ImageAnswer);
  assert.equal(answer.mediaType, "image/webp");
  assert.equal(answer.base64, Buffer.from([0x52, 0x49, 0xff, 0x00]).toString("base64"));
  assert.equal(answer.link, "https://x.test/a.webp");
});
