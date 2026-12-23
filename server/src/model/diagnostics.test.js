import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { describeOutput } from "./diagnostics.js";
import { parseModelJson } from "./model-json.js";

test("parse diagnostics distinguish syntax, shape, schema and SDK changes without retaining values", () => {
  const text = '{"private":"手机123456789","x":}';
  const schema = z.object({ required: z.string() });
  const stats = describeOutput(text, text + " extra", true);
  assert.equal(stats.matchesRaw, false);
  assert.throws(() => parseModelJson(text, schema, stats, true), SyntaxError);
  assert.equal(stats.stage, "json");
  assert.equal(stats.offset, text.length - 1);
  assert.ok(stats.errorShape);
  assert.doesNotMatch(JSON.stringify(stats), /private|手机|123456789|extra/);
  assert.equal(describeOutput(text, text, false).rawShape, undefined);
  const normal = {};
  assert.throws(() => parseModelJson("{}", schema, normal), z.ZodError);
  assert.equal(normal.stage, "schema");
  const empty = {};
  assert.throws(() => parseModelJson("", schema, empty), SyntaxError);
  assert.equal(empty.syntax, "empty");
  assert.equal(empty.errorShape, undefined);
});
