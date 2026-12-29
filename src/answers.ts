/**
 * What an answer about templates says beyond the API's own body. The hosted
 * server does the same (app/mcp/answers.py), with the same words (`notes` in
 * manifest.json).
 */

import { note } from "./manifest.js";

type Row = Record<string, unknown>;

/** A list up to this long is answered in full, picture links included. */
export const FULL_ROWS: number = 25;
const SHORT_FIELDS: readonly string[] = ["template_id", "name", "description", "category"];
const SAVES_A_TEMPLATE: ReadonlySet<string> = new Set([
  "create_template",
  "update_template",
  "duplicate_template",
  "restore_template_version",
]);
const TAKES_A_TEMPLATE: ReadonlySet<string> = new Set([
  "create_document",
  "update_document",
  "create_document_render",
  "render_document",
  "create_template",
]);

function isObject(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rowsOf(payload: unknown): Row[] {
  return isObject(payload) && Array.isArray(payload.data) ? (payload.data as Row[]) : [];
}

/** `document_render` answers `{render}` here, where the API answers `{data}`. */
function dataOf(payload: unknown): Row {
  const data: unknown = isObject(payload) ? (payload.data ?? payload.render) : undefined;
  return isObject(data) ? data : {};
}

/** A long gallery list with one short design a line, or null to answer in full. */
export function shortTemplateList(operationId: string, payload: unknown): string | null {
  const rows: Row[] = rowsOf(payload);
  if (operationId !== "list_templates" || rows.length <= FULL_ROWS) return null;
  return rows
    .map((row) => JSON.stringify(Object.fromEntries(SHORT_FIELDS.map((k) => [k, row[k]]))))
    .join("\n");
}

function plain(templateId: string): string {
  return templateId.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^tpl_/, "");
}

function askedFor(args: Row): string | null {
  const inline: unknown = isObject(args.template) ? args.template.id : undefined;
  const asked: unknown = args.template_id || args.base_template_id || inline;
  return typeof asked === "string" ? asked : null;
}

/** The next steps that follow this answer, most often none. */
export function templateNotes(
  operationId: string,
  args: Row,
  payload: unknown,
  readOnly: boolean,
): string[] {
  const notes: string[] = [];
  const data: Row = dataOf(payload);
  if (operationId === "list_templates") {
    const rows: Row[] = rowsOf(payload);
    if (rows.length === 0) return [note("template_list_empty")];
    if (rows.length > FULL_ROWS) notes.push(note("template_list_short"));
    if (!readOnly) notes.push(note("template_list"));
  } else if (operationId === "get_template" && !readOnly) {
    notes.push(note("template_settings", { template_id: String(data.template_id) }));
  }
  if (TAKES_A_TEMPLATE.has(operationId)) {
    const asked: string | null = askedFor(args);
    const used: unknown = data.base_template_id || data.template_id;
    if (asked && typeof used === "string" && plain(asked) !== plain(used)) {
      notes.push(note("template_missing", { asked, template_id: used }));
    }
  }
  if (SAVES_A_TEMPLATE.has(operationId) && data.id) {
    notes.push(note("template_saved", { template_id: String(data.id) }));
  }
  return notes;
}
