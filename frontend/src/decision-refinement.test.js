import test from "node:test";
import assert from "node:assert/strict";
import { initialState, reducer } from "./state.js";
import { ensureDecisionHistory } from "./decision-history.js";

const start = () => ({
  ...structuredClone(initialState),
  activeWorkspaceId: "ws-thesis",
  workspaces: structuredClone(initialState.workspaces).map(
    ensureDecisionHistory,
  ),
});
const workspace = (state) =>
  state.workspaces.find((w) => w.id === state.activeWorkspaceId);
const send = (state, type, payload) => reducer(state, { type, payload });

test("a full comparison rejects a fourth candidate without replacing existing choices", () => {
  let state = send(start(), "TOGGLE_ARENA_CANDIDATE", "dir-agent");
  const chosen = [...workspace(state).arenaIds];
  state = send(state, "TOGGLE_ARENA_CANDIDATE", "dir-kg");
  assert.deepEqual(workspace(state).arenaIds, chosen);
  assert.equal(workspace(state).candidates.length, 4);
  state = send(state, "TOGGLE_ARENA_CANDIDATE", "dir-agent");
  state = send(state, "TOGGLE_ARENA_CANDIDATE", "dir-kg");
  assert.deepEqual(workspace(state).arenaIds, ["dir-llm", "dir-rec", "dir-kg"]);
});

test("changing the tentative main candidate edits the draft without creating a decision node", () => {
  const before = start();
  const next = send(before, "SET_PRIMARY_CANDIDATE", "dir-rec");
  const w = workspace(next);
  assert.equal(w.decision, null);
  assert.equal(w.candidates.find((c) => c.id === "dir-rec").status, "当前主线");
  assert.equal(w.decisionNodes.length, 0);
  assert.ok(w.legacyBranches.length > 0);
  assert.deepEqual(next.workspaces[0], before.workspaces[0]);
  assert.equal(
    workspace(send(next, "SET_PRIMARY_CANDIDATE", "dir-rec")).branches.length,
    w.branches.length,
  );
});

test("confirmed choice, comparison columns and tree stay in sync; withdrawal preserves records", () => {
  const before = start();
  const next = send(before, "MAKE_DECISION", {
    choiceId: "dir-rec",
    rationale: "实验结构较完整",
    fallback: "审批过期则换方向",
  });
  const w = workspace(next);
  assert.equal(w.decision.choiceId, "dir-rec");
  assert.equal(w.arenaIds[0], "dir-rec");
  assert.equal(w.decisionNodes.length, 1);
  assert.equal(
    w.decisionNodes[0].snapshot.decision.rationale,
    w.decision.rationale,
  );
  assert.deepEqual(
    workspace(send(next, "TOGGLE_ARENA_CANDIDATE", "dir-rec")),
    w,
  );
  assert.deepEqual(
    workspace(send(next, "SET_PRIMARY_CANDIDATE", "dir-llm")),
    w,
  );
  const reverted = workspace(
    send(next, "REVERT_DECISION", { reason: "审批未能通过" }),
  );
  assert.equal(reverted.decision, null);
  assert.equal(reverted.previousDecision.choiceName, "推荐可解释性");
  assert.deepEqual(reverted.decisionNodes, w.decisionNodes);
  assert.equal(reverted.draftBaseId, w.headDecisionId);
  assert.equal(reverted.previousDecision.supersededBy, "审批未能通过");
  assert.deepEqual(reverted.cells, w.cells);
  assert.deepEqual(reverted.sources, w.sources);
  assert.equal(
    reverted.candidates.filter((c) =>
      ["当前主线", "重点推进"].includes(c.status),
    ).length,
    0,
  );
  assert.equal(
    workspace(send(before, "MAKE_DECISION", { choiceId: "missing", rationale: "理由" }))
      .decision,
    null,
  );
  // A clicked option is a valid choice on its own; the rationale may stay empty.
  const silent = workspace(
    send(before, "MAKE_DECISION", { choiceId: "dir-rec", rationale: "   " }),
  );
  assert.equal(silent.decision.choiceId, "dir-rec");
  assert.equal(silent.decision.rationale, "");
  assert.equal(silent.decisionNodes[0].snapshot.decision.rationale, "");
});

test("editing a cell keeps its sources, status and other cells; status changes are recorded", () => {
  const before = start();
  const cell = workspace(before).cells["dir-rec"].data;
  let state = send(before, "EDIT_CELL_NOTE", {
    candidateId: "dir-rec",
    criterionId: "data",
    text: "法务预计下周确认",
  });
  const next = workspace(state);
  assert.equal(next.cells["dir-rec"].data.text, "法务预计下周确认");
  assert.deepEqual(next.cells["dir-rec"].data.sourceIds, cell.sourceIds);
  assert.equal(next.cells["dir-rec"].data.status, cell.status);
  assert.deepEqual(next.cells["dir-llm"], workspace(before).cells["dir-llm"]);
  assert.equal(next.decisionNodes.length, 0);
  state = send(state, "UPDATE_CELL_STATUS", {
    candidateId: "dir-rec",
    criterionId: "data",
    status: "满足",
  });
  assert.equal(workspace(state).cells["dir-rec"].data.status, "满足");
  assert.equal(workspace(state).decisionNodes.length, 0);
});

test("contextual discussion updates only the selected cell, after confirmation, exactly once", () => {
  const before = start();
  const raw = "导师的反馈频率还需要确认，青禾数据下周再说";
  let state = send(before, "SEND_CHAT", {
    text: raw,
    context: { candidateId: "dir-agent", criterionId: "mentor" },
  });
  const proposal = workspace(state).chat.at(-1).insight;
  assert.deepEqual(workspace(state).cells, workspace(before).cells);
  state = send(state, "ACCEPT_INSIGHT", proposal.id);
  assert.equal(workspace(state).cells["dir-agent"].mentor.text, raw);
  assert.deepEqual(
    workspace(state).cells["dir-rec"],
    workspace(before).cells["dir-rec"],
  );
  assert.equal(workspace(state).sources.at(-1).text, raw);
  const again = send(state, "ACCEPT_INSIGHT", proposal.id);
  assert.equal(
    workspace(again).sources.length,
    workspace(state).sources.length,
  );
});

test("a pending discussion suggestion cannot overwrite a newer cell edit", () => {
  let state = send(start(), "SEND_CHAT", {
    text: "旧消息",
    context: { candidateId: "dir-rec", criterionId: "data" },
  });
  const proposal = workspace(state).chat.at(-1).insight;
  state = send(state, "EDIT_CELL_NOTE", {
    candidateId: "dir-rec",
    criterionId: "data",
    text: "刚核对过的新消息",
  });
  state = send(state, "ACCEPT_INSIGHT", proposal.id);
  assert.equal(workspace(state).cells["dir-rec"].data.text, "刚核对过的新消息");
  assert.equal(workspace(state).chat.at(-1).insight.status, "已失效");
});

test("a verification result completes once, retains prior evidence and records the chosen status", () => {
  const before = start();
  const priorSources = workspace(before).cells["dir-rec"].data.sourceIds;
  const result = {
    id: "act-thesis-2",
    text: "法务确认本周完成",
    status: "满足",
  };
  const state = send(before, "NOTE_RESULT", result);
  const w = workspace(state);
  assert.equal(w.actions.find((a) => a.id === result.id).status, "已完成");
  assert.equal(w.cells["dir-rec"].data.status, "满足");
  assert.deepEqual(
    w.cells["dir-rec"].data.sourceIds.slice(0, priorSources.length),
    priorSources,
  );
  assert.equal(w.decisionNodes.length, 0);
  assert.equal(
    workspace(send(state, "NOTE_RESULT", result)).sources.length,
    w.sources.length,
  );
  assert.deepEqual(
    workspace(send(before, "NOTE_RESULT", { ...result, text: " " })),
    workspace(before),
  );
});

test("cold start can still form a comparison workspace", () => {
  const state = structuredClone(initialState);
  const next = send(state, "ACCEPT_INSIGHT", "insight-hk");
  const w = workspace(next);
  assert.equal(w.formed, true);
  assert.ok(w.criteria.length > 0);
  assert.ok(w.candidates.length > 0);
  assert.equal(w.decisionNodes.length, 0);
});
