/**
 * The API version this package records is the one its bundled spec declares,
 * in the README and in server.json's publisher metadata.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { specPath } from "../src/operations.ts";

const root: string = join(dirname(fileURLToPath(import.meta.url)), "..");
const specVersion: string = JSON.parse(readFileSync(specPath(), "utf8")).info.version;

test("server.json records the bundled API version", () => {
  const server = JSON.parse(readFileSync(join(root, "server.json"), "utf8"));
  const recorded: unknown =
    server._meta?.["io.modelcontextprotocol.registry/publisher-provided"]?.apiVersion;
  assert.equal(recorded, specVersion, "set _meta apiVersion in mcp/server.json");
});

test("the README names the bundled API version", () => {
  const readme: string = readFileSync(join(root, "README.md"), "utf8");
  assert.match(
    readme,
    new RegExp(`\\*\\*API version ${specVersion.replaceAll(".", "\\.")}\\.\\*\\*`),
    "update the API version line in mcp/README.md",
  );
});
