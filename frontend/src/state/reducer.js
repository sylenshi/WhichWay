import { isFactNode } from "../decision/stage-nodes.js";
import { memorySettings, withDecisionMemory } from "../lib/decision-memory.js";
import { coldTurns, maxColdTurns } from "../chat/cold-start.js";
import { snapshotWorkspace } from "../lib/orchestrate.js";
import { canvasInputKey } from "../decision/canvas-data.js";
import { applyMemoryEdits, emptyMemoryProfile, mergeMemoryEntries, normalizeMemoryProfile } from "../lib/memory-profile.js";
import { clearedBranchAdvice, decisionSnapshot, ensureDecisionHistory } from "../lib/decision-history.js";
import { automaticWrapUpDue, decisionRoundCount, limitStageCard } from "../lib/decision-stage.js";
import { nextColdStage } from "../lib/demo-cold.js";
import { nextThesisQuestion, branchThesisAfterRevision } from "../lib/demo-thesis.js";
import { branchInternAfterRevision } from "../lib/demo-intern.js";
import {
  makeId,
  date,
  clone,
  autoSummary,
  extractMonthPrefix,
  compactChoiceTitle,
  stashActiveDraft,
  activateBranchFromNode,
  updateWorkspace,
  event,
  defaultTitlePattern,
  nextDefaultTitle,
  topicTitle,
  draftSignature,
  blankWorkspace,
} from "./workspace.js";
import {
  defaultArenaIds,
  cardFields,
  normalizeBoard,
  addProposedCandidate,
  addProposedCriterion,
} from "./foundation.js";
import {
  interpretMessage,
  applyInsight,
  applyResearchEvidence,
  isLiveWorkspace,
  canStartDecisionGuidance,
  chatLine,
  mergeBackground,
  mergeSources,
  appendOrchestration,
  retitleHead,
  saveWrapUp,
  replayQuestionNode,
  answerLiveCloze,
  answerLiveBatch,
  answerLiveChoice,
  confirmLiveChoice,
  crystallize,
} from "./live-turn.js";
import { freshDemoState } from "./persistence.js";

export function reducer(state, action) {
  const p = action.payload;
  if (action.type === "UPDATE_MEMORY_PROFILE") {
    const current = state.memoryProfile || emptyMemoryProfile;
    if (p.revision !== current.revision) return state;
    let entries;
    switch (p.operation) {
      case "reset": entries = []; break;
      case "undo": entries = normalizeMemoryProfile({ entries: p.entries }).entries; break;
      case "import": entries = mergeMemoryEntries(current.entries, p.entries); break;
      case "edit": entries = applyMemoryEdits(current.entries, p.edits); break;
      default: return state;
    }
    if (entries.length === current.entries.length && entries.every((entry, index) => entry === current.entries[index]))
      return state;
    const removed = new Set(current.entries.map((item) => item.id));
    for (const entry of entries) removed.delete(entry.id);
    const workspaces = removed.size ? state.workspaces.map((workspace) => {
      if (!workspace.memorySettings) return workspace;
      const settings = memorySettings(workspace.memorySettings);
      for (const id of removed) delete settings.corrections[id];
      settings.included = settings.included.filter((id) => !removed.has(id));
      return { ...workspace, memorySettings: settings };
    }) : state.workspaces;
    return { ...state, workspaces, memoryProfile: { ...current, entries, revision: current.revision + 1 } };
  }
  if (action.type === "START_CONVERSATION") {
    const text = String(p?.text || "").trim();
    if (
      !text ||
      typeof p?.draftId !== "string" ||
      !p.draftId ||
      state.workspaces.some((item) => item.conversationDraftId === p.draftId)
    )
      return state;
    const group = String(p.group || "")
      .trim()
      .slice(0, 40);
    const groups = new Set([
      ...(state.workspaceGroups || []),
      ...state.workspaces.map((item) => item.group).filter(Boolean),
    ]);
    if (group && !groups.has(group)) return state;
    const workspaceId = p.draftId.replace(/^conversation-draft-/, "workspace-");
    const created = reducer(state, { type: "NEW_WORKSPACE", payload: { group, workspaceId } });
    const next = reducer(created, { type: "SEND_CHAT", payload: { text, attachment: p.attachment } });
    const workspace = next.workspaces.find((item) => item.id === next.activeWorkspaceId);
    const title = topicTitle(text) || text.slice(0, 12);
    return {
      ...next,
      workspaces: next.workspaces.map((item) =>
        item.id === workspace.id ? { ...item, title, conversationDraftId: p.draftId, ...(p.memorySettings && { memorySettings: memorySettings(p.memorySettings) }) } : item,
      ),
      drive: next.drive.map((project) => (project.projectId === workspace.id ? { ...project, name: title } : project)),
    };
  }
  if (action.type === "MANAGE_WORKSPACE_GROUP") {
    const groups = [
      ...new Set([
        ...(state.workspaceGroups || []),
        ...state.workspaces
          .filter((item) => !item.showcase)
          .map((item) => item.group)
          .filter(Boolean),
      ]),
    ];
    const name = String(p?.name || "")
      .trim()
      .slice(0, 40);
    const nextName = String(p?.value || "")
      .trim()
      .slice(0, 40);
    if (["sort", "reorder"].includes(p?.operation)) {
      const order = Array.isArray(p.groups) ? p.groups : groups;
      if (
        order.length !== groups.length ||
        new Set(order).size !== groups.length ||
        order.some((group) => !groups.includes(group))
      )
        return state;
      return {
        ...state,
        workspaceGroupSort: p.operation === "reorder" || p.value === "manual" ? "manual" : "updated",
        workspaceGroups: order,
      };
    }
    if (p?.operation === "create")
      return name && !groups.includes(name)
        ? {
            ...state,
            workspaceGroups: [...groups, name],
            workspaceGroupTimes: { ...state.workspaceGroupTimes, [name]: Date.now() },
          }
        : state;
    if (!groups.includes(name) || !["rename", "delete"].includes(p?.operation)) return state;
    if (p.operation === "rename" && (!nextName || (nextName !== name && groups.includes(nextName)))) return state;
    return {
      ...state,
      workspaceGroups:
        p.operation === "delete"
          ? groups.filter((group) => group !== name)
          : groups.map((group) => (group === name ? nextName : group)),
      workspaceGroupTimes: {
        ...Object.fromEntries(Object.entries(state.workspaceGroupTimes || {}).filter(([group]) => group !== name)),
        ...(p.operation === "rename" ? { [nextName]: Date.now() } : {}),
      },
      workspaces: state.workspaces.map((item) =>
        !item.showcase && item.group === name ? { ...item, group: p.operation === "delete" ? "" : nextName } : item,
      ),
    };
  }
  if (action.type === "MANAGE_WORKSPACES") {
    const ids = new Set(p?.ids || []);
    const targets = state.workspaces.filter((item) => ids.has(item.id) && !item.showcase);
    if (!targets.length) return state;
    const allowed = new Set(targets.map((item) => item.id));
    const operations = ["pin", "rename", "group", "archive", "delete"];
    if (!operations.includes(p.operation)) return state;
    if (p.operation === "rename" && !String(p.value || "").trim()) return state;
    const workspaces = state.workspaces.flatMap((item) => {
      if (!allowed.has(item.id)) return [item];
      if (p.operation === "delete") return [];
      if (p.operation === "pin") return [{ ...item, pinned: Boolean(p.value) }];
      if (p.operation === "rename") return [{ ...item, title: String(p.value).trim().slice(0, 80) }];
      if (p.operation === "group")
        return [
          {
            ...item,
            group: String(p.value || "")
              .trim()
              .slice(0, 40),
          },
        ];
      return [{ ...item, archived: true, archivedAt: new Date().toISOString() }];
    });
    const active = workspaces.find((item) => item.id === state.activeWorkspaceId && !item.archived);
    const fallback =
      workspaces.find((item) => !item.showcase && !item.archived) || workspaces.find((item) => !item.archived);
    return {
      ...state,
      activeWorkspaceId: active?.id || fallback?.id || workspaces[0]?.id,
      workspaces,
      workspaceGroups: [
        ...new Set([
          ...(state.workspaceGroups || []),
          ...state.workspaces
            .filter((item) => !item.showcase)
            .map((item) => item.group)
            .filter(Boolean),
          ...(p.operation === "group" && String(p.value || "").trim() ? [String(p.value).trim().slice(0, 40)] : []),
        ]),
      ],
      workspaceGroupTimes:
        p.operation === "group" && String(p.value || "").trim()
          ? { ...state.workspaceGroupTimes, [String(p.value).trim().slice(0, 40)]: Date.now() }
          : state.workspaceGroupTimes,
      drive: (state.drive || []).flatMap((project) => {
        if (!allowed.has(project.projectId)) return [project];
        if (p.operation === "delete") return [];
        return [p.operation === "rename" ? { ...project, name: String(p.value).trim().slice(0, 80) } : project];
      }),
    };
  }
  if (action.type === "RESET") return freshDemoState();
  if (action.type === "SWITCH_WORKSPACE") {
    return state.workspaces.some((w) => w.id === p) ? { ...state, activeWorkspaceId: p } : state;
  }
  if (action.type === "ARCHIVE_WORKSPACE") {
    const id = typeof p === "string" ? p : p?.id;
    const target = state.workspaces.find((workspace) => workspace.id === id);
    if (!target || target.showcase || target.archived) return state;
    const workspaces = state.workspaces.map((workspace) =>
      workspace.id === id ? { ...workspace, archived: true, archivedAt: new Date().toISOString() } : workspace,
    );
    const nextActive =
      state.activeWorkspaceId === id
        ? workspaces.find((workspace) => !workspace.showcase && !workspace.archived) ||
          workspaces.find((workspace) => workspace.showcase)
        : null;
    return {
      ...state,
      activeWorkspaceId: nextActive?.id || state.activeWorkspaceId,
      workspaces,
    };
  }
  if (action.type === "RESTORE_WORKSPACE") {
    const id = typeof p === "string" ? p : p?.id;
    const target = state.workspaces.find((workspace) => workspace.id === id);
    if (!target?.archived || target.showcase) return state;
    return {
      ...state,
      activeWorkspaceId: id,
      workspaces: state.workspaces.map((workspace) =>
        workspace.id === id ? { ...workspace, archived: false } : workspace,
      ),
    };
  }
  if (action.type === "NEW_WORKSPACE") {
    const group = String(p?.group || "")
      .trim()
      .slice(0, 40);
    const workspaceId = p?.workspaceId || makeId("workspace");
    if (state.workspaces.some((item) => item.id === workspaceId)) return state;
    const w = {
      ...blankWorkspace(workspaceId),
      title: nextDefaultTitle(state.workspaces),
      ...(group ? { group } : {}),
    };
    const project = {
      id: makeId("drive"),
      projectId: w.id,
      name: w.title,
      kind: "project",
      children: [{ id: makeId("dir"), name: "收件箱", kind: "folder", children: [] }],
    };
    return {
      ...state,
      activeWorkspaceId: w.id,
      workspaces: [...state.workspaces, w],
      workspaceGroups: group ? [...new Set([...(state.workspaceGroups || []), group])] : state.workspaceGroups,
      workspaceGroupTimes: group ? { ...state.workspaceGroupTimes, [group]: Date.now() } : state.workspaceGroupTimes,
      drive: [...(state.drive || []), project],
    };
  }
  if (action.type === "ADD_DRIVE_FILE") {
    const projectId = p?.projectId;
    const file = p?.file;
    if (!projectId || !file?.name) return state;
    const appendToFolder = (nodes, folderId) =>
      nodes.map((node) => {
        if (node.kind !== "folder") return node;
        if (node.id === folderId) return { ...node, children: [...(node.children || []), file] };
        if (!node.children?.length) return node;
        const children = appendToFolder(node.children, folderId);
        return children.some((child, index) => child !== node.children[index]) ? { ...node, children } : node;
      });
    const drive = (state.drive || []).map((project) => {
      if (project.projectId !== projectId && project.id !== projectId) return project;
      const children = project.children || [];
      if (p.folderId) {
        const next = appendToFolder(children, p.folderId);
        if (next.some((child, index) => child !== children[index])) return { ...project, children: next };
      }
      const inbox = children.find((item) => item.kind === "folder");
      if (!inbox) {
        return {
          ...project,
          children: [{ id: makeId("dir"), name: "资料夹", kind: "folder", children: [file] }],
        };
      }
      return {
        ...project,
        children: children.map((item) =>
          item.id === inbox.id ? { ...item, children: [...(item.children || []), file] } : item,
        ),
      };
    });
    return { ...state, drive };
  }

  return updateWorkspace(
    state,
    (originalWorkspace) => {
      if (originalWorkspace.showcase || originalWorkspace.archived) return originalWorkspace;
      const w = ensureDecisionHistory(originalWorkspace);
      const draftActions = [
        "SET_FRAMEWORK",
        "PUBLISH_JOB_FIT",
        "TOGGLE_ARENA_CANDIDATE",
        "SET_PRIMARY_CANDIDATE",
        "EDIT_CELL_NOTE",
        "UPDATE_CELL_STATUS",
        "SAVE_CELL_ASSESSMENT",
        "ADD_CANDIDATE",
        "ADD_CRITERION",
        "ADD_SOURCE",
        "ADD_ACTION",
        "COMPLETE_ACTION",
        "NOTE_RESULT",
        "ACCEPT_INSIGHT",
        "ANSWER_CLOZE_STEP",
        "ANSWER_QUESTION_BATCH",
        "SKIP_CLOZE_STEP",
      ];
      if ((w.decision || (w.closure && w.closure.status !== "draft")) && draftActions.includes(action.type)) return w;

      if (
        isLiveWorkspace(w) &&
        automaticWrapUpDue(w) &&
        (["ANSWER_CLOZE_STEP", "ANSWER_QUESTION_BATCH", "ANSWER_CHOICE", "MAKE_DECISION"].includes(action.type) ||
          (action.type === "SEND_CHAT" && !p?.advice))
      )
        return w;

      switch (action.type) {
        case "TOGGLE_KEY_FACT": {
          const node = w.decisionNodes.find(item => item.id === p.nodeId);
          if (!isFactNode(node)) return w;
          const ids = new Set(w.importantFacts || []);
          if (!ids.delete(node.id)) ids.add(node.id);
          return { ...w, importantFacts: [...ids] };
        }
        case "SET_DECISION_MEMORY":
          if (!isLiveWorkspace(w) || w.showcase || w.archived) return w;
          return { ...w, memorySettings: memorySettings(p), canvasEdit: (w.canvasEdit || 0) + 1, canvasDirty: true };
        case "CANVAS_RESULT":
          if (
            p.workspaceId !== w.id ||
            p.edit !== w.canvasEdit ||
            String(w.revision || 0) !== p.revision ||
            (w.draftBaseId || w.headDecisionId || "") !== p.branch
          )
            return w;
          return {
            ...mergeSources(w, p.sources),
            decisionCanvas: p.canvas,
            canvasAnalyzedTurn: p.turn,
            canvasDirty: false,
          };
        case "GALLERY_ADD":
          if (p.workspaceId !== w.id) return w;
          return { ...w, canvasGallery: [p, ...(w.canvasGallery || [])] };
        case "GALLERY_RENAME":
          return {
            ...w,
            canvasGallery: (w.canvasGallery || []).map((entry) =>
              entry.id === p.id ? { ...entry, title: p.title } : entry,
            ),
          };
        case "GALLERY_DELETE":
          return { ...w, canvasGallery: (w.canvasGallery || []).filter((entry) => entry.id !== p) };
        case "SET_FRAMEWORK":
          return { ...w, framework: p };
        case "TOGGLE_ARENA_CANDIDATE": {
          if (!w.candidates.some((c) => c.id === p) || w.decision?.choiceId === p) return w;
          const current = Array.isArray(w.arenaIds) && w.arenaIds.length ? w.arenaIds : defaultArenaIds(w.candidates);
          if (current.includes(p)) {
            if (current.length <= 1) return w;
            return { ...w, arenaIds: current.filter((id) => id !== p) };
          }
          if (current.length < 3) return { ...w, arenaIds: [...current, p] };
          return w;
        }
        case "SET_PRIMARY_CANDIDATE": {
          const target = w.candidates.find((c) => c.id === p);
          if (!target || w.decision || ["当前主线", "重点推进"].includes(target.status)) return w;
          const nextCandidates = (w.candidates || []).map((c) => {
            if (c.id === p) return { ...c, status: "当前主线" };
            if (c.status === "当前主线" || c.status === "重点推进") return { ...c, status: "继续了解" };
            return c;
          });
          const currentArena =
            Array.isArray(w.arenaIds) && w.arenaIds.length ? w.arenaIds : defaultArenaIds(nextCandidates);
          const arenaIds = [p, ...currentArena.filter((id) => id !== p)].slice(0, 3);
          return {
            ...w,
            candidates: nextCandidates,
            arenaIds,
            history: [event("调整当前主线", target.name, "拐点"), ...w.history],
          };
        }
        case "SAVE_CELL_ASSESSMENT": {
          const { candidateId, criterionId, text, status } = p || {};
          if (
            !w.candidates.some((c) => c.id === candidateId) ||
            !w.criteria.some((k) => k.id === criterionId) ||
            !["满足", "部分满足", "不满足", "待核实", "个人取舍"].includes(status)
          )
            return w;
          const prev = w.cells?.[candidateId]?.[criterionId] || { sourceIds: [] };
          const clean = String(text || "").trim();
          return {
            ...w,
            cells: {
              ...w.cells,
              [candidateId]: {
                ...w.cells?.[candidateId],
                [criterionId]: { ...prev, status, text: clean, summary: autoSummary(clean) || "" },
              },
            },
          };
        }
        case "EDIT_CELL_NOTE": {
          const { candidateId, criterionId, text } = p || {};
          if (
            !text?.trim() ||
            !w.candidates.some((c) => c.id === candidateId) ||
            !w.criteria.some((k) => k.id === criterionId)
          ) {
            return w;
          }
          const prev = w.cells?.[candidateId]?.[criterionId] || {
            status: "待核实",
            sourceIds: [],
          };
          if (prev.text === text.trim()) return w;
          return {
            ...w,
            cells: {
              ...w.cells,
              [candidateId]: {
                ...w.cells[candidateId],
                [criterionId]: {
                  ...prev,
                  text: text.trim(),
                  summary: autoSummary(text.trim()),
                },
              },
            },
          };
        }
        case "UPDATE_CELL_STATUS": {
          const { candidateId, criterionId, status } = p || {};
          if (
            !w.candidates.some((c) => c.id === candidateId) ||
            !w.criteria.some((k) => k.id === criterionId) ||
            !["满足", "部分满足", "不满足", "待核实"].includes(status)
          ) {
            return w;
          }
          const prev = w.cells?.[candidateId]?.[criterionId] || {
            summary: "",
            text: "",
            status: "待核实",
            sourceIds: [],
          };
          if (prev.status === status) return w;
          return {
            ...w,
            cells: {
              ...w.cells,
              [candidateId]: {
                ...(w.cells[candidateId] || {}),
                [criterionId]: { ...prev, status },
              },
            },
          };
        }
        case "ADD_CANDIDATE": {
          const candidate = {
            id: makeId("candidate"),
            name: p.name,
            role: p.role || "补充备选",
            status: p.status || "继续了解",
          };
          const currentArena =
            Array.isArray(w.arenaIds) && w.arenaIds.length ? w.arenaIds : defaultArenaIds(w.candidates);
          const arenaIds = currentArena.length < 3 ? [...currentArena, candidate.id] : currentArena;
          return {
            ...w,
            candidates: [...w.candidates, candidate],
            arenaIds,
            cells: { ...w.cells, [candidate.id]: {} },
            history: [event("添加机会", candidate.name), ...w.history],
          };
        }
        case "ADD_CRITERION": {
          const item = {
            id: makeId("criterion"),
            name: p.name,
            priority: p.priority || "一般考虑",
            description: p.description || "",
          };
          return { ...w, criteria: [...w.criteria, item] };
        }
        case "ADD_SOURCE": {
          const source = {
            id: makeId("source"),
            title: p.title || "未命名资料",
            kind: p.kind || "个人记录",
            date: date(),
            text: p.text || "",
            url: p.url || "",
            candidateId: p.candidateId || "",
          };
          return { ...w, sources: [...w.sources, source] };
        }
        case "ADD_ACTION": {
          const item = {
            id: makeId("action"),
            title: p.title || "待核实事项",
            candidateId: p.candidateId || "",
            criterionId: p.criterionId || "",
            due: p.due || "",
            detail: p.detail || "",
            status: "待完成",
          };
          return { ...w, actions: [...w.actions, item] };
        }
        case "COMPLETE_ACTION":
          return {
            ...w,
            actions: w.actions.map((a) => (a.id === p ? { ...a, status: "已完成" } : a)),
          };

        case "ANSWER_CLOZE_STEP": {
          if (isLiveWorkspace(w)) return answerLiveCloze(w, p);
          const queue = w.pendingQuestions || [];
          const step = queue.find((q) => q.id === p?.stepId) || queue[0];
          if (!step || !p?.value?.trim()) return w;
          const cleanVal = p.value.trim();
          const normalizedValue = cleanVal.replace(/\s+/g, "");
          const matched =
            p.preset || (step.presets || []).find((sample) => sample.value.replace(/\s+/g, "") === normalizedValue);
          const patch = matched?.cellPatch || null;
          const rulePatch =
            matched?.rulePatch ||
            (w.demoScenario === "cold" && step.id === "cold-cloze-1" ? { timeBoundary: cleanVal } : null);
          const target = patch || step.targetCell || null;

          const src = {
            id: makeId("source"),
            title: patch?.sourceTitle || target?.sourceTitle || step.stepLabel || "阶段补充记录",
            kind: patch?.sourceKind || target?.sourceKind || "个人核实",
            date: date(),
            text: cleanVal,
            candidateId: target?.candidateId || "",
          };

          let nextCells = clone(w.cells || {});
          if (target?.candidateId && target?.criterionId) {
            const prevCell = nextCells?.[target.candidateId]?.[target.criterionId] || {
              sourceIds: [],
            };
            nextCells = {
              ...nextCells,
              [target.candidateId]: {
                ...(nextCells[target.candidateId] || {}),
                [target.criterionId]: {
                  ...prevCell,
                  summary: patch?.summary || autoSummary(cleanVal),
                  text: patch?.text || cleanVal,
                  status: patch?.status || "待核实",
                  sourceIds: [...new Set([...(prevCell.sourceIds || []), src.id])],
                },
              },
            };
          }

          const remaining = queue.filter((q) => q.id !== step.id);
          return {
            ...w,
            rules: rulePatch ? { ...(w.rules || {}), ...rulePatch } : w.rules,
            cells: nextCells,
            sources: [...(w.sources || []), src],
            pendingQuestions: remaining,
            history: [event(src.title, cleanVal), ...(w.history || [])],
          };
        }

        case "SKIP_CLOZE_STEP": {
          const queue = w.pendingQuestions || [];
          if (!queue.length) return w;
          const remaining = p ? queue.filter((q) => q.id !== p) : queue.slice(1);
          return { ...w, pendingQuestions: remaining };
        }

        case "ACTIVATE_BRANCH_DRAFT": {
          const baseNodeId = p?.baseNodeId;
          if (!baseNodeId || !w.branchDrafts?.[baseNodeId]) return w;
          const nextDrafts = stashActiveDraft(w);
          const snap = w.branchDrafts[baseNodeId];
          delete nextDrafts[baseNodeId];
          const parentId = baseNodeId === "__root__" ? null : baseNodeId;
          return {
            ...w,
            ...clone(snap),
            closure: snap.closure ?? null,
            decisionRounds: snap.decisionRounds,
            awaitingNextCard: Boolean(snap.awaitingNextCard),
            pendingNodeTitle: false,
            batchReplay: snap.batchReplay ?? null,
            stageGuide: snap.stageGuide ?? null,
            decisionCanvas: snap.decisionCanvas ?? null,
            visualization: snap.visualization ?? null,
            background: snap.background ?? null,
            id: w.id,
            decision: null,
            cardSnapshot: undefined,
            decisionNodes: w.decisionNodes,
            headDecisionId: parentId,
            draftBaseId: parentId,
            branchDrafts: nextDrafts,
            ...clearedBranchAdvice,
          };
        }

        case "SWITCH_TO_NODE_BRANCH": {
          if (!p?.nodeId) return w;
          return activateBranchFromNode(w, p.nodeId);
        }

        case "REVISE_NODE_CHOICE": {
          const targetNode = (w.decisionNodes || []).find((n) => n.id === p?.nodeId);
          if (!targetNode || !p?.choiceId) return w;

          // If a sibling branch at this exact stage already made this choice, switch to it cleanly without duplicating!
          const existingSibling = (w.decisionNodes || []).find(
            (n) =>
              (n.parentId || null) === (targetNode.parentId || null) &&
              n.snapshot?.question === targetNode.snapshot?.question &&
              (n.snapshot?.decision?.choiceId === p.choiceId || n.snapshot?.cardSnapshot?.choiceId === p.choiceId),
          );
          if (existingSibling) {
            return activateBranchFromNode(w, existingSibling.id);
          }

          const base = clone(targetNode.snapshot);
          const scope = base.decision?.scope;
          const choices =
            scope === "checkpoint"
              ? (base.cardSnapshot?.options || []).map(({ id, label }) => ({ id, name: label }))
              : base.candidates || [];
          const choice = choices.find((c) => c.id === p.choiceId);
          if (!choice || choice.blocked) return w;
          const failedRedline = (base.criteria || []).some(
            (k) => k.priority === "必须满足" && base.cells?.[choice.id]?.[k.id]?.status === "不满足",
          );
          if (failedRedline) return w;

          const nextDrafts = stashActiveDraft(w);
          const monthPrefix = extractMonthPrefix(base.activeStepLabel, targetNode.title, targetNode.date);
          const decidedAt = monthPrefix || targetNode.date || date();
          const rationale = p.rationale?.trim() || "";
          const decision = {
            choiceId: choice.id,
            choiceName: choice.name,
            rationale,
            fallback: "",
            reviewAt: "",
            decidedAt,
            ...(scope && { scope }),
          };
          const shortChoice = compactChoiceTitle(choice.name);
          const nodeTitle = monthPrefix ? `${monthPrefix} · ${shortChoice}` : `选择${shortChoice}`;

          const nextState = {
            ...w,
            ...base,
            stageGuide: base.stageGuide ?? null,
            decisionCanvas: base.decisionCanvas ?? null,
            visualization: base.visualization ?? null,
            background: base.background ?? null,
            id: w.id,
            pendingQuestions: [],
            decision,
            previousDecision: null,
            stage: "commit",
            cardSnapshot: {
              ...base.cardSnapshot,
              kind: "choice",
              date: decidedAt,
              question: base.question,
              chosenTitle: choice.name,
              choiceId: choice.id,
              rationale,
            },
            ...(scope !== "checkpoint" && {
              candidates: (base.candidates || []).map((c) => ({
                ...c,
                status: c.id === choice.id ? "当前主线" : "备选",
              })),
              arenaIds: [choice.id, ...(base.arenaIds || []).filter((id) => id !== choice.id)].slice(0, 3),
            }),
          };

          const newNode = {
            id: makeId("decision"),
            parentId: targetNode.parentId || null,
            date: decidedAt,
            title: nodeTitle,
            confirmedAt: new Date().toISOString(),
            origin: "confirmed",
            snapshot: decisionSnapshot(nextState),
          };

          let saved = {
            ...nextState,
            decisionNodes: [...w.decisionNodes, newNode],
            headDecisionId: newNode.id,
            draftBaseId: newNode.id,
            branchDrafts: nextDrafts,
            history: [
              event(`改选分支：${choice.name}`, rationale || `基于「${targetNode.title}」同阶段改选`, "拐点"),
              ...(w.history || []),
            ],
          };

          if (base.demoScenario === "thesis") {
            saved = branchThesisAfterRevision(saved, base.demoStage, { choiceId: choice.id });
          } else if (base.demoScenario === "intern") {
            saved = branchInternAfterRevision(saved, base.demoStage, { choiceId: choice.id });
          } else if (base.demoScenario === "cold" && base.demoStage === "cold-spring") {
            saved = nextColdStage({ ...saved, cardSnapshot: undefined }, choice.id);
          }

          // Remove any stale draft entry for newNode.id if downstream opened a fresh draft
          if (!saved.decision && saved.branchDrafts) {
            const cleaned = { ...saved.branchDrafts };
            delete cleaned[newNode.id];
            saved = { ...saved, branchDrafts: cleaned };
          }
          return saved;
        }

        case "REVISE_NODE_CLOZE": {
          const targetNode = (w.decisionNodes || []).find((n) => n.id === p?.nodeId);
          const cleanVal = String(p?.value || "").trim();
          if (!targetNode || !cleanVal) return w;

          const base = clone(targetNode.snapshot);
          const nextDrafts = stashActiveDraft(w);
          const monthPrefix = extractMonthPrefix(base.activeStepLabel, targetNode.title, targetNode.date);
          const decidedAt = monthPrefix || targetNode.date || date();
          const shortLabel = p.preset?.shortLabel || autoSummary(cleanVal);
          const nodeTitle = monthPrefix ? `${monthPrefix} · ${shortLabel}` : shortLabel;

          const nextState = {
            ...w,
            ...base,
            stageGuide: base.stageGuide ?? null,
            decisionCanvas: base.decisionCanvas ?? null,
            visualization: base.visualization ?? null,
            id: w.id,
            pendingQuestions: [],
            stage: "commit",
            decision: {
              choiceId: base.decision?.choiceId || "cloze-revised",
              choiceName: shortLabel,
              rationale: cleanVal,
              decidedAt,
            },
            cardSnapshot: {
              ...(base.cardSnapshot || {}),
              kind: "cloze",
              date: decidedAt,
              question: base.cardSnapshot?.question || base.question,
              filledAnswer: cleanVal,
              rationale: cleanVal,
            },
          };

          const newNode = {
            id: makeId("decision"),
            parentId: targetNode.parentId || null,
            date: decidedAt,
            title: nodeTitle,
            confirmedAt: new Date().toISOString(),
            origin: "confirmed",
            snapshot: decisionSnapshot(nextState),
          };

          let saved = {
            ...nextState,
            decisionNodes: [...w.decisionNodes, newNode],
            headDecisionId: newNode.id,
            draftBaseId: newNode.id,
            branchDrafts: nextDrafts,
            history: [event(`调整条件分支：${shortLabel}`, cleanVal, "拐点"), ...(w.history || [])],
          };

          if (base.demoScenario === "thesis") {
            saved = branchThesisAfterRevision(saved, base.demoStage, {
              value: cleanVal,
              preset: p.preset,
            });
          } else if (base.demoScenario === "intern") {
            saved = branchInternAfterRevision(saved, base.demoStage, {
              value: cleanVal,
              preset: p.preset,
            });
          }
          return saved;
        }

        case "BEGIN_DECISION_DRAFT": {
          const node = w.decisionNodes.find((n) => n.id === p?.nodeId);
          if (p?.nodeId && !node) return w;
          if (isLiveWorkspace(w) && node?.questionBatch) return replayQuestionNode(w, node);
          const inherited = node ? clone(node.snapshot) : decisionSnapshot(w);
          return {
            ...w,
            ...inherited,
            background: inherited.background ?? null,
            batchReplay: null,
            ...(isLiveWorkspace(w) && {
              closure: null,
              revision: (w.revision || 0) + 1,
              decisionRounds: inherited.decisionRounds,
              decisionStage: { id: makeId("stage"), answers: [] },
            }),
            stageGuide: inherited.stageGuide ?? null,
            decisionCanvas: inherited.decisionCanvas ?? null,
            visualization: inherited.visualization ?? null,
            id: w.id,
            cardSnapshot: undefined,
            pendingQuestions: [],
            decision: null,
            previousDecision: w.decision || w.previousDecision,
            draftBaseId: node?.id || w.headDecisionId || null,
            stage: "evidence",
            chat: inherited.chat || w.chat || [],
            history: [event("从节点重新调整", node ? `基于「${node.title}」` : "继续当前资料"), ...w.history],
          };
        }

        case "MAKE_DECISION": {
          if (isLiveWorkspace(w)) return confirmLiveChoice(w, p);
          const choice = w.candidates.find((c) => c.id === p?.choiceId);
          if (!choice || w.decision || choice.blocked) return w;
          const failedRedline = (w.criteria || []).some(
            (k) => k.priority === "必须满足" && w.cells?.[choice.id]?.[k.id]?.status === "不满足",
          );
          if (failedRedline) return w;

          const monthPrefix = extractMonthPrefix(w.activeStepLabel);
          const decidedAt = monthPrefix || date();
          const decision = {
            choiceId: choice.id,
            choiceName: choice.name,
            rationale: p.rationale?.trim() || "",
            fallback: p.fallback?.trim() || "",
            reviewAt: p.reviewAt || "",
            decidedAt,
          };
          const shortChoice = compactChoiceTitle(choice.name);
          const nodeTitle = monthPrefix ? `${monthPrefix} · ${shortChoice}` : `选择${shortChoice}`;

          const next = {
            ...w,
            pendingQuestions: [],
            decision,
            previousDecision: null,
            stage: "commit",
            cardSnapshot: {
              kind: "choice",
              date: decidedAt,
              question: w.question,
              chosenTitle: choice.name,
              choiceId: choice.id,
              rationale: decision.rationale,
            },
            candidates: w.candidates.map((c) => ({
              ...c,
              status:
                c.id === choice.id ? "当前主线" : ["当前主线", "重点推进"].includes(c.status) ? "继续了解" : c.status,
            })),
            arenaIds: [choice.id, ...(w.arenaIds || []).filter((id) => id !== choice.id)].slice(0, 3),
          };
          const parentKey = w.draftBaseId || w.headDecisionId || null;
          const node = {
            id: makeId("decision"),
            parentId: parentKey,
            date: decision.decidedAt,
            title: nodeTitle,
            confirmedAt: new Date().toISOString(),
            origin: "confirmed",
            snapshot: decisionSnapshot(next),
          };
          let nextDrafts = w.branchDrafts;
          if (nextDrafts && parentKey && nextDrafts[parentKey]) {
            nextDrafts = { ...nextDrafts };
            delete nextDrafts[parentKey];
          }
          const saved = {
            ...next,
            ...(nextDrafts ? { branchDrafts: nextDrafts } : {}),
            decisionNodes: [...w.decisionNodes, node],
            headDecisionId: node.id,
            draftBaseId: node.id,
            history: [event("确认决策：" + choice.name, decision.rationale, "拐点"), ...w.history],
          };
          if (w.demoScenario === "cold" && w.demoStage === "cold-spring") {
            return nextColdStage({ ...saved, cardSnapshot: undefined }, choice.id);
          }
          if (w.demoScenario === "thesis") {
            return nextThesisQuestion(saved, choice.id);
          }
          return saved;
        }

        case "REVERT_DECISION": {
          if (!w.decision) return w;
          const previous = w.decision;
          return {
            ...w,
            decision: null,
            cardSnapshot: undefined,
            stage: "evidence",
            draftBaseId: w.headDecisionId,
            previousDecision: {
              ...previous,
              supersededBy: p?.reason || "重新考虑",
            },
            candidates: w.candidates.map((c) =>
              ["当前主线", "重点推进"].includes(c.status) ? { ...c, status: "继续了解" } : c,
            ),
            history: [event("重新考虑：" + previous.choiceName, p?.reason || "开始新的草稿"), ...w.history],
          };
        }

        case "SEND_CHAT": {
          const text = typeof p === "string" ? p : p.text;
          if (!text?.trim()) return w;
          if (isLiveWorkspace(w)) {
            if (w.closure && w.closure.status !== "draft") return w;
            const coldStartTurns = coldTurns(w);
            if (!w.formed && coldStartTurns >= maxColdTurns) return w;
            // 第一句话当前的话题名，侧栏里一眼能认出是哪一场；成形后由草案的标题接手。
            const topic = !w.formed && defaultTitlePattern.test(w.title) ? topicTitle(text) : "";
            return {
              ...w,
              ...(topic && { title: topic }),
              revision: (w.revision || 0) + 1,
              ...(!w.formed && { coldStartTurns: coldStartTurns + 1 }),
              ...(w.formed && !p?.advice && { decisionRounds: decisionRoundCount(w) + 1 }),
              chat: [
                ...(w.chat || []),
                { ...chatLine("you", text.trim()), ...(p?.attachment && { attachment: p.attachment }) },
              ],
            };
          }
          const context = typeof p === "object" ? p.context : null;
          const candidate = w.candidates.find((c) => c.id === context?.candidateId);
          const criterion = w.criteria.find((k) => k.id === context?.criterionId);
          const reply =
            candidate && criterion
              ? {
                  steps: [],
                  text: `明白，关于「${candidate.name} · ${criterion.name}」的这条新情况，要更新到对比表里吗？`,
                  insight: {
                    apply: {
                      candidateId: candidate.id,
                      candidateName: candidate.name,
                      criterionId: criterion.id,
                      criterionName: criterion.name,
                      cellText: text,
                      cellStatus: "待核实",
                      sourceTitle: "对话补充记录",
                    },
                    baseline: clone(w.cells?.[candidate.id]?.[criterion.id] || {}),
                  },
                }
              : interpretMessage(w, text);
          const insight = reply.insight
            ? { ...reply.insight, id: makeId("insight"), status: "待确认", sourceText: text }
            : null;
          return {
            ...w,
            chat: [
              ...(w.chat || []),
              { id: makeId("chat"), who: "you", text },
              { id: makeId("chat"), who: "ai", steps: [], text: reply.text, insight },
            ],
          };
        }

        case "DISMISS_INSIGHT": {
          const dismissed = (w.chat || []).find((m) => m.insight?.id === p)?.insight;
          return {
            ...w,
            // 收起的是开场草案：记下它的样子，之后基本相同的草案不再整卡弹出。
            ...(!w.formed && dismissed?.foundation && { foundationDismissed: draftSignature(dismissed.foundation) }),
            chat: (w.chat || []).map((m) =>
              m.insight?.id === p ? { ...m, insight: { ...m.insight, status: "已忽略" } } : m,
            ),
          };
        }

        case "SHOW_QUIET_DRAFT": {
          if (!isLiveWorkspace(w)) return w;
          const tucked = (w.chat || []).find((m) => m.insight?.id === p && m.insight.quiet);
          if (!tucked) return w;
          return {
            ...w,
            chat: w.chat.map((m) => (m === tucked ? { ...m, insight: { ...m.insight, quiet: false } } : m)),
          };
        }

        case "ACCEPT_INSIGHT": {
          const msg = (w.chat || []).find((m) => m.insight?.id === p);
          const insight = msg?.insight;
          if (!insight || insight.status !== "待确认") return w;
          if (
            insight.baseline &&
            JSON.stringify(w.cells?.[insight.apply.candidateId]?.[insight.apply.criterionId] || {}) !==
              JSON.stringify(insight.baseline)
          ) {
            return {
              ...w,
              chat: w.chat.map((m) =>
                m.insight?.id === p ? { ...m, insight: { ...m.insight, status: "已失效" } } : m,
              ),
            };
          }
          let next = {
            ...w,
            chat: w.chat.map((m) => (m.insight?.id === p ? { ...m, insight: { ...m.insight, status: "已记下" } } : m)),
          };
          if (insight.crystallize) next = crystallize(next, insight);
          if (insight.apply?.addCandidate) next = addProposedCandidate(next, insight.apply.addCandidate);
          else if (insight.apply?.addCriterion) next = addProposedCriterion(next, insight.apply.addCriterion);
          else if (insight.sources?.length) next = applyResearchEvidence(next, insight);
          else if (insight.apply) next = applyInsight(next, insight.apply, insight.sourceText);
          return next;
        }

        case "APPEND_CHAT": {
          if (!isLiveWorkspace(w)) return w;
          if (p?.revision != null && String(p.revision) !== String(w.revision || 0)) return w;
          if (!p?.text) return w;
          return { ...w, chat: [...(w.chat || []), chatLine("ai", p.text)] };
        }

        case "APPLY_VISUALIZATION": {
          if (!isLiveWorkspace(w) || !p?.visualization || String(p.revision) !== String(w.revision || 0)) return w;
          if (!p.foundation) return w.formed ? { ...w, visualization: p.visualization } : w;
          const message = w.chat.findLast(({ insight }) => insight?.foundation && insight.revision === p.revision);
          if (!message || (w.formed && message.insight.status !== "已记下")) return w;
          return {
            ...w,
            visualization: w.formed ? p.visualization : w.visualization,
            chat: w.chat.map((item) =>
              item === message ? { ...item, insight: { ...item.insight, visualization: p.visualization } } : item,
            ),
          };
        }

        case "ANSWER_QUESTION_BATCH":
          return isLiveWorkspace(w) ? answerLiveBatch(w, p) : w;

        case "ANSWER_CHOICE":
          return isLiveWorkspace(w) ? answerLiveChoice(w, p) : w;

        case "START_DECISION_GUIDANCE":
          return canStartDecisionGuidance(w)
            ? {
                ...w,
                guided: true,
                guidancePending: true,
                awaitingNextCard: true,
                activeCard: null,
                pendingQuestions: [],
                question: "",
                questionHint: "",
                revision: (w.revision || 0) + 1,
              }
            : w;

        case "REQUEST_RESEARCH": {
          if (!isLiveWorkspace(w) || !w.formed || w.closure) return w;
          return { ...w, revision: (w.revision || 0) + 1 };
        }

        case "REQUEST_NEXT_STAGE_CARD":
          return isLiveWorkspace(w) && !w.closure && (w.awaitingNextCard || w.pendingNodeTitle || automaticWrapUpDue(w))
            ? { ...w, revision: (w.revision || 0) + 1 }
            : w;

        case "DISMISS_WRAP_UP": {
          if (w.closure?.status !== "draft") return w;
          const next = { ...w, closure: null, revision: (w.revision || 0) + 1 };
          return next.activeCard || next.pendingQuestions?.length ? next : { ...next, awaitingNextCard: true };
        }

        case "CONFIRM_WRAP_UP": {
          if (w.closure?.status !== "draft" || !p?.markdown?.trim()) return w;
          const waiting = p.state === "waiting";
          if (waiting && !p.reviewCondition?.trim() && !p.reviewDate) return w;
          const closure = {
            status: waiting ? "waiting" : "closed",
            markdown: p.markdown.trim().slice(0, 1800),
            reviewCondition: p.reviewCondition?.trim().slice(0, 200) || "",
            reviewDate: p.reviewDate || "",
            date: date(),
          };
          return saveWrapUp(
            {
              ...w,
              closure,
              revision: (w.revision || 0) + 1,
              activeCard: null,
              pendingQuestions: [],
              awaitingNextCard: false,
            },
            closure,
          );
        }

        case "RESUME_WRAP_UP": {
          const node = p?.nodeId ? w.decisionNodes.find(({ id }) => id === p.nodeId) : null;
          if (p?.nodeId && !node) return w;
          const closure = node ? node.snapshot?.closure : w.closure;
          if (!closure || closure.status === "draft" || closure.final || (closure.automatic && node)) return w;
          if (closure.automatic) {
            return {
              ...w,
              closure: null,
              revision: (w.revision || 0) + 1,
              awaitingNextCard: !w.activeCard && !w.pendingQuestions?.length,
            };
          }
          return {
            ...w,
            ...(node && {
              ...clone(node.snapshot),
              stageGuide: node.snapshot.stageGuide ?? null,
              draftBaseId: node.id,
              headDecisionId: node.id,
              decisionRounds: node.snapshot?.decisionRounds,
              branchDrafts: stashActiveDraft(w),
            }),
            closure: null,
            revision: (w.revision || 0) + 1,
            decision: null,
            cardSnapshot: undefined,
            ...clearedBranchAdvice,
            activeStepLabel: "回看与继续",
            pendingNodeTitle: false,
            stage: "evidence",
            decisionStage: { id: makeId("stage"), answers: [] },
            awaitingNextCard: true,
          };
        }

        case "SET_CELL_DETAIL": {
          if (!isLiveWorkspace(w)) return w;
          const row = w.cells?.[p?.candidateId];
          const cell = row?.[p?.criterionId];
          if (!cell || !p?.key || typeof p.markdown !== "string") return w;
          // 解读跟着格点内容走：内容变了指纹就变，旧解读自然不再命中。
          return {
            ...w,
            cells: {
              ...w.cells,
              [p.candidateId]: { ...row, [p.criterionId]: { ...cell, detail: { key: p.key, markdown: p.markdown } } },
            },
          };
        }

        case "ATTACH_CELL_SOURCE":
        case "DETACH_CELL_SOURCE": {
          if (!isLiveWorkspace(w)) return w;
          const row = w.cells?.[p?.candidateId];
          const cell = row?.[p?.criterionId];
          if (!cell || typeof p?.sourceId !== "string") return w;
          if (action.type === "ATTACH_CELL_SOURCE" && !w.sources.some(({ id }) => id === p.sourceId)) return w;
          // 收录的依据和「同次检索的其他来源」分开记；挂上就是引用，摘掉就两边都不留。
          const supporting = new Set(cell.sourceIds || []);
          const consulted = new Set(cell.consultedSourceIds || []);
          consulted.delete(p.sourceId);
          if (action.type === "ATTACH_CELL_SOURCE") supporting.add(p.sourceId);
          else supporting.delete(p.sourceId);
          if (
            supporting.size === (cell.sourceIds || []).length &&
            consulted.size === (cell.consultedSourceIds || []).length
          )
            return w;
          return {
            ...w,
            cells: {
              ...w.cells,
              [p.candidateId]: {
                ...row,
                [p.criterionId]: { ...cell, sourceIds: [...supporting], consultedSourceIds: [...consulted] },
              },
            },
          };
        }

        case "OPENING_EVIDENCE": {
          if (!isLiveWorkspace(w) || w.archived || w.decision || w.closure || String(w.revision || 0) !== p.revision)
            return w;
          if (p.openPanel && w.formed) return mergeSources(w, p.copilot.sources);
          const line = w.chat.findLast((m) => m.insight?.foundation && m.insight.revision === p.revision);
          if (!line || line.insight.foundation.title !== p.foundation?.title) return w;
          if (w.formed) return line.insight.status === "已记下" ? mergeSources(w, p.copilot.sources) : w;
          return {
            ...mergeSources(w, p.copilot.sources),
            chat: w.chat.map((m) => (m === line ? { ...m, insight: { ...m.insight, foundation: p.foundation } } : m)),
          };
        }
        case "APPLY_TURN": {
          if (!isLiveWorkspace(w)) return w;
          if (String(p?.revision ?? "") !== String(w.revision || 0)) return w;
          if (w.closure && w.closure.status !== "draft") return w;
          if (p.openPanel && !w.formed && p.foundation) {
            return crystallize(mergeSources(w, p.copilot?.sources), {
              crystallize: "foundation",
              foundation: p.foundation,
            });
          }
          const text = p?.copilot?.text || "";
          const speak = p?.speak === true || p?.researched;
          if (
            !text &&
            !p?.foundation &&
            !p?.wrapUp &&
            !(p?.tableProposals || []).length &&
            !p?.card &&
            !p?.nodeTitle &&
            !p?.board &&
            p?.visualization === undefined &&
            !p?.advice
          )
            return w;
          let next = appendOrchestration(w, {
            text,
            sources: p.copilot?.sources,
            citedIds: p.copilot?.citedIds,
            evidenceProposal: p.evidenceProposal,
            proposals: p.tableProposals,
            foundation: p.foundation,
            speak,
            visualization: p.visualization,
          });
          if (p.advice) {
            const { optionId } = p.recommendation || {};
            const options = w.activeCard?.kind === "choice" ? w.activeCard.options || [] : w.candidates || [];
            if (
              optionId &&
              !w.pendingQuestions?.length &&
              options.some((item) => item.id === optionId && !item.blocked)
            ) {
              next = { ...next, choiceAdvice: { question: w.question, optionId } };
            }
            const advice = p.recommendations || (p.recommendation?.stepId ? [p.recommendation] : []);
            const drafts = (w.pendingQuestions || []).flatMap(({ id, question, options }) => {
              const draft = advice.find(
                ({ stepId, optionId, answer }) =>
                  stepId === id &&
                  (options?.length
                    ? optionId !== "__custom__" && options.some((option) => option.id === optionId)
                    : answer),
              );
              return draft ? [{ ...draft, question }] : [];
            });
            if (drafts.length) next = { ...next, clozeAdvice: drafts };
          }
          const board = normalizeBoard(p.board);
          if (board) next = { ...next, board: { ...board, supplement: true } };
          if (!w.formed || p.researchOnly) return next;
          if (w.guided) {
            next = {
              ...next,
              guidancePending: false,
              goal: p.goal || next.goal,
              ...(p.goal && !w.goal && { activeStepLabel: "核实关键条件" }),
              background: mergeBackground(next.background, p.background),
            };
          }
          if (p.visualization !== undefined) next = { ...next, visualization: p.visualization };
          if (w.pendingNodeTitle && p.nodeTitle) next = retitleHead(next, p.nodeTitle);
          if (w.pendingNodeTitle) {
            next = {
              ...next,
              decision: null,
              cardSnapshot: undefined,
              pendingNodeTitle: false,
              decisionStage: { id: makeId("stage"), answers: [] },
              activeStepLabel:
                p.nextStageTitle ||
                (p.card?.kind === "choice" ? p.card.question : p.card?.questions?.[0]?.question) ||
                "后续安排",
              resumeDraft: (w.resumeDraft || 0) + 1,
            };
          } else if (p.nextStageTitle || (p.nodeTitle && !w.decisionStage)) {
            next = { ...next, activeStepLabel: p.nextStageTitle || p.nodeTitle };
          }
          if (p.wrapUp) {
            if (p.automaticWrapUp) {
              return saveWrapUp(
                {
                  ...next,
                  choiceAdvice: null,
                  clozeAdvice: null,
                },
                {
                  ...p.wrapUp,
                  automatic: true,
                  final: p.automaticWrapUp.final,
                  status: p.wrapUp.state === "waiting" ? "waiting" : "closed",
                  date: date(),
                },
              );
            }
            return { ...next, closure: { ...p.wrapUp, status: "draft" } };
          }
          if (!next.pendingQuestions?.length && (p.card || next.awaitingNextCard || w.pendingNodeTitle)) {
            next = { ...next, ...cardFields(limitStageCard(next, p.card)) };
          }
          if (!p.advice) {
            if (p.stageGuide?.current && p.stageGuide.next) next.stageGuide = p.stageGuide;
            else if (p.card) next.stageGuide = null;
          }
          if (w.initialPanelPending && p.card) {
            next.initialPanelPending = false;
            if (p.initialCanvas) {
              next.decisionCanvas = p.initialCanvas;
              next.canvasAnalyzedTurn = canvasInputKey(snapshotWorkspace(withDecisionMemory(next, state.memoryProfile)), next.draftBaseId || next.headDecisionId || "");
              next.canvasDirty = false;
            }
          }
          if (next.choiceAdvice && next.choiceAdvice.question !== next.question) next = { ...next, choiceAdvice: null };
          if (next.clozeAdvice) {
            const advice = Array.isArray(next.clozeAdvice) ? next.clozeAdvice : [next.clozeAdvice];
            next = {
              ...next,
              clozeAdvice: advice.filter(({ stepId, question }) =>
                next.pendingQuestions?.some((item) => item.id === stepId && item.question === question),
              ),
            };
          }
          return next;
        }

        case "NOTE_RESULT": {
          const item = w.actions.find((a) => a.id === p.id);
          if (!item || item.status === "已完成" || !p.text?.trim()) return w;
          const source = {
            id: makeId("source"),
            title: "核实结果：" + item.title,
            kind: "沟通记录",
            date: date(),
            text: p.text || "",
            candidateId: item.candidateId || "",
          };
          const prevCell =
            (item.criterionId && item.candidateId && w.cells?.[item.candidateId]?.[item.criterionId]) || {};
          const nextText = p.text || prevCell.text || "";
          const cells =
            item.criterionId && item.candidateId
              ? {
                  ...w.cells,
                  [item.candidateId]: {
                    ...(w.cells[item.candidateId] || {}),
                    [item.criterionId]: {
                      ...prevCell,
                      ...prevCell,
                      summary: autoSummary(nextText) || prevCell.summary || "",
                      text: nextText,
                      status: p.status || prevCell.status || "待核实",
                      sourceIds: [...new Set([...(prevCell.sourceIds || []), source.id])],
                    },
                  },
                }
              : w.cells;
          return {
            ...w,
            sources: [...w.sources, source],
            cells,
            actions: w.actions.map((a) => (a.id === item.id ? { ...a, status: "已完成" } : a)),
          };
        }

        default:
          return w;
      }
    },
    action.workspaceId,
  );
}
