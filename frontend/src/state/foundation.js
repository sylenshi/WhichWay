import { limitStageCard } from "../lib/decision-stage.js";
import { makeId, clone, event } from "./workspace.js";

export const defaultArenaIds = (candidates) => {
  const list = Array.isArray(candidates) ? candidates : [];
  const prioritized = [
    ...list.filter((c) => !c.blocked && (c.status === "当前主线" || c.status === "重点推进")),
    ...list.filter((c) => !c.blocked && c.status !== "当前主线" && c.status !== "重点推进"),
    ...list.filter((c) => c.blocked),
  ];
  return prioritized.slice(0, Math.min(2, prioritized.length)).map((c) => c.id);
};

function withoutExpertTrace(message) {
  if (!message || typeof message !== "object") return message;
  const { expertId: _expertId, consultations: _consultations, ...rest } = message;
  return rest;
}

export const normalizeWorkspace = ({ expertId: _legacyExpertId, expertConsultation: _legacyConsultation, ...w }) => {
  const candidates = Array.isArray(w.candidates) ? w.candidates : [];
  const validArena = Array.isArray(w.arenaIds)
    ? w.arenaIds.filter((id) => candidates.some((c) => c.id === id)).slice(0, 3)
    : [];
  const chat = Array.isArray(w.chat) ? w.chat.map(withoutExpertTrace) : w.chat;
  const decisionNodes = Array.isArray(w.decisionNodes)
    ? w.decisionNodes.map((node) =>
        Array.isArray(node?.snapshot?.chat)
          ? { ...node, snapshot: { ...node.snapshot, chat: node.snapshot.chat.map(withoutExpertTrace) } }
          : node,
      )
    : w.decisionNodes;
  return {
    framework: "selection",
    stage: "evidence",
    relation: "",
    question: "",
    pendingQuestions: [],
    hypotheses: [],
    milestones: [],
    leap: { runway: "", downside: "", reversible: "" },
    pathSteps: [],
    decision: null,
    previousDecision: null,
    branches: Array.isArray(w.branches) ? w.branches : [],
    suggestions: Array.isArray(w.suggestions) ? w.suggestions : [],
    ...w,
    ...(chat !== undefined && { chat }),
    ...(decisionNodes !== undefined && { decisionNodes }),
    arenaIds: validArena.length ? validArena : defaultArenaIds(candidates),
    formed: w.formed ?? candidates.length > 0,
  };
};

export function cardFields(card) {
  if (!card) return { activeCard: null, awaitingNextCard: false };
  if (card.kind === "cloze-set") {
    const questions = (card.questions || []).map((item) => ({
      id: item.id,
      question: item.question,
      hint: item.explanation || item.hint || "",
      placeholder: item.placeholder || "",
      focus: item.focus,
      options: item.options,
      custom: item.custom,
    }));
    return {
      activeCard: card,
      clozeRound: { questions, answers: {} },
      pendingQuestions: questions,
      awaitingNextCard: false,
      question: questions[0]?.question || "",
      questionHint: questions[0]?.hint || "",
      questionKind: "action",
    };
  }
  return {
    activeCard: card,
    clozeRound: null,
    pendingQuestions: [],
    awaitingNextCard: false,
    question: card.question,
    questionHint: card.explanation || "",
    questionId: `${card.question}:${(card.options || []).map((item) => item.id).join(",")}`,
    choiceLabel: "确认选择",
    questionKind: "preference",
  };
}

const blankCell = () => ({
  summary: "",
  text: "",
  status: "待核实",
  sourceIds: [],
});

function nestedCells(cells, candidates = [], criteria = []) {
  const next = {};
  for (const candidate of candidates) {
    next[candidate.id] = next[candidate.id] || {};
    for (const criterion of criteria) {
      next[candidate.id][criterion.id] = blankCell();
    }
  }
  for (const cell of cells || []) {
    if (!cell?.candidateId || !cell?.criterionId) continue;
    next[cell.candidateId] = next[cell.candidateId] || {};
    next[cell.candidateId][cell.criterionId] = {
      summary: cell.summary || "",
      text: cell.summary || "",
      status: cell.status || "待核实",
      sourceIds: [],
    };
  }
  return next;
}

export function formFoundation(workspace, foundation) {
  const candidates = (foundation.table?.candidates || []).map((item) => ({
    id: item.id,
    name: item.label,
    role: item.explanation || "",
    status: "继续了解",
  }));
  const criteria = (foundation.table?.criteria || []).map((item) => ({
    id: item.id,
    name: item.label,
    priority: item.hardLine ? "必须满足" : "优先考虑",
    description: "",
  }));
  const next = {
    ...workspace,
    formed: true,
    ...(foundation.guided && {
      guided: true,
      guidancePending: Boolean(foundation.initialPanel || (foundation.goal && !(foundation.instantCard && foundation.card))),
      initialPanelPending: !!foundation.initialPanel,
    }),
    decisionStage: { id: makeId("stage"), answers: [] },
    framework: "selection",
    tableKind: "comparison",
    title: foundation.title || workspace.title,
    goal: foundation.goal || "",
    activeStepLabel: foundation.nodeTitle || "",
    candidates,
    criteria,
    arenaIds: candidates.slice(0, 3).map((item) => item.id),
    cells: nestedCells(foundation.table?.cells, candidates, criteria),
    decision: null,
    cardSnapshot: undefined,
    stage: "framing",
  };
  if (next.guidancePending) return { ...next, activeCard: null, pendingQuestions: [], awaitingNextCard: true };
  return { ...next, ...cardFields(limitStageCard(next, foundation.card)) };
}

export function proposalInsight(workspace, proposal) {
  const reason = proposal.reason || "确认后写入对照表。";
  if (proposal.addCandidate) {
    return {
      id: makeId("insight"),
      status: "待确认",
      sourceText: reason,
      reason,
      apply: {
        addCandidate: {
          id: proposal.addCandidate.id,
          name: proposal.addCandidate.label,
          role: proposal.addCandidate.explanation || "",
        },
        sourceTitle: "新增方案",
      },
    };
  }
  if (proposal.addCriterion) {
    return {
      id: makeId("insight"),
      status: "待确认",
      sourceText: reason,
      reason,
      apply: {
        addCriterion: {
          id: proposal.addCriterion.id,
          name: proposal.addCriterion.label,
          priority: proposal.addCriterion.hardLine ? "必须满足" : "优先考虑",
        },
        sourceTitle: "新增维度",
      },
    };
  }
  const candidate = (workspace.candidates || []).find((item) => item.id === proposal.candidateId);
  const criterion = (workspace.criteria || []).find((item) => item.id === proposal.criterionId);
  if (!candidate || !criterion) return null;
  return {
    id: makeId("insight"),
    status: "待确认",
    sourceText: reason,
    reason,
    baseline: clone(workspace.cells?.[candidate.id]?.[criterion.id] || {}),
    apply: {
      candidateId: candidate.id,
      candidateName: candidate.name,
      criterionId: criterion.id,
      criterionName: criterion.name,
      cellText: proposal.summary || "",
      cellSummary: proposal.summary || "",
      cellStatus: proposal.status || "待核实",
      nextCheck: proposal.nextCheck,
      sourceTitle: "编排提议",
    },
  };
}

export function normalizeBoard(board) {
  if (!board || typeof board !== "object") return null;
  const document = String(board.document || "").trim();
  const title = String(board.title || "")
    .trim()
    .slice(0, 32);
  if (!title || document.length < 8 || document.length > 80_000) return null;
  if (!/<\w+/.test(document)) return null;
  return { title, document };
}

export function addProposedCandidate(workspace, item) {
  if (!item || workspace.candidates.some((candidate) => candidate.id === item.id)) return workspace;
  const candidate = {
    id: item.id || makeId("candidate"),
    name: item.name,
    role: item.role || "",
    status: "继续了解",
  };
  const arena = workspace.arenaIds || [];
  // 新方案先铺满待核实的格子，之后针对它的改格提议才有地方落。
  const row = Object.fromEntries((workspace.criteria || []).map(({ id }) => [id, blankCell()]));
  return {
    ...workspace,
    candidates: [...workspace.candidates, candidate],
    arenaIds: arena.length < 3 ? [...arena, candidate.id] : arena,
    cells: { ...(workspace.cells || {}), [candidate.id]: row },
    history: [event("添加方案", candidate.name), ...(workspace.history || [])],
  };
}

export function addProposedCriterion(workspace, item) {
  if (!item || workspace.criteria.some((criterion) => criterion.id === item.id)) return workspace;
  const { id } = item;
  return {
    ...workspace,
    criteria: [
      ...workspace.criteria,
      {
        id: id || makeId("criterion"),
        name: item.name,
        priority: item.priority || "优先考虑",
        description: "",
      },
    ],
    cells: Object.fromEntries(
      Object.entries(workspace.cells || {}).map(([candidateId, row]) => [candidateId, { ...row, [id]: blankCell() }]),
    ),
    history: [event("添加维度", item.name), ...(workspace.history || [])],
  };
}
