import test from "node:test";
import assert from "node:assert/strict";
import { decisionCanvas, reserveQueries, validateItems } from "./canvas.js";
import { availableTemplates } from "./canvas-templates.js";

test("automatic batch has at most 3 unique searches per turn, manual search independent", () => {
  assert.deepEqual(reserveQueries("x", ["学校 申请", "学校申请", "招生", "流程", "章程", "a@b.cn"]), [
    "学校申请",
    "招生",
    "流程",
  ]);
  assert.deepEqual(reserveQueries("x", ["其他"]), []);
  assert.deepEqual(reserveQueries("x", ["核实", "其他"], true), ["核实"]);
  assert.deepEqual(reserveQueries("y", ["我的经历", "手机号码 123456789", "https://foo.test"]), []);
});

test("invalid evidence is removed and unsupported facts are downgraded", () => {
  const item = { label: "条件", text: "无依据的结论", refs: ["missing"], basis: "fact" };
  const data = { title: "要点", items: [item, { ...item, refs: ["ok", "ok", "missing"] }] };
  const view = validateItems("factors", data, new Set(["ok"]));
  assert.equal(view.items[0].basis, "pending");
  assert.doesNotMatch(view.items[0].text, /无依据的结论/);
  assert.deepEqual(view.items[1].refs, ["ok"]);
  assert.throws(() => validateItems("fork", data, new Set()));
  assert.throws(() => validateItems("tradeoff", data, new Set()));
});

test("template constraints and four actions without duplicate matrix analysis", async (t) => {
  const w = {
    formed: true,
    goal: "求职",
    criteria: [{ label: "成长" }],
    candidates: [{ label: "甲" }, { label: "乙" }],
  };
  assert.ok(!availableTemplates({ ...w, candidates: [] }).includes("matrix"));
  assert.ok(!availableTemplates(w).includes("timeline"));
  assert.equal(availableTemplates({ ...w, goal: "6月之前入职" }).length, 6);
  let plan;
  const analysis = { title: "比较", items: [{ label: "要求", text: "核对条件", basis: "pending", refs: [] }] };
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
    const input = JSON.parse(JSON.parse(body).messages[1].content);
    return Response.json({ choices: [{ message: { content: JSON.stringify(input.allowed ? plan : analysis) } }] });
  });
  const run = (trigger) =>
    decisionCanvas(
      { revision: "1", workspace: w, trigger: { turn: "1", ...trigger } },
      {},
      new AbortController().signal,
      {},
    );
  const matrix = await run({ template: "matrix" });
  assert.equal(matrix.action, "switch");
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(matrix.canvas.items, []);
  for (const action of ["hide", "keep", "update", "switch"]) {
    plan = { action, template: "matrix", queries: [] };
    assert.equal((await run({ previous: action === "switch" ? "risks" : "matrix" })).action, action);
  }
  plan = { action: "hide", template: "risks", queries: [] };
  assert.equal((await run({ auto: true, template: "matrix", previous: "matrix" })).action, "update");
  assert.equal((await run({ template: "timeline" })).action, "hide");
});

test("preparation only plans and the selected template skips a second planning call", async (t) => {
  const inputs = [];
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
    const input = JSON.parse(JSON.parse(body).messages[1].content);
    inputs.push(input);
    const output = input.allowed ? { action: "switch", template: "factors", queries: [] } :
      { title: "选择", items: [{ label: "条件", text: "核实", basis: "pending", refs: [] }] };
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
  });
  const workspace = { formed: true, goal: "求职", decisionStage: { answers: [{ value: "实习" }] } };
  const run = (trigger) => decisionCanvas({ workspace, revision: "1", trigger }, {}, AbortSignal.timeout(3000), {});
  const plan = await run({ prepare: true, auto: true, refresh: true, turn: "p" });
  assert.equal(plan.action, "prepared");
  assert.equal(plan.canvas, null);
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].answers[0].value, "实习");
  workspace.card = { question: "新问题" };
  const result = await run({ template: plan.template, auto: false, turn: "f" });
  assert.equal(result.canvas.template, "factors");
  assert.equal(inputs.length, 2);
  assert.equal(inputs[1].card.question, "新问题");
});

test("planning and analysis share the standard model and retain distinct supporting sources", async (t) => {
  const sources = ["a", "b"].map((id) => ({ id, title: "公告", url: "https://example.org/" + id, text: "申请条件" }));
  const models = [];
  const stages = [];
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
    const { model, messages } = JSON.parse(body);
    models.push(model);
    const output = JSON.parse(messages[1].content).allowed
      ? { action: "switch", template: "factors", queries: [] }
      : { title: "申请条件", items: [{ label: "资格", text: "核对资格", basis: "fact", refs: ["a", "b", "a", "missing"] }] };
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
  });
  const result = await decisionCanvas(
    { revision: "1", workspace: { formed: true, goal: "申请", sources }, trigger: { auto: true, turn: "standard" } },
    { model: "standard-test", tier: "standard" },
    AbortSignal.timeout(3000),
    {},
    (stage) => stages.push(stage),
  );
  assert.deepEqual(stages, ["generating", "checking"]);
  assert.deepEqual(models, ["standard-test", "standard-test"]);
  assert.deepEqual(result.canvas.items[0].refs, ["a", "b"]);
});

test("non-matrix templates review the public pool and retry malformed responses without another search", async (t) => {
  const source = { id: "abc", title: "公告", url: "https://example.com", text: "报名条件" };
  const workspace = {
    sources: [source], formed: true, goal: "3月求职",
    candidates: [{ label: "甲" }, { label: "乙" }], criteria: [{ label: "资格" }],
    background: { findings: [{ text: "须核实资格", sourceIds: ["abc", "unknown"] }] },
  };
  let fail = false;
  let attempts = 0;
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
    const input = JSON.parse(JSON.parse(body).messages[1].content);
    assert.equal(input.sources[0].id, source.id);
    const items = ["获得", "放弃"].map(group => ({
      group, label: group, text: "条件", basis: "inference", refs: ["abc", "unknown"],
    }));
    attempts++;
    const content = fail || attempts % 2 ? "{" : JSON.stringify({ title: "分析", items });
    return Response.json({ choices: [{ message: { content } }] });
  });
  const run = (template) => decisionCanvas({ revision: "1", workspace, trigger: { template } }, {}, new AbortController().signal, {});
  for (const template of availableTemplates(workspace)) {
    const { canvas, checks } = await run(template);
    assert.equal(canvas.template, template);
    if (template === "matrix") {
      assert.deepEqual(canvas.consulted, []);
      assert.deepEqual(canvas.items, []);
      continue;
    }
    assert.deepEqual(canvas.consulted, ["abc"]);
    assert.deepEqual(canvas.items[0].refs, ["abc"]);
    assert.equal(checks, 0);
  }
  assert.equal(attempts, 10);
  fail = true;
  const fallback = await run("risks");
  assert.equal(fallback.canvas.template, "matrix");
  assert.deepEqual(fallback.canvas.items, []);
  workspace.candidates = [];
  const { canvas } = await run("factors");
  assert.equal(attempts, 14);
  assert.equal(canvas.fallback, true);
  assert.deepEqual(canvas.items[0].refs, ["abc"]);
  assert.equal(canvas.items[0].text, "须核实资格");
});
