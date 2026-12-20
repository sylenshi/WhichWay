const copy = (value) => JSON.parse(JSON.stringify(value));

export const clearedBranchAdvice = {
  choiceAdvice: null,
  clozeAdvice: null,
  guidancePending: false,
  initialPanelPending: false,
};
const fields = [
  "demoScenario",
  "demoStage",
  "questionKind",
  "tableKind",
  "questionId",
  "rules",
  "currentTask",
  "inheritedConditions",
  "timeBoundary",
  "noCommitment",
  "constraints",
  "choiceLabel",
  "activeStepLabel",
  "stageGuide",
  "activeCard",
  "clozeRound",
  "awaitingNextCard",
  "pendingNodeTitle",
  "batchReplay",
  "decisionStage",
  "decisionRounds",
  "closure",
  "pendingQuestions",
  "cardSnapshot",
  "questionHint",
  "title",
  "goal",
  "guided",
  "background",
  "question",
  "relation",
  "framework",
  "formed",
  "stage",
  "candidates",
  "criteria",
  "arenaIds",
  "cells",
  "sources",
  "actions",
  "hypotheses",
  "milestones",
  "leap",
  "pathSteps",
  "decision",
  "chat",
  "suggestions",
  "board",
  "decisionCanvas",
  "visualization",
];

export function decisionSnapshot(workspace) {
  return copy({
    stageGuide: null,
    ...Object.fromEntries(fields.filter((key) => workspace[key] !== undefined).map((key) => [key, workspace[key]])),
  });
}

// Old event nodes contain no table. Keep them separately; never invent historical snapshots.
export function ensureDecisionHistory(workspace) {
  if (Array.isArray(workspace.decisionNodes)) return workspace;
  const node = workspace.decision
    ? {
        id: `retained-${workspace.id}`,
        parentId: null,
        date: workspace.decision.decidedAt,
        title: `选择${workspace.decision.choiceName}`,
        origin: "retained",
        snapshot: decisionSnapshot(workspace),
      }
    : null;
  return {
    ...workspace,
    decisionNodes: node ? [node] : [],
    headDecisionId: node?.id || null,
    draftBaseId: node?.id || null,
    legacyBranches: copy(workspace.branches || []),
    branches: [],
  };
}

export function workspaceAtDecision(workspace, nodeId) {
  const node = workspace.decisionNodes?.find((item) => item.id === nodeId);
  if (!node) return workspace;
  const snapshot = copy(node.snapshot);
  return {
    ...workspace,
    currentTask: null,
    pendingQuestions: [],
    ...snapshot,
    closure: snapshot.closure ?? null,
    decisionRounds: snapshot.decisionRounds,
    background: snapshot.background ?? null,
    board: Object.prototype.hasOwnProperty.call(node.snapshot || {}, "board") ? snapshot.board || null : null,
    stageGuide: snapshot.stageGuide ?? null,
    decisionCanvas: snapshot.decisionCanvas ?? null,
    visualization: snapshot.visualization ?? null,
    ...clearedBranchAdvice,
    id: workspace.id,
  };
}

/**
 * Hierarchical Git Swimlane Layout:
 * - X axis aligns strictly by tree stage depth (`col`), so sibling alternatives stack in the same column
 *   rather than staircasing infinitely to the right.
 * - Y axis assigns contiguous lanes per DFS subtree, mathematically guaranteeing zero edge crossings
 *   and zero node collisions across arbitrary multi-branch trees.
 */
export function decisionGraphLayout(nodes) {
  if (!Array.isArray(nodes) || !nodes.length) return [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const childrenMap = new Map();
  const roots = [];

  for (const node of nodes) {
    if (node.parentId && byId.has(node.parentId)) {
      const list = childrenMap.get(node.parentId) || [];
      list.push(node);
      childrenMap.set(node.parentId, list);
    } else {
      roots.push(node);
    }
  }

  const placed = new Map();
  let nextLane = 0;

  function visit(node, col, lane) {
    const x = 112 + col * 196;
    const y = 22 + lane * 60;
    placed.set(node.id, { ...node, col, lane, x, y });
    const kids = childrenMap.get(node.id) || [];
    kids.forEach((child, idx) => {
      const childLane = idx === 0 ? lane : ++nextLane;
      visit(child, col + 1, childLane);
    });
  }

  roots.forEach((root, idx) => {
    const rootLane = idx === 0 ? 0 : ++nextLane;
    visit(root, 0, rootLane);
  });

  for (const node of nodes) {
    if (!placed.has(node.id)) {
      const lane = ++nextLane;
      placed.set(node.id, { ...node, col: 0, lane, x: 112, y: 22 + lane * 60 });
    }
  }

  return nodes.map((n) => placed.get(n.id));
}

export function activeLineageIds(nodes, targetId) {
  const lineage = new Set();
  if (!targetId || !Array.isArray(nodes)) return lineage;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let cur = byId.get(targetId);
  let guard = 0;
  while (cur && guard++ < 100) {
    lineage.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : null;
  }
  return lineage;
}
