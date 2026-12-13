import test from "node:test";
import assert from "node:assert/strict";
import { decisionCanvas, reserveQueries, validateItems } from "./canvas.js";
import { availableTemplates } from "../../../shared/canvas.mjs";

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
  const run = (template) => decisionCanvas({ revision: "1", workspace, trigger: { template } }, {}, {}, new AbortController().signal, {});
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
