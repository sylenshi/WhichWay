import test from "node:test";
import assert from "node:assert/strict";
import { initialPanel } from "./initial-panel.js";
import { requestSchema } from "../model/schema.js";

const env = { model: "standard", tier: "standard", profiles: { strong: { model: "strong", tier: "strong" } } };
const request = requestSchema.parse({
  trigger: { type: "guide-start", initialPanel: true }, revision: "2",
  workspace: {
    formed: true, guided: true, goal: "", title: "实习取舍", chat: [{ who: "you", text: "实习方向" }],
    candidates: [{ id: "a", label: "留任" }, { id: "b", label: "转组" }],
    criteria: [{ id: "x", label: "成长" }],
    sources: [{ id: "s", title: "岗位", text: "参与项目", kind: "公告", url: "https://example.org/job" }],
  },
});
const plan = { stageGuide: { current: "评估转组收益", next: "核实独立项目机会" }, dilemma: "方向", constraints: [], tradeoffs: ["项目机会"], personalGap: "优先级", template: "matrix", queries: [] };
const reply = (data) => Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });

test("strong analysis precedes two concurrent standard calls with shared evidence and validated matrix", async (t) => {
  assert.equal(request.trigger.initialPanel, true);
  const calls = [];
  const release = Promise.withResolvers();
  const stages = [];
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
    const { model, messages } = JSON.parse(body);
    const input = JSON.parse(messages[1].content);
    calls.push({ model, input });
    if (model === "strong") return reply(plan);
    await release.promise;
    if (input.template) {
      const cell = { candidateId: "a", criterionId: "x", text: "可争取独立项目", check: "询问导师", refs: ["s", "bad"] };
      return reply({ cells: [cell, cell, { ...cell, candidateId: "bad" }, { ...cell, candidateId: "b", refs: ["bad"] }] });
    }
    return reply({ question: "更希望改善哪一点？", explanation: "决定是否要换组", focus: "目标", options: ["项目深度", "方向"] });
  });
  const memoryContext = { revision: 2, entries: [{ section: "偏好", text: "通勤最多45分钟" }] };
  const work = initialPanel({ ...request, workspace: { ...request.workspace, memoryContext } }, env, AbortSignal.timeout(3000), {}, (stage) => stages.push(stage));
  await new Promise((resolve) => setImmediate(resolve));
  release.resolve();
  assert.deepEqual(calls.map((item) => item.model), ["strong", "standard", "standard"]);
  const result = await work;
  for (const { input } of calls) assert.deepEqual(input.memoryContext, memoryContext);
  assert.deepEqual(calls[1].input.analysis, calls[2].input.initialAnalysis);
  for (const { input } of calls.slice(1)) assert.equal(input.sources[0].id, "s");
  assert.deepEqual(result.stageGuide, plan.stageGuide);
  assert.equal(result.card.questions[0].focus, "decision-goal");
  assert.equal(result.card.questions[0].options[1].label, "方向");
  assert.equal(result.initialCanvas.preliminary.length, 1);
  assert.deepEqual(result.initialCanvas.preliminary[0].refs, ["s"]);
  assert.deepEqual(stages, ["analyzing", "planning", "generating", "checking"]);
  assert.equal(result.tableProposals, undefined);
});

test("a missing analysis can recover the stage guide from the first question", async (t) => {
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
    const { model, messages } = JSON.parse(body);
    if (model === "strong") return new Response("", { status: 503 });
    if (JSON.parse(messages[1].content).template) return reply({ cells: [] });
    return reply({ question: "有独立项目吗？", explanation: "决定转组收益", focus: "项目", stageGuide: plan.stageGuide });
  });
  const result = await initialPanel(request, env, AbortSignal.timeout(3000), {});
  assert.deepEqual(result.stageGuide, plan.stageGuide);
});

test("a question failure still delivers the independent board and a usable fact question", async (t) => {
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
    const { model, messages } = JSON.parse(body);
    if (model === "strong") return reply({ ...plan, template: "factors" });
    if (!JSON.parse(messages[1].content).template) return new Response("", { status: 503 });
    return reply({ title: "方向", items: [{ label: "项目", text: "比较项目责任", refs: ["s"], basis: "inference" }] });
  });
  const result = await initialPanel({ ...request, workspace: { ...request.workspace, goal: "学习" } },
    env, AbortSignal.timeout(3000), {});
  assert.equal(result.card.questions[0].id, "key-condition");
  assert.equal(result.initialCanvas.template, "factors");
  assert.deepEqual(result.initialCanvas.items[0].refs, ["s"]);
});

test("one public lookup feeds both branches, and a no-search request suppresses it", async (t) => {
  const inputs = [];
  let searches = 0;
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    if (url?.hostname === "open.feedcoopapi.com") {
      searches++;
      return Response.json({ Result: { WebResults: [
        { Title: "项目职责", Url: "https://example.org/project", Summary: "协作开发" },
      ] } });
    }
    const { model, messages } = JSON.parse(body);
    if (model === "strong") return reply({ ...plan, template: "factors", queries: ["实习职责", "实习 职责"] });
    if (model === "light") return reply({ rows: ["1A4"] });
    const input = JSON.parse(messages[1].content);
    inputs.push(input);
    if (input.template) return reply({ title: "条件", items: [
      { label: "职责", text: "了解项目", refs: [input.sources.at(-1).id], basis: "inference" },
    ] });
    return reply({ question: "最想承担什么职责？", explanation: "影响方向", focus: "职责" });
  });
  const config = { ...env, searchKeys: { doubao: "test" }, profiles: { ...env.profiles, light: { model: "light" } } };
  const result = await initialPanel(request, config, AbortSignal.timeout(3000), { id: "public" });
  assert.equal(searches, 1);
  const sourceId = result.copilot.sources[0].id;
  assert.equal(inputs.length, 2);
  for (const input of inputs) assert.equal(input.sources.at(-1).id, sourceId);
  assert.deepEqual(result.initialCanvas.items[0].refs, [sourceId]);
  const workspace = { ...request.workspace, chat: [{ who: "you", text: "不要联网" }] };
  const offline = await initialPanel({ ...request, workspace }, config, AbortSignal.timeout(3000), { id: "offline" });
  assert.equal(searches, 1);
  assert.equal(offline.initialCanvas.progress.searched, false);
});
