import test from "node:test";
import assert from "node:assert/strict";
import { routeModel, needsResearch } from "./routing.js";
import { resolveEnv } from "../model/env.js";
import { modelProviderOptions, modelThinking } from "../model/model-json.js";
import { personalGap } from "../guidance/index.js";
import { completeTurn } from "./complete-turn.js";
import { compactWorkspace, researchTurn } from "./turns.js";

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
  assert.equal(routeModel(request("升学", { formed: false, coldStartTurns: 1 }), env).tier, "standard");
  assert.equal(routeModel(request("升学", { formed: false, coldStartTurns: 2 }), env).reasoningEffort, "low");
  assert.equal(routeModel(request("解释一下"), env).reasoningEffort, "medium");
  assert.equal(routeModel(request("比较利弊"), env).reasoningEffort, "max");
  assert.equal(routeModel(request("不用查资料，直接给我一个不超过两小时的安排，说明取舍。"), env).reasoningEffort, "medium");
  assert.equal(routeModel(request("不用查资料，深入比较两种工作安排，说明取舍。"), env).reasoningEffort, "max");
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

test("隐含的公开资格需要开放检索，禁止联网优先于语境", () => {
  for (const question of [
    "浙大真的有适合我的非全计算机项目吗？我听说软件工程只有全日制，能不能直接报？",
    "今年是否仍适用？",
    "是否开设晚班？",
    "能否报考？",
  ]) {
    assert.ok(needsResearch(request(question)));
    assert.equal(routeModel(request(question), env).reasoningEffort, "high");
  }
  for (const text of ["不用联网，只算薪资差", "不需要上网查学费", "别搜官网", "无需检索报名要求"]) {
    assert.equal(needsResearch({ trigger: { type: "chat", text, context: {} } }), false);
  }
  assert.equal(needsResearch(request("我能不能接受加班？")), false);
  assert.equal(
    needsResearch({ trigger: { type: "fact-batch", answers: [{ value: "政策" }, { value: "不要查" }] } }),
    false,
  );
});

test("主动查证的强度上限保留更低设置", () => {
  for (const [configured, expected] of [
    ["off", "off"],
    ["low", "low"],
    ["medium", "medium"],
    ["high", "high"],
    ["xhigh", "high"],
    ["max", "high"],
  ]) {
    const profile = resolveEnv({ WHICHWAY_AI_STRONG_REASONING_EFFORT: configured });
    const route = routeModel({ workspace: { formed: true }, trigger: { type: "research" } }, profile);
    assert.equal(route.tier, "strong");
    assert.equal(route.reasoningEffort, expected);
  }
});

test("已知的工时、到校、住宿条件不再触发对应首题", () => {
  for (const [text, answer, focus] of [
    ["月薪高但担心加班", "最多每周50小时", "工时上限"],
    ["在职考虑非全硕士", "工作日不能到校", "到校时间"],
    ["预算含学费和生活费", "住校", "住宿安排"],
  ]) {
    assert.equal(personalGap(text).focus, focus);
    assert.equal(personalGap(text + answer), undefined);
  }
});

test("引用已有金额核实行动时保留具体卡片", () => {
  const card = {
    kind: "choice",
    purpose: "decision",
    question: "预算35万，先核实哪笔费用？",
    options: [
      { id: "rent", label: "住宿" },
      { id: "fee", label: "学费" },
    ],
  };
  const result = completeTurn(
    { card },
    { workspace: { formed: true }, trigger: { type: "fact-batch", answers: [{ value: "35万" }] } },
  );
  assert.equal(result.card.question, card.question);
});

test("主动查证重试只复用本轮资料，保留强度与时间上限", async (t) => {
  const profile = resolveEnv({
    WHICHWAY_AI_BASE_URL: "https://model.example.org",
    WHICHWAY_AI_MODEL: "example",
    WHICHWAY_AI_REASONING_EFFORT: "high",
    WHICHWAY_AI_STRONG_REASONING_EFFORT: "max",
    TENCENTCLOUD_WSA_APIKEY: "test",
  });
  const request = { workspace: { formed: true }, trigger: { type: "research" }, revision: "2" };
  const calls = [];
  let searches = 0;
  let attempts = 0;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url !== profile.chatURL) {
      searches++;
      return Response.json({
        Response: { Pages: [{ title: "招生", url: "https://school.example.org", passage: "学校专业目录" }] },
      });
    }
    const body = JSON.parse(opts.body);
    const input = JSON.parse(body.messages[1].content);
    assert.ok(!("temperature" in body));
    assert.ok(body.max_tokens >= 4096);
    calls.push([body.reasoning_effort, body.max_tokens, opts.signal]);
    let output;
    if (!input.sources) output = { queries: [{ tool: "global_search", query: "招生目录" }] };
    else if (input.queries) output = { rows: ["1A1"] };
    else {
      attempts++;
      if (attempts === 1) return new Response(null, { status: 503 });
      output = { copilot: { text: "待核实", sourceIds: [input.sources[0].id, "unknown"] } };
    }
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(output) } }] });
  });
  const result = await researchTurn(request, routeModel(request, profile), AbortSignal.timeout(5000), {});
  assert.equal(searches, 1);
  assert.equal(attempts, 2);
  assert.equal(calls[0][0], "medium");
  assert.deepEqual(
    calls.slice(-2).map((c) => c.slice(0, 2)),
    [
      ["high", 4096],
      ["high", 4096],
    ],
  );
  assert.equal(calls.at(-1)[2], calls.at(-2)[2]);
  assert.deepEqual(result.copilot.citedIds, [result.copilot.sources[0].id]);
});
