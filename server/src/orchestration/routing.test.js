import test from "node:test";
import assert from "node:assert/strict";
import { routeModel, needsResearch } from "./routing.js";
import { resolveEnv } from "../model/env.js";
import { modelProviderOptions, modelThinking } from "../model/model-json.js";
import { compactWorkspace } from "./turns.js";

const env = resolveEnv({ WHICHWAY_AI_REASONING_EFFORT: "high", WHICHWAY_AI_STRONG_REASONING_EFFORT: "max" });
const request = (text, workspace = { formed: true }) => ({ trigger: { type: "chat", text }, workspace });
test("reasoning tiers support provider extensions and reject typos", () => {
  for (const effort of ["low", "medium", "high", "xhigh", "max"]) {
    const e = resolveEnv({ WHICHWAY_AI_REASONING_EFFORT: effort });
    assert.equal(modelProviderOptions(e).custom.reasoningEffort, effort);
    assert.equal(modelThinking(e).reasoning_effort, effort);
  }
  assert.throws(() => resolveEnv({ WHICHWAY_AI_REASONING_EFFORT: "higher" }));
});
test("routing distinguishes followups, drafts and complex comparisons", () => {
  assert.equal(routeModel(request("升学", { formed: false, coldStartTurns: 1 }), env).tier, "light");
  assert.equal(routeModel(request("升学", { formed: false, coldStartTurns: 2 }), env).reasoningEffort, "low");
  assert.equal(routeModel(request("解释一下"), env).reasoningEffort, "medium");
  assert.equal(routeModel(request("比较利弊"), env).reasoningEffort, "max");
  assert.equal(needsResearch(request("不要联网查证政策")), false);
  assert.equal(needsResearch(request("查一下学校官网")), true);
  assert.equal(needsResearch({ trigger: { type: "fact-batch", answers: [{ value: "只考虑杭州" }] } }), false);
});
test("older cited sources survive context trimming", () => {
  const w = {
    sources: Array.from({ length: 12 }, (_, id) => ({ id, text: "x".repeat(500) })),
    cells: [{ sourceIds: [0] }],
  };
  const reduced = compactWorkspace(w, { type: "chat" });
  assert.equal(reduced.sources.length, 9);
  assert.equal(reduced.sources[0].id, 0);
  assert.equal(reduced.sources[0].text.length, 360);
  assert.equal(w.sources[0].text.length, 500);
});
