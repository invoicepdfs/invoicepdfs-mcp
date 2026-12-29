/**
 * The tool surface as a product decision: which tools exist, the risk class
 * each holds, and the operations (actions) each runs.
 *
 * The data lives in `manifest.json`, not here, because the hosted server
 * (`app/mcp/` in the API repo) serves the same tools and two copies of a
 * product decision drift. This file is the typed reader for it.
 *
 * One tool per product area and risk class — 26 tools over every public
 * operation that a model can use. Every client caps the tool list (Cursor is
 * around 40), so one tool per operation is not an option; and a generic
 * "run any operation" tool is not either, because it hides what a server can
 * do from review and cannot carry an honest read-only or destructive hint.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type RiskName = "read" | "create" | "change" | "outbound";

/** A risk class and the MCP hints every tool holding it carries. */
export interface Risk {
  verb: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  openWorldHint: boolean;
}

export interface ToolSpec {
  name: string;
  risk: RiskName;
  title: string;
  intro: string;
  note: string;
  next: string;
  /** Operation ids, in the order the tool lists them. */
  actions: string[];
  /** Several actions: the tool takes `{action, params}`. One: a flat schema. */
  grouped: boolean;
}

interface ManifestTool {
  risk: RiskName;
  title?: string;
  subject?: string;
  intro?: string;
  note?: string;
  next?: string;
  actions: string[];
}

export interface PromptArgument {
  name: string;
  description: string;
  required: boolean;
  /** Stands in for an optional argument left out. */
  ifMissing?: string;
  /** Used by the tests only; never sent to a client. */
  example: string;
}

interface ManifestPrompt {
  title: string;
  description: string;
  tools: string[];
  arguments: PromptArgument[];
  lines: string[];
}

export interface PromptSpec {
  name: string;
  title: string;
  description: string;
  tools: string[];
  arguments: PromptArgument[];
  text: string;
}

interface Manifest {
  instructions: string;
  risks: Record<RiskName, Risk>;
  readOnlyPost: string[];
  notes: Record<string, string>;
  tools: Record<string, ManifestTool>;
  prompts: Record<string, ManifestPrompt>;
  excluded: Record<string, string>;
}

/**
 * Next to the package, the same shape as the spec loader in operations.ts —
 * one level up from both `dist/` and `src/`.
 */
function load(): Manifest {
  const here: string = dirname(fileURLToPath(import.meta.url));
  return JSON.parse(
    readFileSync(join(here, "..", "manifest.json"), "utf8"),
  ) as Manifest;
}

const manifest: Manifest = load();

/** A next step added to an answer. See `$notesComment` in the JSON. */
export function note(name: string, values: Record<string, string> = {}): string {
  return manifest.notes[name]!.replace(/\{(\w+)\}/g, (_: string, key: string) => values[key]!);
}

export const RISKS: Record<RiskName, Risk> = manifest.risks;

/** The server-level instructions every client receives at initialize. */
export const INSTRUCTIONS: string = manifest.instructions;

/** Every tool, in manifest order. */
export const TOOLS: ToolSpec[] = Object.entries(manifest.tools).map(([name, t]) => ({
  name,
  risk: t.risk,
  title: t.title || `${RISKS[t.risk].verb} ${t.subject}`,
  intro: t.intro ?? "",
  note: t.note ?? "",
  next: t.next ?? "",
  actions: t.actions,
  grouped: t.actions.length > 1,
}));

/** Operation id -> the one tool that runs it. */
export const ACTION_OWNERS: Record<string, string> = Object.fromEntries(
  TOOLS.flatMap((t) => t.actions.map((a) => [a, t.name])),
);

/**
 * POST operations that compute and answer without creating anything or using
 * a render — the only POSTs a `read` tool may hold.
 */
export const READ_ONLY_POST: ReadonlySet<string> = new Set(manifest.readOnlyPost);

/** Public operations deliberately offered as no tool, with the reason. */
export const EXCLUDED: Record<string, string> = manifest.excluded;

/** Every prompt, in manifest order. */
export const PROMPTS: PromptSpec[] = Object.entries(manifest.prompts).map(([name, p]) => ({
  name,
  title: p.title,
  description: p.description,
  tools: p.tools,
  arguments: p.arguments,
  text: p.lines.join("\n"),
}));

/** Prompts that name only read tools: the ones a read-only server offers. */
export function promptsFor(readOnly: boolean): PromptSpec[] {
  return PROMPTS.filter(
    (p) => !readOnly || p.tools.every((t) => manifest.tools[t]?.risk === "read"),
  );
}

export class PromptArgumentError extends Error {}

/**
 * The prompt's text with the caller's arguments in place, in one pass, so a
 * value that itself contains `{name}` is left as written. A fence line grows
 * past the longest run of backticks in any value, so a value cannot close the
 * fence it sits in.
 */
export function renderPrompt(spec: PromptSpec, args: Record<string, string | undefined>): string {
  const values: Record<string, string> = {};
  for (const arg of spec.arguments) {
    const given: string = (args[arg.name] ?? "").trim();
    if (!given && arg.required) {
      throw new PromptArgumentError(
        `Prompt '${spec.name}' needs '${arg.name}': ${arg.description}`,
      );
    }
    values[arg.name] = given || (arg.ifMissing ?? "");
  }
  const longest: number = Math.max(
    0,
    ...Object.values(values).flatMap((value: string) =>
      (value.match(/`+/g) ?? []).map((run: string) => run.length),
    ),
  );
  const text: string = spec.text.replace(/^```$/gm, "`".repeat(Math.max(3, longest + 1)));
  return text.replace(/\{(\w+)\}/g, (match: string, key: string) =>
    Object.hasOwn(values, key) ? values[key] : match,
  );
}

/** A prompt as `prompts/list` shows it: no examples, no tool list. */
export function listedPrompt(spec: PromptSpec) {
  return {
    name: spec.name,
    title: spec.title,
    description: spec.description,
    arguments: spec.arguments.map((a) => ({
      name: a.name,
      description: a.description,
      required: a.required,
    })),
  };
}
