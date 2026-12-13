import test from "node:test";
import assert from "node:assert/strict";
import { canvasView, galleryEntry, fallbackCanvas, evidenceRecords } from "./canvas-data.js";
import { pageCuts } from "./canvas-export.js";
import { decisionSnapshot, workspaceAtDecision } from "../lib/decision-history.js";
import { snapshotWorkspace } from "../lib/orchestrate.js";
import { blankWorkspace } from "../state/workspace.js";
import { reducer } from "../state/reducer.js";
import { assembleProduct } from "../state/persistence.js";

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

test("private records are separate from public sources and printable pages split between rows", () => {
  const w = fixture();
  w.chat = [{ who: "you", text: "个人目标", attachment: { name: "资料", text: "个人信息" } }];
  const records = evidenceRecords(w, snapshotWorkspace(w));
  assert.deepEqual(
    records.map((r) => r.title),
    ["你提供的", "资料"],
  );
  assert.deepEqual(pageCuts(230, 100, [{ top: 88, bottom: 112 }], []), [0, 88, 188, 230]);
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
  assert.deepEqual(fallbackCanvas(w).items[0].refs, ["b"]);
});
