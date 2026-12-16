import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { describeOutput, groupTraces } from "./diagnostics.js";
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

test("trace view isolates concurrent requests, omits debug data and ignores incomplete lines", () => {
  const a = { id: "abcd1234", event: "start", rawShape: "hidden", detail: "secret", query: "private" };
  const b = { id: "abcd1235", event: "research-policy", reason: "offline" };
  const traces = groupTraces([a, b, { ...a, event: "finish", citedCount: 3 }].map((e) => JSON.stringify(e)).join("\n") + "\n{");
  assert.equal(traces.length, 2);
  assert.equal(traces[0].events[0].reason, "offline");
  assert.equal(traces[1].events[1].citedCount, 3);
  assert.doesNotMatch(JSON.stringify(traces), /hidden|secret|private/);
});
