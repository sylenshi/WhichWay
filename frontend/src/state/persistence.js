import { ensureDecisionHistory } from "../lib/decision-history.js";
import { normalizeMemoryProfile } from "../lib/memory-profile.js";
import { coldDemo } from "../lib/demo-cold.js";
import { thesisDemo } from "../lib/demo-thesis.js";
import { internDemo } from "../lib/demo-intern.js";
import { conversationShowcase } from "../lib/showcases.js";
import { hk, thesis, intern, defaultMemory, driveTree, demoInterfaceCopy } from "./fixtures.js";
import { clone, makeId, blankWorkspace } from "./workspace.js";
import { normalizeWorkspace } from "./foundation.js";
import { mergeSources } from "./live-turn.js";

export const storageKey = "whichway-workspace-v11";

export const initialState = {
  version: 8,
  activeWorkspaceId: "ws-hk",
  workspaces: [hk, thesis, intern],
  memory: defaultMemory,
  drive: driveTree,
};

export function freshDemoState() {
  const workspaces = [coldDemo, thesisDemo, internDemo].map((w) => ensureDecisionHistory(clone(w)));
  return {
    version: 11,
    demoVersion: 3,
    activeWorkspaceId: "ws-grad",
    workspaces,
    memory: clone(defaultMemory),
    drive: clone(driveTree),
  };
}

const refreshDemoInterfaceCopy = (workspace) => {
  if (!["cold", "thesis", "intern"].includes(workspace.demoScenario)) return workspace;
  const refresh = (snapshot) => {
    if (!snapshot) return snapshot;
    const next = { ...snapshot };
    for (const field of ["questionHint", "stepLabel", "hint", "date", "role", "question", "placeholder", "name"]) {
      if (demoInterfaceCopy.has(next[field])) {
        next[field] = demoInterfaceCopy.get(next[field]);
      }
    }
    if (next.pendingQuestions) next.pendingQuestions = next.pendingQuestions.map(refresh);
    if (next.cardSnapshot) next.cardSnapshot = refresh(next.cardSnapshot);
    if (next.candidates) next.candidates = next.candidates.map(refresh);
    if (next.chat)
      next.chat = next.chat.map((message) =>
        message.who === "ai" && demoInterfaceCopy.has(message.text)
          ? { ...message, text: demoInterfaceCopy.get(message.text) }
          : message,
      );
    return next;
  };
  return {
    ...refresh(workspace),
    decisionNodes: (workspace.decisionNodes || []).map((node) => ({
      ...node,
      snapshot: refresh(node.snapshot),
    })),
    branchDrafts: Object.fromEntries(
      Object.entries(workspace.branchDrafts || {}).map(([id, snapshot]) => [id, refresh(snapshot)]),
    ),
  };
};

const builtinIds = new Set(["ws-cold", "ws-grad", "ws-job", "ws-hk"]);

export function productState() {
  const live = blankWorkspace("ws-live");
  const decision = {
    ...ensureDecisionHistory(clone(internDemo)),
    showcase: "decision",
    title: "求职规划",
    visualization: {
      module: "chart",
      mode: "interactive",
      title: "Offer 取舍对比",
      reason: "先核对薪资底线，再切换到作息、业务或带教，看各家的取舍。",
      criterionIds: ["comp", "hours", "brand", "mentor"],
    },
  };
  return {
    version: 12,
    demoVersion: 4,
    activeWorkspaceId: live.id,
    workspaces: [normalizeWorkspace(conversationShowcase), decision, live],
    memory: clone(defaultMemory),
    drive: clone(driveTree),
  };
}

export function assembleProduct(saved) {
  const product = productState();
  const showcases = product.workspaces.filter((workspace) => workspace.showcase);
  const own = (saved?.workspaces || [])
    .filter((workspace) => !workspace.showcase && !builtinIds.has(workspace.id) && !workspace.demoScenario)
    .map((workspace) => {
      // 旧版把检索来源挂在单条消息上；现在统一收进参考源，升级后不丢。
      const normalized = mergeSources(
        ensureDecisionHistory(normalizeWorkspace(workspace)),
        (workspace.chat || []).flatMap(({ sources }) => sources || []),
      );
      return normalized.title === "新的长程决策" ? { ...normalized, title: "新决策" } : normalized;
    });
  const workspaces = [
    ...showcases,
    ...(own.length ? own : product.workspaces.filter((workspace) => !workspace.showcase)),
  ];
  const activeStillThere = workspaces.some((workspace) => workspace.id === saved?.activeWorkspaceId);
  let activeWorkspaceId =
    activeStillThere && !builtinIds.has(saved.activeWorkspaceId) ? saved.activeWorkspaceId : product.activeWorkspaceId;
  const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
  if (active?.archived) {
    const open = [...workspaces].reverse().find((workspace) => !workspace.showcase && !workspace.archived);
    if (open) activeWorkspaceId = open.id;
    else {
      const fresh = blankWorkspace(makeId("workspace"));
      workspaces.push(fresh);
      activeWorkspaceId = fresh.id;
    }
  }
  return {
    ...product,
    ...(Array.isArray(saved?.adminBatch?.rows) && { adminBatch: saved.adminBatch }),
    activeWorkspaceId,
    workspaces,
    workspaceGroups: [
      ...new Set([
        ...(Array.isArray(saved?.workspaceGroups) ? saved.workspaceGroups : []),
        ...workspaces.map((item) => item.group).filter(Boolean),
      ]),
    ],
    workspaceGroupSort: saved?.workspaceGroupSort === "manual" ? "manual" : "updated",
    workspaceGroupTimes: saved?.workspaceGroupTimes || {},
    memory: saved?.memory?.length ? saved.memory : product.memory,
    memoryProfile: normalizeMemoryProfile(saved?.memoryProfile),
    drive: saved?.drive?.length ? saved.drive : product.drive,
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const value = JSON.parse(raw);
      if (
        (value?.version === 11 || value?.version === 12) &&
        Array.isArray(value.workspaces) &&
        value.workspaces.length
      ) {
        return assembleProduct(value);
      }
      if (value?.version === 8 && Array.isArray(value.workspaces) && value.workspaces.length) {
        const fresh = freshDemoState();
        const saved = value.workspaces.map((w) =>
          ensureDecisionHistory(normalizeWorkspace(refreshDemoInterfaceCopy(w))),
        );
        const additions = fresh.workspaces.filter((w) => !saved.some((old) => old.id === w.id));
        return {
          ...value,
          version: 11,
          activeWorkspaceId: additions.length ? fresh.activeWorkspaceId : value.activeWorkspaceId,
          workspaces: [...additions, ...saved],
          memory: value.memory?.length ? value.memory : clone(defaultMemory),
          drive: value.drive?.length ? value.drive : clone(driveTree),
        };
      }
    }
  } catch {
    /* ignore storage parse error */
  }
  return productState();
}
