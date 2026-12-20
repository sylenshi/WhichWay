import { clearedBranchAdvice, decisionSnapshot } from "../lib/decision-history.js";

export const makeId = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
export const date = () => new Date().toLocaleDateString("zh-CN");
export const clone = (value) => JSON.parse(JSON.stringify(value));
export const autoSummary = (text) => {
  if (!text) return "";
  const clean = String(text)
    .replace(/[，。；：！？,.!?].*$/, "")
    .trim();
  return clean.length > 14 ? clean.slice(0, 14) + "…" : clean;
};
export const extractMonthPrefix = (...candidates) => {
  for (const str of candidates) {
    const m = String(str || "").match(/^\d+月/);
    if (m) return m[0];
  }
  return "";
};
export const compactChoiceTitle = (name) => {
  const raw = String(name || "").trim();
  const primary = raw.includes(" · ") ? raw.split(" · ")[0].trim() : raw.replace(/（[^）]*）/g, "").trim();
  return primary.length > 9 ? primary.slice(0, 9) + "…" : primary;
};

export function stashActiveDraft(w) {
  const map = clone(w.branchDrafts || {});
  if (
    !w.decision &&
    (!w.closure || w.closure.status === "draft") &&
    w.formed &&
    ((w.candidates || []).length > 0 || (w.pendingQuestions || []).length > 0 || w.awaitingNextCard)
  ) {
    const key = w.draftBaseId || w.headDecisionId || "__root__";
    map[key] = decisionSnapshot(w);
  }
  return map;
}

function findBranchTipNode(nodes, startId) {
  let cur = (nodes || []).find((n) => n.id === startId);
  if (!cur) return null;
  let guard = 0;
  while (guard++ < 100) {
    const kids = (nodes || []).filter((n) => n.parentId === cur.id);
    if (!kids.length) break;
    const activeKids = kids.filter((n) => !n.muted);
    cur = activeKids.length ? activeKids[activeKids.length - 1] : kids[kids.length - 1];
  }
  return cur;
}

export function activateBranchFromNode(w, startNodeId) {
  const tip = findBranchTipNode(w.decisionNodes, startNodeId);
  if (!tip) return w;
  const nextDrafts = stashActiveDraft(w);
  const stashed = nextDrafts[tip.id];
  if (stashed) {
    delete nextDrafts[tip.id];
    return {
      ...w,
      ...clone(stashed),
      awaitingNextCard: Boolean(stashed.awaitingNextCard),
      pendingNodeTitle: false,
      batchReplay: stashed.batchReplay ?? null,
      closure: stashed.closure ?? null,
      decisionRounds: stashed.decisionRounds,
      background: stashed.background ?? null,
      stageGuide: stashed.stageGuide ?? null,
      decisionCanvas: stashed.decisionCanvas ?? null,
      visualization: stashed.visualization ?? null,
      id: w.id,
      decision: null,
      cardSnapshot: undefined,
      decisionNodes: w.decisionNodes,
      headDecisionId: tip.id,
      draftBaseId: tip.id,
      branchDrafts: nextDrafts,
      ...clearedBranchAdvice,
    };
  }
  return {
    ...w,
    ...clone(tip.snapshot),
    awaitingNextCard: Boolean(tip.snapshot?.awaitingNextCard),
    pendingNodeTitle: Boolean(tip.snapshot?.pendingNodeTitle),
    batchReplay: null,
    closure: tip.snapshot?.closure ?? null,
    decisionRounds: tip.snapshot?.decisionRounds,
    background: tip.snapshot?.background ?? null,
    stageGuide: tip.snapshot?.stageGuide ?? null,
    decisionCanvas: tip.snapshot?.decisionCanvas ?? null,
    visualization: tip.snapshot?.visualization ?? null,
    id: w.id,
    decisionNodes: w.decisionNodes,
    headDecisionId: tip.id,
    draftBaseId: tip.id,
    branchDrafts: nextDrafts,
    ...clearedBranchAdvice,
  };
}

export const updateWorkspace = (state, fn, workspaceId = state.activeWorkspaceId) => ({
  ...state,
  workspaces: state.workspaces.map((w) => {
    if (w.id !== workspaceId) return w;
    const next = fn(w);
    if (next === w) return w;
    const changed =
      w.cells !== next.cells ||
      w.criteria !== next.criteria ||
      w.candidates !== next.candidates ||
      (w.sources !== next.sources && w.decisionCanvas === next.decisionCanvas);
    return {
      ...next,
      ...(changed && { canvasDirty: true, canvasEdit: (w.canvasEdit || 0) + 1 }),
      updatedAt: new Date().toISOString(),
    };
  }),
});
export const event = (title, detail, kind = "记录") => ({
  id: makeId("history"),
  date: date(),
  kind,
  title,
  detail,
});
export const tabOf = (type, refId, title) => ({ id: `${type}-${refId}`, type, refId, title });

export const defaultTitlePattern = /^新决策( \d+)?$/;

// 新建空间按序号排下去，侧栏里不出现两个同名空间。
export function nextDefaultTitle(workspaces) {
  const taken = new Set((workspaces || []).map(({ title }) => title));
  if (!taken.has("新决策")) return "新决策";
  let index = 2;
  while (taken.has(`新决策 ${index}`)) index += 1;
  return `新决策 ${index}`;
}

// 还没成形的空间拿第一句话的前 12 个字当标题，比「新决策」好认。
export const topicTitle = (text) =>
  String(text || "")
    .split(/[。！？!?\n]/)[0]
    .replace(/\s+/g, "")
    .slice(0, 12);

// 开场草案的「样子」：标题、第一阶段、第一题。用来认出刚被收起的那一份。
const draftWords = (value) => String(value || "").replace(/[\s\p{P}\p{S}]/gu, "");
export function draftSignature(foundation) {
  const first =
    foundation?.card?.kind === "choice" ? foundation.card.question : foundation?.card?.questions?.[0]?.question || "";
  return {
    title: draftWords(foundation?.title),
    stage: draftWords(foundation?.nodeTitle),
    question: draftWords(first),
  };
}
// 有一项没变就算同一份：宁可少弹一次卡，想看的用户可以点提示打开。
export function isSameDraft(dismissed, signature) {
  return (
    Boolean(dismissed) &&
    ["title", "stage", "question"].some((key) => signature[key] && signature[key] === dismissed[key])
  );
}

export const blankWorkspace = (id) => ({
  id,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  title: "新决策",
  goal: "",
  framework: "selection",
  stage: "framing",
  relation: "",
  question: "",
  formed: false,
  revision: 0,
  pendingQuestions: [],
  hypotheses: [],
  milestones: [],
  leap: { runway: "", downside: "", reversible: "" },
  pathSteps: [],
  decision: null,
  previousDecision: null,
  branches: [],
  suggestions: ["我想梳理未来半年的求职或升学路线"],
  candidates: [],
  criteria: [],
  cells: {},
  sources: [],
  proposals: [],
  tasks: [],
  actions: [],
  history: [],
  tabs: [{ id: "comparison", type: "comparison", title: "决策单" }],
  activeTab: "comparison",
  selectedCell: null,
  chat: [
    {
      id: makeId("chat"),
      sentAt: new Date().toISOString(),
      who: "ai",
      steps: [],
      text: "你好，我是小径。最近有什么事让你拿不定主意？不用先想好有哪些选项，从让你纠结的那一刻说起就好。",
    },
  ],
});

export function createConversationDraft(group = "") {
  return { ...blankWorkspace(makeId("conversation-draft")), title: "新建决策", group };
}
