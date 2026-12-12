import test from "node:test";
import assert from "node:assert/strict";
import { initialState, reducer } from "../state/index.js";
import { confirmationCard, limitStageCard } from "./decision-stage.js";
import { detailKey, triggerFrom } from "./orchestrate.js";

const cell = (status) => ({ summary: status === "待核实" ? "" : "已记录", text: "", status, sourceIds: [] });
const live = {
  id: "ws-live-test",
  title: "实习去留",
  formed: true,
  revision: 7,
  activeStepLabel: "资金与投递节奏",
  candidates: [
    { id: "quit", name: "先离职再专心找", role: "", status: "当前主线" },
    { id: "stay", name: "边实习边找", role: "", status: "继续了解" },
  ],
  criteria: [
    { id: "growth", name: "成长空间", priority: "优先考虑", description: "" },
    { id: "time", name: "时间成本", priority: "优先考虑", description: "" },
  ],
  cells: {
    quit: { growth: cell("部分满足"), time: cell("待核实") },
    stay: { growth: cell("部分满足"), time: cell("待核实") },
  },
  decisionNodes: [
    {
      id: "n1",
      parentId: null,
      title: "离开方式 · 先离职专心找",
      origin: "confirmed",
      snapshot: {
        question: "离开方式怎么选？",
        cardSnapshot: { kind: "choice", question: "离开方式怎么选？", choiceId: "quit", chosenTitle: "先离职再专心找" },
        decision: { choiceId: "quit", choiceName: "先离职再专心找", rationale: "", decidedAt: "2026-11-28" },
        decisionStage: { id: "s1", answers: [] },
      },
    },
  ],
  headDecisionId: "n1",
  draftBaseId: "n1",
  decisionStage: {
    id: "s2",
    answers: [{ question: "存款能撑几个月？", value: "约 6 个月", focus: "资金" }],
    factBatchSubmitted: true,
  },
  pendingQuestions: [],
  activeCard: null,
  awaitingNextCard: true,
  chat: [],
  sources: [],
  history: [],
};
const state = () => ({
  ...structuredClone(initialState),
  activeWorkspaceId: live.id,
  workspaces: [structuredClone(live)],
});
const send = (current, type, payload) => reducer(current, { type, payload });

const decisionCard = (question, options) => ({
  kind: "choice",
  purpose: "decision",
  custom: true,
  question,
  explanation: "",
  options,
});

test("a confirmation card asking an already settled question falls back to the local card", () => {
  const again = decisionCard("6 个月的资金缓冲下，确认走「先离职再专心找」吗？", [
    { id: "quit", label: "确认，先离职专心找", explanation: "" },
    { id: "stay", label: "改回边实习边找", explanation: "" },
  ]);
  const card = limitStageCard(live, again);
  // 重问已经定过的选择时，只剩一件事可做：进入下一层。
  assert.equal(card.question, "这一层已经定过，继续往下一层走？");
  assert.deepEqual(
    card.options.map((item) => item.id),
    ["__continue__"],
  );
});

test("the fallback card offers only unconfirmed candidates plus moving on", () => {
  const card = confirmationCard(live);
  assert.equal(card.question, "这一阶段怎么推进？");
  assert.deepEqual(
    card.options.map((item) => item.id),
    ["stay", "__continue__", "__wait__"],
  );
});

test("a confirmation card for the next layer is used as given", () => {
  const next = decisionCard("下一段主投哪个方向？", [
    { id: "ai", label: "AI 产品", explanation: "" },
    { id: "tool", label: "工具类产品", explanation: "" },
  ]);
  assert.equal(limitStageCard(live, next), next);
});

test("choosing the same answer to a settled question does not add a node", () => {
  const before = state();
  before.workspaces[0].activeCard = decisionCard("6 个月的资金缓冲下，确认走「先离职再专心找」吗？", [
    { id: "quit", label: "确认，先离职专心找", explanation: "" },
    { id: "stay", label: "改回边实习边找", explanation: "" },
  ]);
  const next = send(before, "MAKE_DECISION", { choiceId: "quit", rationale: "" });
  const w = next.workspaces[0];
  assert.equal(w.decisionNodes.length, 1);
  assert.equal(w.revision, 8);
  assert.equal(w.awaitingNextCard, true);
});

test("choosing an option that is not a candidate yet adds it to the table with blank cells", () => {
  const before = state();
  before.workspaces[0].activeCard = decisionCard("下一段主投哪个方向？", [
    { id: "ai", label: "AI 产品", explanation: "下一段的主投方向" },
    { id: "tool", label: "工具类产品", explanation: "" },
  ]);
  const next = send(before, "MAKE_DECISION", { choiceId: "ai", rationale: "" });
  const w = next.workspaces[0];
  assert.equal(w.decisionNodes.length, 2);
  assert.equal(w.decision.choiceId, "ai");
  const added = w.candidates.find((item) => item.id === "ai");
  assert.equal(added.name, "AI 产品");
  assert.equal(added.status, "当前主线");
  assert.deepEqual(Object.keys(w.cells.ai).sort(), ["growth", "time"]);
  assert.equal(w.cells.ai.growth.status, "待核实");
});

test("moving on to the next layer records no node and asks the model for the next stage", () => {
  const before = state();
  before.workspaces[0].activeCard = limitStageCard(
    live,
    decisionCard("换个说法再确认离开方式？", [
      { id: "quit", label: "先离职再专心找", explanation: "" },
      { id: "stay", label: "边实习边找", explanation: "" },
    ]),
  );
  const next = send(before, "MAKE_DECISION", { choiceId: "__continue__", rationale: "" });
  const w = next.workspaces[0];
  assert.equal(w.decisionNodes.length, 1);
  assert.equal(w.awaitingNextCard, true);
  assert.deepEqual(triggerFrom("MAKE_DECISION", { choiceId: "__continue__" }, w), { type: "resume", advanced: true });
});

test("a generated cell reading is kept with the workspace without bumping the revision", () => {
  const before = state();
  const next = send(before, "SET_CELL_DETAIL", {
    candidateId: "quit",
    criterionId: "growth",
    key: "k1",
    markdown: "解读",
  });
  assert.equal(next.workspaces[0].cells.quit.growth.detail.markdown, "解读");
  assert.equal(next.workspaces[0].revision, 7);
  // 没有这格，或者缺指纹，都不写入。
  assert.deepEqual(
    send(before, "SET_CELL_DETAIL", { candidateId: "nope", criterionId: "growth", key: "k1", markdown: "x" }),
    before,
  );
  assert.deepEqual(
    send(before, "SET_CELL_DETAIL", { candidateId: "quit", criterionId: "growth", markdown: "x" }),
    before,
  );
});

test("the reading key follows the request body", () => {
  assert.equal(detailKey("abc"), detailKey("abc"));
  assert.notEqual(detailKey("abc"), detailKey("abd"));
  assert.equal(detailKey("解读"), detailKey("解读"));
});

test("a placeholder option is recorded without becoming a candidate", () => {
  const before = state();
  before.workspaces[0].activeCard = confirmationCard(live);
  const next = send(before, "MAKE_DECISION", { choiceId: "__wait__", rationale: "" });
  const w = next.workspaces[0];
  assert.equal(w.decision.choiceId, "__wait__");
  assert.equal(w.candidates.length, 2);
});
