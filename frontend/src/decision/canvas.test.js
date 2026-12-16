import { canvasInputKey } from "./canvas-data.js";
import { canvasJob } from "./canvas-job.js";
import test from "node:test";
import assert from "node:assert/strict";
import { canvasView, galleryEntry, fallbackCanvas, evidenceRecords, publicCanvas } from "./canvas-data.js";
import { decisionSnapshot, workspaceAtDecision } from "../lib/decision-history.js";
import { snapshotWorkspace } from "../lib/orchestrate.js";
import { blankWorkspace } from "../state/workspace.js";
import { reducer } from "../state/reducer.js";
import { assembleProduct } from "../state/persistence.js";

test("canvas preparation overlaps the card and final generation uses the new card and both source sets", async () => {
  const w = fixture();
  const calls = [];
  const stages = [];
  const early = Promise.withResolvers();
  const job = canvasJob((stage) => stages.push(stage), async (body) => {
    calls.push(body);
    if (body.trigger.prepare) return early.promise;
    return { revision: "1", action: "switch", sources: [] };
  });
  const body = { revision: "1", workspace: snapshotWorkspace(w), trigger: { auto: true, turn: "a" } };
  job.prepare(body);
  assert.equal(calls.length, 1);
  w.activeCard = { kind: "choice", question: "新问题", options: [] };
  w.sources.push({ ...w.sources[0], id: "card", url: "https://example.org/card" });
  const final = job.finish({ ...body, workspace: snapshotWorkspace(w) }, w);
  assert.equal(calls.length, 1);
  early.resolve({ revision: "1", action: "prepared", template: "factors", sources: [
    w.sources[0], { ...w.sources[0], id: "board", url: "https://example.org/board" },
  ] });
  const result = await final;
  assert.equal(calls.length, 2);
  assert.equal(calls[1].workspace.card.question, "新问题");
  assert.deepEqual(calls[1].workspace.sources.map((s) => s.id), ["a", "b", "card", "board"]);
  assert.equal(calls[1].trigger.template, "factors");
  assert.equal(calls[1].trigger.auto, false);
  assert.equal(result.sources.at(-1).id, "board");
  assert.deepEqual(stages, []);
});

test("early preparation waits for the card and drops inapplicable templates without searching twice", async () => {
  const stages = [];
  const calls = [];
  const prepared = Promise.withResolvers();
  const job = canvasJob((stage) => {
    stages.push(stage);
    prepared.resolve();
  }, async (input) => {
    calls.push(input);
    return input.trigger.prepare ? { revision: "1", action: "prepared", template: "matrix" } : { action: "keep" };
  });
  const body = { revision: "1", trigger: { auto: true } };
  job.prepare(body);
  await prepared.promise;
  assert.equal(calls.length, 1);
  assert.deepEqual(stages, ["prepared"]);
  await job.finish(body, { ...fixture(), candidates: [] });
  assert.equal(calls[1].trigger.template, undefined);
  assert.equal(calls[1].trigger.auto, false);
  assert.equal(stages.at(-1), "analyzing");
});

test("cancelled preparation never generates and a failed preparation falls back to normal scheduling", async () => {
  const body = { revision: "1", trigger: { auto: true } };
  const calls = [];
  const request = async (input) => {
    calls.push(input);
    if (input.trigger.prepare) throw Error("offline");
    return { action: "keep" };
  };
  const cancelled = canvasJob(() => {}, request);
  cancelled.prepare(body);
  cancelled.abort();
  await assert.rejects(cancelled.finish(body, fixture()), { name: "AbortError" });
  assert.equal(calls.length, 1);
  const retry = canvasJob(() => {}, request);
  retry.prepare(body);
  assert.equal((await retry.finish(body, fixture())).action, "keep");
  assert.equal(calls.at(-1), body);
});

function fixture() {
  const a = { status: "满足", summary: "支持", sourceIds: ["a"], consultedSourceIds: ["a", "b"] };
  return {
    ...blankWorkspace("test"),
    formed: true,
    candidates: [
      { id: "1", name: "甲" },
      { id: "2", name: "乙" },
    ],
    criteria: [
      { id: "x", name: "学费", priority: "必须满足" },
      { id: "y", name: "截止时间" },
    ],
    cells: { 1: { x: a, y: a }, 2: { x: a, y: { status: "待核实" } } },
    sources: ["a", "b"].map((id) => ({ id, url: "https://example.com/" + id, title: id, kind: "网页", text: "摘要" })),
  };
}

test("full matrix, evidence deduplication and separate consulted IDs", () => {
  const w = fixture(),
    c = fallbackCanvas(w);
  const view = canvasView(w, { ...c, items: [] });
  assert.equal(view.retrieved, 2);
  assert.equal(view.consulted, 2);
  assert.equal(view.pending, 1);
  assert.deepEqual(
    view.sources.map((s) => s.id),
    ["a"],
  );
  assert.deepEqual(view.rows.map((row) => row.id), ["x", "y"]);
  const cell = snapshotWorkspace(w).cells[0];
  assert.deepEqual(cell.sourceIds, ["a"]);
  assert.deepEqual(cell.consultedSourceIds, ["b"]);
});

test("gallery survives reload, excludes other workspaces and never nests in decision snapshots", () => {
  const w = fixture();
  const entry = galleryEntry(w, canvasView(w, fallbackCanvas(w)));
  const state = { activeWorkspaceId: w.id, workspaces: [w, blankWorkspace("other")] };
  const saved = reducer(state, { type: "GALLERY_ADD", payload: entry });
  w.sources[0].text = "改变";
  w.cells["1"].x.summary = "更改";
  const data = assembleProduct(JSON.parse(JSON.stringify(saved)));
  const current = data.workspaces.find((item) => item.id === "test");
  assert.equal(current.canvasGallery[0].sources[0].text, "摘要");
  assert.equal(current.canvasGallery[0].rows[0].cells[0].text, "支持");
  assert.equal(decisionSnapshot(current).canvasGallery, undefined);
  assert.equal(data.workspaces.find((item) => item.id === "other").canvasGallery, undefined);
  const renamed = reducer(saved, { type: "GALLERY_RENAME", payload: { id: entry.id, title: "备选" } });
  assert.equal(renamed.workspaces[0].canvasGallery[0].title, "备选");
  assert.deepEqual(reducer(renamed, { type: "GALLERY_DELETE", payload: entry.id }).workspaces[0].canvasGallery, []);
});

test("legacy locks allow automatic switching while stale versions, edits and branches are discarded", () => {
  const w = { ...fixture(), canvasLock: "risks", decisionNodes: [{ id: "old", snapshot: {} }] };
  const state = { activeWorkspaceId: w.id, workspaces: [w] };
  const apply = (p) =>
    reducer(state, {
      type: "CANVAS_RESULT",
      payload: { workspaceId: w.id, revision: "0", branch: "", canvas: { template: "risks" }, ...p },
    }).workspaces[0];
  for (const p of [{ revision: "1" }, { branch: "other" }, { edit: 2 }])
    assert.equal(apply(p), w);
  assert.equal(apply({ canvas: { template: "matrix" } }).decisionCanvas.template, "matrix");
  const current = apply({});
  assert.equal(current.decisionCanvas.template, "risks");
  assert.equal(workspaceAtDecision(current, "old").decisionCanvas, null);
});

test("private records are separate from public sources", () => {
  const w = fixture();
  w.chat = [{ who: "you", text: "个人目标", attachment: { name: "资料", text: "个人信息" } }];
  const records = evidenceRecords(w, snapshotWorkspace(w));
  assert.deepEqual(
    records.map((r) => r.title),
    ["你提供的", "资料"],
  );
});

test("public counts distinguish retrieval, review and citation from private notes", () => {
  const w = fixture();
  w.sources.push({ id: "c", url: "https://example.org", title: "另一个来源" }, { id: "mine", text: "个人笔记" });
  const view = canvasView(w, {
    template: "factors", consulted: ["a", "a", "b", "unknown", "mine"],
    items: [{ label: "条件", refs: ["a", "mine", "a", "unknown"], basis: "fact" }],
  });
  assert.deepEqual([view.retrieved, view.consulted, view.sources.filter(s => s.url).length], [3, 2, 1]);
  w.background = { findings: [{ text: "真实发现", sourceIds: ["b", "mine", "unknown"] }] };
  assert.deepEqual(fallbackCanvas(w).items, []);
  assert.deepEqual(fallbackCanvas({ ...w, candidates: [] }).items[0].refs, ["b"]);
});

test("gallery freezes selected branches, active and stashed drafts without nested records", () => {
  const history = {
    ...fixture(),
    decisionNodes: [
      { id: "root", title: "方向", snapshot: { chat: ["私人内容"] } },
      { id: "a", parentId: "root", title: "方向甲" },
      { id: "b", parentId: "root", title: "方向乙" },
    ],
    headDecisionId: "a",
    activeCard: { title: "下一步" },
    branchDrafts: { b: { activeStepLabel: "准备", chat: ["私人内容"] } },
  };
  const view = canvasView(history, fallbackCanvas(history));
  const entry = galleryEntry(history, view, "b");
  const draft = galleryEntry(history, view);
  history.decisionNodes[2].title = "后来修改";
  history.decisionNodes.push({ id: "later" });
  assert.equal(draft.branch, "__draft__");
  assert.equal(entry.branchTitle, "方向乙");
  assert.deepEqual(entry.tree.map((n) => n.id), ["root", "a", "b", "__draft__", "__stashed__:b"]);
  assert.equal(entry.tree.at(-1).parentId, "b");
  assert.doesNotMatch(JSON.stringify(entry.tree), /私人内容|snapshot/);
});

test("only public references survive in new and legacy canvas displays and exports", () => {
  const w = fixture();
  const record = { id: "message:0", text: "用户原话" };
  w.sources.push({ id: "note", text: "私人笔记" });
  w.cells["1"].x.sourceIds = ["note", "a"];
  const view = canvasView(w, {
    template: "matrix",
    records: [record],
    items: [{ label: "背景", refs: [record.id], basis: "fact" }],
  });
  assert.deepEqual(view.sources.map((s) => s.id), ["a"]);
  assert.deepEqual(view.rows[0].cells[0].refs, ["a"]);
  assert.deepEqual(view.items, []);
  const factors = canvasView(w, {
    template: "factors", records: [record], items: [{ label: "背景", refs: [record.id], basis: "fact" }],
  });
  assert.deepEqual(factors.items[0].refs, []);
  assert.equal(factors.items[0].basis, "fact");
  const legacy = { ...view, sources: [record, ...w.sources], items: [{ refs: [record.id, "b"], basis: "pending" }], pending: 2 };
  const clean = publicCanvas(legacy);
  assert.deepEqual(clean.items, []);
  assert.equal(clean.pending, 1);
  assert.deepEqual(clean.sources.map((s) => s.id), ["a"]);
  assert.doesNotMatch(JSON.stringify(clean), /用户原话|私人笔记/);
  assert.equal(legacy.items.length, 1);
});

test("canvas ignores chat-only revisions and reacts to decision changes", () => {
  const w = snapshotWorkspace(fixture());
  const key = canvasInputKey(w, "a");
  assert.equal(key, canvasInputKey({ ...w, chat: [{ text: "解释一下" }], revision: 8 }, "a"));
  assert.notEqual(key, canvasInputKey(w, "b"));
  assert.notEqual(key, canvasInputKey({ ...w, goal: "换一个目标" }, "a"));
});
