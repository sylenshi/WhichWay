import test from "node:test";
import assert from "node:assert/strict";
import { stageNodes } from "./stage-nodes.js";
import { workspaceAtDecision } from "../lib/decision-history.js";
import { galleryEntry } from "./canvas-data.js";

const fact = (id, parentId) => ({
  id, parentId, title: "核实", snapshot: {},
  questionBatch: { card: { kind: "cloze-set" }, answers: [{ value: "最迟周五" }] },
});
const choice = {
  id: "c", parentId: "b", title: "哪家？", questionBatch: { card: { kind: "choice" } },
  snapshot: { decision: { choiceName: "平台产品", choiceId: "platform" } },
};
const nodes = [fact("a", null), fact("b", "a"), choice];

test("fold ordinary answers into the decision and retain pinning, expansion and historical export", () => {
  const before = structuredClone(nodes);
  const { rawNodes, count } = stageNodes(nodes);
  assert.equal(count, 2);
  assert.deepEqual(rawNodes.map(n => [n.id, n.title, n.parentId, n.facts]), [["c", "平台产品", null, ["a","b"]]]);
  assert.equal(stageNodes(nodes, ["b"]).rawNodes[0].title, "最迟周五");
  assert.equal(stageNodes(nodes, [], null, true).rawNodes.length, 3);
  const w = { id: "live", decisionNodes: nodes, stageGuide: {current:"新阶段", next:"新动作"}, headDecisionId:"c" };
  assert.equal(workspaceAtDecision(w, "a").stageGuide, null);
  const saved = galleryEntry(w, {}, "b");
  assert.equal(saved.tree.find(n => n.id === saved.branch).id, "b");
  assert.deepEqual(before, nodes);
});

test("a fork, alternatives and a stashed draft keep their original parents", () => {
  const all = [...nodes, fact("d", "a"), { id: "stash", parentId:"d", isDraft:true }];
  assert.deepEqual(stageNodes(all).rawNodes.map(n => n.id), ["a","b","c","d","stash"]);
});
