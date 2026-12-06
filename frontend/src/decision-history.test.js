import test from "node:test";
import assert from "node:assert/strict";
import { initialState, reducer, loadState } from "./state.js";
import {
  ensureDecisionHistory,
  workspaceAtDecision,
  decisionGraphLayout,
} from "./decision-history.js";

const start = () => ({
  ...structuredClone(initialState),
  activeWorkspaceId: "ws-thesis",
  workspaces: structuredClone(initialState.workspaces).map(
    ensureDecisionHistory,
  ),
});
const current = (state) =>
  state.workspaces.find((w) => w.id === state.activeWorkspaceId);
const send = (state, type, payload) => reducer(state, { type, payload });
const confirm = (state, choiceId, rationale) =>
  send(state, "MAKE_DECISION", { choiceId, rationale });

test("each confirmation captures an independent complete table, and editing a draft never changes it", () => {
  let state = confirm(start(), "dir-rec", "第一次选择企业合作");
  const first = structuredClone(current(state).decisionNodes[0]);
  assert.deepEqual(first.snapshot.cells, current(state).cells);
  assert.deepEqual(first.snapshot.sources, current(state).sources);
  assert.deepEqual(first.snapshot.criteria, current(state).criteria);
  assert.deepEqual(first.snapshot.candidates, current(state).candidates);
  assert.deepEqual(first.snapshot.actions, current(state).actions);
  assert.equal(first.snapshot.decision.rationale, "第一次选择企业合作");
  assert.equal(first.parentId, null);
  assert.ok(
    !("decisionNodes" in first.snapshot),
    "snapshots do not recursively duplicate the tree",
  );
  state = send(state, "BEGIN_DECISION_DRAFT", { nodeId: first.id });
  state = send(state, "EDIT_CELL_NOTE", {
    candidateId: "dir-rec",
    criterionId: "data",
    text: "审批未通过，企业方案不再可行",
  });
  state = send(state, "UPDATE_CELL_STATUS", {
    candidateId: "dir-rec",
    criterionId: "data",
    status: "不满足",
  });
  state = send(state, "ADD_CANDIDATE", { name: "新增方向", role: "后续候选" });
  assert.equal(current(state).decisionNodes.length, 1);
  state = confirm(state, "dir-llm", "第二次选择大模型评测");
  const second = current(state).decisionNodes[1];
  assert.equal(second.parentId, first.id);
  assert.deepEqual(current(state).decisionNodes[0], first);
  assert.equal(second.snapshot.cells["dir-rec"].data.status, "不满足");
  assert.equal(
    second.snapshot.candidates.length,
    first.snapshot.candidates.length + 1,
  );
  const oldView = workspaceAtDecision(current(state), first.id);
  const newView = workspaceAtDecision(current(state), second.id);
  assert.equal(oldView.decision.choiceId, "dir-rec");
  assert.equal(newView.decision.choiceId, "dir-llm");
  assert.notEqual(
    oldView.cells["dir-rec"].data.text,
    newView.cells["dir-rec"].data.text,
  );
  oldView.cells["dir-rec"].data.text =
    "cannot mutate saved data through a view";
  assert.deepEqual(current(state).decisionNodes[0], first);
});

test("continuing an ancestor forks from that ancestor, rather than from the latest decision", () => {
  let state = confirm(start(), "dir-rec", "一");
  const first = current(state).headDecisionId;
  state = send(state, "BEGIN_DECISION_DRAFT", { nodeId: first });
  state = send(state, "EDIT_CELL_NOTE", {
    candidateId: "dir-rec",
    criterionId: "data",
    text: "仅存在于第二次决策",
  });
  state = confirm(state, "dir-llm", "二");
  const second = current(state).headDecisionId;
  state = send(state, "BEGIN_DECISION_DRAFT", { nodeId: first });
  assert.notEqual(
    current(state).cells["dir-rec"].data.text,
    "仅存在于第二次决策",
  );
  state = confirm(state, "dir-agent", "从第一次重新探索");
  const nodes = current(state).decisionNodes;
  assert.equal(nodes[2].parentId, first);
  assert.notEqual(nodes[2].parentId, second);
  const layout = decisionGraphLayout(nodes);
  assert.equal(layout[0].lane, layout[1].lane);
  assert.notEqual(layout[1].lane, layout[2].lane);
});

test("a confirmed workspace cannot be edited or confirmed twice without starting a draft", () => {
  const state = confirm(start(), "dir-rec", "已确认");
  for (const [type, payload] of [
    ["MAKE_DECISION", { choiceId: "dir-llm", rationale: "重复提交" }],
    [
      "EDIT_CELL_NOTE",
      { candidateId: "dir-rec", criterionId: "data", text: "误改" },
    ],
    [
      "UPDATE_CELL_STATUS",
      { candidateId: "dir-rec", criterionId: "data", status: "满足" },
    ],
    ["ADD_CANDIDATE", { name: "误加" }],
    ["NOTE_RESULT", { id: "act-thesis-2", text: "误更新" }],
  ])
    assert.deepEqual(current(send(state, type, payload)), current(state), type);
  const invalid = send(state, "BEGIN_DECISION_DRAFT", { nodeId: "missing" });
  assert.deepEqual(current(invalid), current(state));
});

test("legacy events are retained without inventing historical tables; old current decisions are labeled", () => {
  const old = structuredClone(
    initialState.workspaces.find((w) => w.id === "ws-thesis"),
  );
  const migrated = ensureDecisionHistory(old);
  assert.equal(migrated.decisionNodes.length, 0);
  assert.deepEqual(migrated.legacyBranches, old.branches);
  assert.deepEqual(migrated.cells, old.cells);
  const withDecision = ensureDecisionHistory({
    ...old,
    decision: {
      choiceId: "dir-llm",
      choiceName: "大模型评测",
      rationale: "已有决定",
      decidedAt: "11.21",
    },
  });
  assert.equal(withDecision.decisionNodes.length, 1);
  assert.equal(withDecision.decisionNodes[0].origin, "retained");
  assert.deepEqual(ensureDecisionHistory(withDecision), withDecision);
});

test("saved decision tables and branch ancestry survive local storage reload", () => {
  let state = confirm(start(), "dir-rec", "持久化决策");
  state = send(state, "BEGIN_DECISION_DRAFT", {
    nodeId: current(state).headDecisionId,
  });
  state = confirm(state, "dir-llm", "第二次");
  const previous = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: () => JSON.stringify(state) };
    const reloaded = loadState();
    const stored = reloaded.workspaces.find((w) => w.id === "ws-thesis");
    assert.deepEqual(stored.decisionNodes, current(state).decisionNodes);
    assert.equal(stored.headDecisionId, current(state).headDecisionId);
    // Upgrading once appends the v9 long-horizon workspaces and lands on ws-grad.
    assert.ok(reloaded.workspaces.some((w) => w.id === "ws-grad"));
    assert.equal(reloaded.activeWorkspaceId, "ws-grad");
    assert.deepEqual(reloaded.memory, state.memory);
    assert.deepEqual(reloaded.drive, state.drive);
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});
