/**
 * One executor for all 161 operations.
 *
 * There is no per-operation code. Everything needed to make the call — method,
 * path, which arguments are path/query/header/body — is read from the spec at
 * startup, so adding an endpoint to the API adds a working tool with no change
 * here.
 */

import { FILENAME_PARAM, type Operation } from "./operations.js";

/**
 * The type an upload is sent as, from its name's extension. The hosted server
 * holds the same table (app/mcp/executor.py), so both send the same thing.
 */
export const MEDIA_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  csv: "text/csv",
  json: "application/json",
  txt: "text/plain",
  xml: "application/xml",
};

export function mediaTypeFor(filename: string): string {
  const dot: number = filename.lastIndexOf(".");
  const extension: string = dot >= 0 ? filename.slice(dot + 1).toLowerCase() : "";
  return MEDIA_TYPES[extension] ?? "application/octet-stream";
}

const BASE64: RegExp = /^[A-Za-z0-9+/]*={0,2}$/;

export interface ApiError {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

/** A picture an operation answered with, and the public link to it if it has one. */
export class ImageAnswer {
  constructor(
    readonly mediaType: string,
    readonly base64: string,
    readonly link: string | null,
  ) {}
}

export class InvoicePdfsClient {
  constructor(
    private readonly apiKey: string,
    // Paths from the spec already carry /api/v1, so the base is the bare host.
    private readonly baseUrl: string = "https://invoicepdfs.com",
    // Sent as User-Agent so the API's analytics can tell this package from the
    // Node SDK, which also runs on fetch and would otherwise read as "node".
    private readonly userAgent: string = "invoicepdfs-mcp",
  ) {}

  async call(
    op: Operation,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    let path: string = op.path;
    const query = new URLSearchParams();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
      "User-Agent": this.userAgent,
    };
    const body: Record<string, unknown> = {};
    const required: string[] =
      ((op.inputSchema as { required?: string[] }).required) ?? [];

    for (const [name, value] of Object.entries(args)) {
      if (value === undefined) continue;
      // A null is "not given" -- except for a required body field, where it is
      // the answer: `issue_document` takes `email: null` to mean "do not email".
      if (value === null && !(op.bodyParams.includes(name) && required.includes(name))) {
        continue;
      }

      if (op.pathParams.includes(name)) {
        path = path.replace(`{${name}}`, encodeURIComponent(String(value)));
      } else if (op.queryParams.includes(name)) {
        query.set(name, String(value));
      } else if (op.headerParams.includes(name)) {
        headers[name] = String(value);
      } else if (op.bodyParams.includes(name) || name === FILENAME_PARAM) {
        body[name] = value;
      }
      // Anything else was refused before this was called (surface.ts resolve).
    }

    const url = `${this.baseUrl}${path}${query.size ? `?${query}` : ""}`;
    // Send the body whenever the operation declares one, even with nothing in
    // it. Several operations take a body whose fields all have defaults --
    // create_document_render is the common one -- so "render with the defaults"
    // sends {}. Omitting it there produced `body: Field required` on exactly
    // the call a model is most likely to make.
    let payload: string | FormData | undefined;
    if (op.bodyEncoding === "multipart") {
      const filename: string = String(body[FILENAME_PARAM] ?? "upload");
      delete body[FILENAME_PARAM];
      const form = new FormData();
      for (const [name, value] of Object.entries(body)) {
        if (op.fileParams.includes(name)) {
          const text: string = String(value).replace(/\s+/g, "");
          if (!BASE64.test(text) || text.length % 4 !== 0) {
            throw Object.assign(new Error(`invalid_file: \`${name}\` is not valid base64`), {
              apiError: {
                status: 400,
                code: "invalid_file",
                message: `\`${name}\` is not valid base64`,
              } satisfies ApiError,
            });
          }
          const bytes: Buffer = Buffer.from(text, "base64");
          form.set(name, new Blob([bytes], { type: mediaTypeFor(filename) }), filename);
        } else {
          form.set(name, String(value));
        }
      }
      payload = form; // fetch sets the multipart Content-Type with its boundary
    } else if (op.hasBody) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }

    const response: Response = await fetch(url, {
      method: op.method.toUpperCase(),
      headers,
      ...(payload !== undefined ? { body: payload } : {}),
    });

    const mediaType: string = (response.headers.get("content-type") ?? "").split(";")[0]!;
    if (response.ok && mediaType.startsWith("image/")) {
      return new ImageAnswer(
        mediaType,
        Buffer.from(await response.arrayBuffer()).toString("base64"),
        response.headers.get("content-location"),
      );
    }

    const text: string = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // A non-JSON body is worth surfacing verbatim rather than masking as a
      // parse failure — it is usually a proxy error page.
    }

    if (!response.ok) {
      const envelope = (parsed as { error?: Partial<ApiError> })?.error ?? {};
      const error: ApiError = {
        status: response.status,
        code: envelope.code ?? "http_error",
        message: envelope.message ?? `HTTP ${response.status}`,
        details: envelope.details,
      };
      throw Object.assign(new Error(`${error.code}: ${error.message}`), {
        apiError: error,
      });
    }

    return parsed;
  }
}

/**
 * The error, shaped for a model: what happened and when retrying will work.
 *
 * Branches on the code, not the status: a 429 is either the per-second rate
 * limit (retry in about a second) or the monthly quota (retry after the reset,
 * possibly weeks away). Telling a model to "retry in a moment" on the second
 * sends it into a loop, so the API's own message and details — which carry the
 * reset time — always reach it.
 */
export function describeError(err: unknown): string {
  const apiError = (err as { apiError?: ApiError })?.apiError;
  if (!apiError) return err instanceof Error ? err.message : String(err);

  const detail: string = apiError.details
    ? `\n\nDetails: ${JSON.stringify(apiError.details)}`
    : "";
  // A 429 with no JSON envelope (a proxy or edge in front of the API) is a
  // rate limit too, and still needs the don't-fan-out guidance.
  if (
    apiError.code === "rate_limited" ||
    (apiError.status === 429 && apiError.code === "http_error")
  ) {
    // The API's own message states the exact wait; a bare 429 has none.
    const when: string =
      apiError.code === "rate_limited"
        ? "Retry the same call after that wait"
        : "Retry the same call after a short wait";
    return (
      `Rate limited (429): ${apiError.message.replace(/\.$/, "")}. ${when} — ` +
      "do not fan out further, and do not treat this as a failure of the " +
      `request itself.${detail}`
    );
  }
  if (apiError.code === "email_not_verified") {
    return (
      `Email not verified (403): ${apiError.message} Retrying will not help until the ` +
      `account holder has done that, so tell them.${detail}`
    );
  }
  return `${apiError.code} (HTTP ${apiError.status}): ${apiError.message}${detail}`;
}
