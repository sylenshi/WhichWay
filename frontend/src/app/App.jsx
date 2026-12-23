import { studyPanel } from "../lib/showcases.js";
import { useEffect, useId, useRef, useState } from "react";
import { Button, Toast, toast } from "@heroui/react";
import { Archive, CircleCheck, CircleUserRound, LogOut, MessageSquare, PanelRight } from "lucide-react";
import { ensureDecisionHistory, workspaceAtDecision } from "../lib/decision-history.js";
import {
  assembleProduct,
  canStartDecisionGuidance,
  createConversationDraft,
  initialState,
  isLiveWorkspace,
  loadState,
  reducer,
} from "../state/index.js";
import { claimRecovery, hasInterruptedCard, requestNextCard } from "../lib/card-recovery.js";
import { automaticWrapUpDue } from "../lib/decision-stage.js";
import { formatCredits } from "../lib/credits.js";
import { pagePath, pageRoute } from "../lib/page-routes.js";
import { orchestrationErrorMessage, requestOrchestration, snapshotWorkspace, triggerFrom } from "../lib/orchestrate.js";
import "../documents/document-attachment.css";
import "../styles/index.css";
import "../styles/density-pass.css";
import "../decision/decision-refinement.css";
import "../cells/cell-overlays.css";
import { withDecisionMemory } from "../lib/decision-memory.js";
import { emptyMemoryProfile } from "../lib/memory-profile.js";

const branchKeyOf = (workspace) => `${workspace?.headDecisionId || ""}:${workspace?.draftBaseId || ""}`;
import { AvatarDialog } from "../account/AvatarDialog.jsx";
import { FeedbackDialog } from "../account/FeedbackDialog.jsx";
import { ArchivedDecisions } from "../pages/ArchivedDecisions.jsx";
import { LoginPreview } from "../pages/LoginPreview.jsx";
import { AdminPage } from "../pages/AdminPage.jsx";
import { useAdminRun } from "../pages/admin/useAdminRun.js";
import { appendScenario } from "../pages/admin/runScenarios.js";
import { HomePage } from "../pages/HomePage.jsx";
import { MemoryEvolution } from "../pages/MemoryEvolution.jsx";
import { Icebreaker } from "../chat/Icebreaker.jsx";
import { Companion } from "../chat/Companion.jsx";
import { DecisionSheet } from "../decision/DecisionSheet.jsx";
import {
  LEFT_PANE,
  LEFT_PANE_MAX_RATIO,
  RIGHT_PANE,
  SIDEBAR_OVERLAY_MAX_WIDTH,
  Sidebar,
  clampPane,
  loadPaneWidths,
  paneKey,
} from "./layout.jsx";
import { AccountAvatar, LogoutDialog } from "./dialogs.jsx";

const localSessionKey = "whichway-local-session-ended";

function browserRoute(workspaces, { signedIn, ended, admin }) {
  if (ended) return { type: "login" };
  const route = pageRoute(globalThis.location?.pathname || "/", workspaces);
  if (route.type === "admin" && !admin) return { type: "home" };
  return signedIn && route.type === "login" ? { type: "home" } : route;
}

function hasEndedSession(signedIn) {
  try {
    return !signedIn && sessionStorage.getItem(localSessionKey) === "true";
  } catch {
    return false;
  }
}

function restoreView(route, workspaces, entry) {
  if (route.type === "new-conversation") {
    const initialMessage = typeof entry?.whichwayPrompt === "string" ? entry.whichwayPrompt : "";
    return { ...route, draft: createConversationDraft(), initialMessage };
  }
  if (route.preview) {
    const workspace = workspaces.find(({ id }) => id === route.workspaceId);
    if (workspace?.showcase === "conversation") return { ...route, demoWorkspace: studyPanel() };
    return { ...route, preview: false };
  }
  return route;
}

function accountSnapshot(state) {
  return { workspace: { ...state, workspaces: state.workspaces.filter(w => !w.showcase) } };
}

function App({
  account,
  guest = false,
  initialSnapshot,
  onAccountSave,
  onAccountLogout,
  onAccountRefresh,
  onAccountAvatarChange,
  onFeedback,
  latestForRun,
} = {}) {
  const sessionRoute = useRef(null);
  if (sessionRoute.current === null) {
    const signedIn = Boolean(account || guest);
    sessionRoute.current = {
      signedIn,
      ended: hasEndedSession(signedIn),
      admin: account?.role === "admin",
    };
  }
  const [state, setState] = useState(() => {
    const saved = account ? assembleProduct(initialSnapshot?.workspace) : loadState() || initialState;
    const route = browserRoute(saved.workspaces, sessionRoute.current);
    return route.type === "workspace"
      ? reducer(saved, { type: "SWITCH_WORKSPACE", payload: route.workspaceId })
      : saved;
  });
  const savedState = useRef(state);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(() => {
    try {
      const saved = localStorage.getItem("whichway-sidebar-visible");
      if (saved === "true" || saved === "false") return saved === "true";
    } catch {
      /* 无法读取存储时使用默认布局。 */
    }
    return true;
  });
  const [compactSidebarOpen, setCompactSidebarOpen] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem("whichway-sidebar-visible", String(desktopSidebarOpen));
    } catch {
      /* 存储不可用时仍允许展开和收起侧栏。 */
    }
  }, [desktopSidebarOpen]);
  const [desktopRight, setDesktopRight] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const showcasesHeadingId = useId();
  const recentHeadingId = useId();
  const [view, setView] = useState(() =>
    restoreView(browserRoute(state.workspaces, sessionRoute.current), state.workspaces, globalThis.history?.state),
  );
  const [selection, setSelection] = useState(null);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [accountDialog, setAccountDialog] = useState(null);
  const [archiveNotice, setArchiveNotice] = useState(false);
  const archiveNoticeTimer = useRef(null);
  useEffect(() => () => clearTimeout(archiveNoticeTimer.current), []);
  useEffect(() => {
    try {
      localStorage.removeItem("whichway-saved-experts");
    } catch {
      /* 浏览器不允许访问存储时忽略。 */
    }
  }, []);
  const accountButtonRef = useRef(null);
  const accountPopoverRef = useRef(null);
  const sidebarToggleRef = useRef(null);
  const [turns, setTurns] = useState({});
  const [summaryPreviews, setSummaryPreviews] = useState({});
  const [paneWidths, setPaneWidths] = useState(loadPaneWidths);
  const [windowWidth, setWindowWidth] = useState(() => (typeof window === "undefined" ? 1480 : window.innerWidth));
  useEffect(() => {
    const updateWidth = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, []);
  const compactSidebar = windowWidth <= SIDEBAR_OVERLAY_MAX_WIDTH;
  const right = compactSidebar ? drawerOpen : desktopRight;
  const setRight = compactSidebar ? setDrawerOpen : setDesktopRight;
  const sidebarExpanded = compactSidebar ? compactSidebarOpen : desktopSidebarOpen;
  const sidebarOverlayOpen = compactSidebar && compactSidebarOpen;
  useEffect(() => {
    if (!compactSidebar) {
      setCompactSidebarOpen(false);
      setDrawerOpen(false);
    }
  }, [compactSidebar]);
  const leftPaneBounds = {
    ...LEFT_PANE,
    max: Math.max(LEFT_PANE.min, Math.min(LEFT_PANE.max, Math.round(windowWidth * LEFT_PANE_MAX_RATIO))),
  };
  const leftPaneWidth = clampPane(paneWidths.left, leftPaneBounds);
  const paneWidthsRef = useRef(paneWidths);
  paneWidthsRef.current = paneWidths;
  const stateRef = useRef(state);
  const adminRun = useAdminRun(account?.role === "admin", async (batch, workspace, signal) => {
    const latest = await latestForRun();
    signal.throwIfAborted();
    const base = latest ? assembleProduct(latest.workspace) : stateRef.current;
    if (latest && base.adminBatch?.started > batch.started) throw new Error("另一窗口已启动新的跑测。");
    const next = appendScenario(base, batch, workspace);
    latest?.accept();
    savedState.current = next;
    stateRef.current = next;
    setState(next);
    return onAccountSave(accountSnapshot(next));
  });
  const pendingTurns = useRef(new Map());
  const openingJobs = useRef(new Map());
  useEffect(() => {
    const jobs = openingJobs.current;
    return () => {
      for (const job of jobs.values()) job.abort();
      jobs.clear();
    };
  }, []);
  // 提交回答会分配节点和来源 ID。请求快照和页面必须使用同一次归约的结果。
  const dispatch = (action) => {
    const next = reducer(stateRef.current, action);
    stateRef.current = next;
    setState(next);
    return next;
  };

  const activateView = (nextView) => {
    if (nextView.type === "workspace" && nextView.workspaceId !== stateRef.current.activeWorkspaceId) {
      const action = { type: "SWITCH_WORKSPACE", payload: nextView.workspaceId };
      dispatch(action);
    }
    setSelection(null);
    setSelectedNodeId(null);
    setView(nextView);
    setDesktopRight(true);
    setDrawerOpen(false);
  };

  const navigate = (nextView, { replace = false } = {}) => {
    const path = pagePath(nextView);
    const entry = nextView.type === "new-conversation" ? { whichwayPrompt: nextView.initialMessage || "" } : null;
    if (replace || window.location.pathname === path) window.history.replaceState(entry, "", path);
    else window.history.pushState(entry, "", path);
    activateView(nextView);
  };

  useEffect(() => {
    const syncLocation = () => {
      const { workspaces } = stateRef.current;
      const nextView = restoreView(browserRoute(workspaces, sessionRoute.current), workspaces, window.history.state);
      const path = pagePath(nextView);
      if (window.location.pathname !== path) {
        window.history.replaceState(window.history.state, "", path + window.location.search + window.location.hash);
      }
      return nextView;
    };
    syncLocation();
    const onPopState = () => {
      setCompactSidebarOpen(false);
      setAccountMenuOpen(false);
      setAccountDialog(null);
      activateView(syncLocation());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const w =
    view.demoWorkspace ||
    state.workspaces.find((x) => x.id === view.workspaceId) ||
    state.workspaces.find((x) => x.id === state.activeWorkspaceId) ||
    state.workspaces[0];
  const activeTurn = turns[w.id];
  const pendingStage = activeTurn?.stages?.at(-1)?.stage;
  const pendingText = pendingStage === "researching"
    ? "正在查找公开资料…"
    : pendingStage === "research-summarizing"
      ? "正在核对资料，整理决策摘要…"
      : "正在整理…";
  const busy = activeTurn?.status === "pending";
  const failChatTurn = (workspaceId, revision, type, error) => {
    const current = stateRef.current;
    const workspace = current.workspaces.find((item) => item.id === workspaceId);
    if (!workspace || String(workspace.revision || 0) !== String(revision)) return;
    const text = `${type === "REQUEST_RESEARCH" ? "公开依据检索失败。" : "这次未能回复。"}${error}`;
    dispatch({
      type: "APPEND_CHAT",
      workspaceId,
      payload: { revision, text },
    });
  };
  const runTurn = async (workspace, type, payload, attempt = 0) => {
    const workspaceId = workspace.id;
    const controller = new AbortController();
    const token = { controller, type };
    const isCurrent = () => pendingTurns.current.get(workspaceId) === token;
    const currentWorkspace = () => stateRef.current.workspaces.find((item) => item.id === workspaceId);
    const revision = String(workspace.revision || 0);
    const branchKey = branchKeyOf(workspace);
    const nextCard = hasInterruptedCard(workspace) &&
      ["MAKE_DECISION", "ANSWER_CHOICE", "ANSWER_CLOZE_STEP", "ANSWER_QUESTION_BATCH", "REQUEST_NEXT_STAGE_CARD"].includes(type);
    const speak = type === "SEND_CHAT" || type === "REQUEST_RESEARCH";
    pendingTurns.current.get(workspaceId)?.controller.abort();
    openingJobs.current.get(workspaceId)?.abort();
    pendingTurns.current.set(workspaceId, token);
    setTurns((previous) => ({
      ...previous,
      [workspaceId]: { status: "pending", type, revision, branchKey, startedAt: Date.now(), stages: [] },
    }));
    const timer = setTimeout(() => controller.abort(), 310000);
    try {
      const onProgress = (stage, detail) => {
        if (!isCurrent()) return;
        setTurns((previous) => {
          const turn = previous[workspaceId];
          if (turn?.status !== "pending") return previous;
          const last = turn.stages.at(-1);
          if (last?.stage === stage && !detail?.text) return previous;
          const stages = last?.stage === stage ? turn.stages.slice(0, -1) : turn.stages;
          return { ...previous, [workspaceId]: { ...turn, stages: [...stages, { stage, detail }] } };
        });
      };
      const snapshot = snapshotWorkspace(withDecisionMemory(workspace, stateRef.current.memoryProfile));
      const outdated = () => {
        const memorySettings = currentWorkspace()?.memorySettings;
        const latest = withDecisionMemory({ ...workspace, memorySettings }, stateRef.current.memoryProfile);
        return JSON.stringify(snapshot.memoryContext) !== JSON.stringify(latest.memoryContext);
      };
      let preview;
      const onTurn = (draft) => {
        const current = currentWorkspace();
        if (
          !draft?.foundation || outdated() ||
          !isCurrent() ||
          current?.formed ||
          !current ||
          current.archived ||
          String(current.revision || 0) !== revision ||
          draft.revision !== revision ||
          branchKeyOf(current) !== branchKey
        )
          return;
        dispatch({ type: "APPLY_TURN", workspaceId, payload: { ...draft, openPanel: !!payload?.openPanel, speak } });
        preview = currentWorkspace();
        openingJobs.current.set(workspaceId, controller);
        pendingTurns.current.delete(workspaceId);
        setTurns((prev) => {
          const next = { ...prev };
          delete next[workspaceId];
          return next;
        });
      };
      const request = () => requestOrchestration(
        {
          revision,
          trigger: triggerFrom(type, payload, workspace),
          workspace: snapshot,
        },
        controller.signal,
        { onProgress, onTurn },
      );
      const result = nextCard
        ? await requestNextCard(request, {
            workspace,
            signal: controller.signal,
            stillCurrent: () => {
              const current = currentWorkspace();
              return isCurrent() && hasInterruptedCard(current) && String(current.revision || 0) === revision &&
                branchKeyOf(current) === branchKey;
            },
            onReconnect: () => onProgress("reconnecting"),
          })
        : await request();
      if (outdated()) {
        if (preview) return;
        throw new Error("记忆已更改，请按最新条件重试。");
      }
      if (preview && result.revision === revision && result.copilot?.sources?.length) {
        const current = currentWorkspace();
        if (current && !current.archived && branchKeyOf(current) === branchKey && current.revision === preview.revision)
          dispatch({
            type: "OPENING_EVIDENCE",
            workspaceId,
            payload: { ...result, revision, openPanel: !!payload?.openPanel },
          });
        return;
      }
      if (!isCurrent()) return;
      const current = currentWorkspace();
      if (!current || current.archived) return;
      if (nextCard && (branchKeyOf(current) !== branchKey || String(current.revision || 0) !== revision)) return;
      if (String(current.revision || 0) !== revision) {
        const closed = current.closure && current.closure.status !== "draft";
        if (attempt < 1 && !closed) return runTurn(current, type, payload, attempt + 1);
        return;
      }
      if (String(result?.revision) !== revision) throw new Error("这次没有生成，工作区保持原样。");
      if (payload?.openPanel && !result.foundation) throw new Error("面板生成失败，请重试。");
      if (type === "REQUEST_WRAP_UP") {
        if (!result.wrapUp?.markdown) throw new Error("这次未生成可导出的纪要。");
        setSummaryPreviews((previous) => ({ ...previous, [workspaceId]: { revision, summary: result.wrapUp } }));
      } else {
        dispatch({ type: "APPLY_TURN", workspaceId, payload: { ...result, openPanel: !!payload?.openPanel, speak: speak || !!result.automaticWrapUp } });
      }
    } catch (error) {
      if (isCurrent()) {
        if (nextCard) claimRecovery(workspace);
        const message = orchestrationErrorMessage(error);
        if (speak) failChatTurn(workspaceId, revision, type, message);
        else
          setTurns((previous) => ({
            ...previous,
            [workspaceId]: { ...previous[workspaceId], status: "failed", type, payload, revision, branchKey, error: message },
          }));
      }
    } finally {
      clearTimeout(timer);
      if (openingJobs.current.get(workspaceId) === controller) openingJobs.current.delete(workspaceId);
      onAccountRefresh?.();
      if (isCurrent()) {
        pendingTurns.current.delete(workspaceId);
        setTurns((previous) => {
          if (previous[workspaceId]?.status === "failed") return previous;
          const remaining = { ...previous };
          delete remaining[workspaceId];
          return remaining;
        });
      }
    }
  };
  const startConversation = (draft, firstMessage) => {
    const message = typeof firstMessage === "string" ? { text: firstMessage } : firstMessage;
    const current = stateRef.current;
    const action = { type: "START_CONVERSATION", payload: { ...message, draftId: draft.id } };
    const next = dispatch(action);
    if (next === current) return;
    const created = next.workspaces.find((item) => item.id === next.activeWorkspaceId);
    dismissSidebarOverlay();
    navigate({ type: "workspace", workspaceId: created.id }, { replace: view.type === "new-conversation" });
    void runTurn(created, "SEND_CHAT", firstMessage);
  };
  const send = (type, payload) => {
    const orchestrated = [
      "SEND_CHAT",
      "ANSWER_CLOZE_STEP",
      "ANSWER_QUESTION_BATCH",
      "ANSWER_CHOICE",
      "MAKE_DECISION",
      "REQUEST_RESEARCH",
      "RESUME_WRAP_UP",
      "REQUEST_NEXT_STAGE_CARD",
      "START_DECISION_GUIDANCE",
    ].includes(type);
    const current = stateRef.current;
    if (view.type === "new-conversation" && type === "SEND_CHAT") {
      startConversation(view.draft, payload);
      return;
    }
    const workspace = current.workspaces.find((item) => item.id === current.activeWorkspaceId);
    const pending = pendingTurns.current.get(workspace?.id);
    if (
      view.type === "workspace" &&
      workspace?.formed &&
      (type === "REQUEST_RESEARCH" || (type === "SEND_CHAT" && payload?.advice))
    ) {
      if (!compactSidebar) setDesktopRight(true);
    }
    if (type === "OPEN_PANEL") {
      const last = workspace?.chat?.findLast(({ who }) => who === "you");
      if (last && isLiveWorkspace(workspace) && !workspace.formed && !workspace.archived && !pending) {
        void runTurn(workspace, "SEND_CHAT", { text: last.text, openPanel: true });
      }
      return;
    }
    if (type === "REQUEST_WRAP_UP") {
      if (isLiveWorkspace(workspace) && workspace.formed && !workspace.archived && !pending) {
        void runTurn(workspace, type, payload);
      }
      return;
    }
    if (workspace && isLiveWorkspace(workspace) && orchestrated) {
      if (pending) return;
      if (type === "REQUEST_NEXT_STAGE_CARD" && hasInterruptedCard(workspace)) {
        void runTurn(workspace, type);
        return;
      }
      const next = dispatch({ type, payload });
      const nextWorkspace = next.workspaces.find((item) => item.id === next.activeWorkspaceId);
      if (nextWorkspace === workspace) return;
      if (type === "REQUEST_RESEARCH") setSelection(payload || null);
      if (type === "ANSWER_CLOZE_STEP" && nextWorkspace.pendingQuestions?.length) return;
      if (type === "RESUME_WRAP_UP" && !nextWorkspace.awaitingNextCard) return;
      void runTurn(nextWorkspace, type, payload);
      return;
    }
    if (
      pending &&
      ["ACTIVATE_BRANCH_DRAFT", "BEGIN_DECISION_DRAFT", "SWITCH_TO_NODE_BRANCH", "CONFIRM_WRAP_UP", "DISMISS_WRAP_UP"].includes(
        type,
      )
    )
      return;
    dispatch({ type, payload });
  };
  const closeSummary = (workspaceId) => {
    const pending = pendingTurns.current.get(workspaceId);
    if (pending?.type === "REQUEST_WRAP_UP") {
      pendingTurns.current.delete(workspaceId);
      pending.controller.abort();
      setTurns((previous) => {
        const remaining = { ...previous };
        delete remaining[workspaceId];
        return remaining;
      });
    }
    setSummaryPreviews((previous) => ({ ...previous, [workspaceId]: null }));
  };
  const interrupted = !selectedNodeId && hasInterruptedCard(w);
  const needsGuidance = canStartDecisionGuidance(w);
  const needsAutomaticWrapUp = isLiveWorkspace(w) && !w.archived && automaticWrapUpDue(w);
  useEffect(() => {
    if (view.type !== "workspace" || activeTurn || pendingTurns.current.has(w.id)) return;
    if (interrupted) {
      // 已保存的选择和事实只用于重建请求，不再执行提交回答的 reducer。
      if (claimRecovery(w)) void runTurn(w, "REQUEST_NEXT_STAGE_CARD");
    } else if (needsAutomaticWrapUp) send("REQUEST_NEXT_STAGE_CARD");
    else if (needsGuidance) send("START_DECISION_GUIDANCE");
  }, [view.type, needsAutomaticWrapUp, needsGuidance, interrupted, activeTurn?.status, w.id, w.revision]);
  const cardTurn =
    activeTurn &&
    !["SEND_CHAT", "REQUEST_RESEARCH", "REQUEST_WRAP_UP"].includes(activeTurn.type) &&
    activeTurn.revision === String(w.revision || 0) &&
    activeTurn.branchKey === branchKeyOf(w) &&
    !w.archived
      ? {
          ...activeTurn,
          onRetry: () => {
            const current = stateRef.current.workspaces.find((item) => item.id === w.id);
            if (pendingTurns.current.has(w.id) || !current || branchKeyOf(current) !== activeTurn.branchKey) return;
            void runTurn(current, activeTurn.type, activeTurn.payload);
          },
        }
      : null;
  const historyWorkspace = ensureDecisionHistory(w);
  const validSelectedNodeId =
    selectedNodeId && (historyWorkspace.decisionNodes || []).some((n) => n.id === selectedNodeId)
      ? selectedNodeId
      : null;
  const shownWorkspace = workspaceAtDecision(historyWorkspace, validSelectedNodeId);
  const readOnlyDecision =
    w.showcase === "decision" ||
    !!validSelectedNodeId ||
    (!!historyWorkspace.decision && !historyWorkspace.pendingNodeTitle);

  const viewDecision = (id) => {
    setSelectedNodeId(id);
    setSelection(null);
  };
  const beginDecisionDraft = (nodeId) => {
    send("BEGIN_DECISION_DRAFT", { nodeId });
    viewDecision(null);
  };

  useEffect(() => {
    if (isLiveWorkspace(w)) {
      if (!w.decision) setSelectedNodeId(null);
      return;
    }
    viewDecision(w.decision ? historyWorkspace.headDecisionId : null);
  }, [w.id, w.headDecisionId, w.decision, w.resumeDraft]);
  useEffect(() => {
    if (!onAccountSave) return;
    if (savedState.current === state) return;
    savedState.current = state;
    onAccountSave(accountSnapshot(state));
  }, [state, onAccountSave]);
  useEffect(() => {
    setSelection(null);
  }, [state.activeWorkspaceId, view.type]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setAccountMenuOpen(false);
        requestAnimationFrame(() => accountButtonRef.current?.focus({ preventScroll: true }));
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [accountMenuOpen]);

  useEffect(() => {
    if (!sidebarOverlayOpen || accountMenuOpen) return;
    const onKeyDown = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setCompactSidebarOpen(false);
      requestAnimationFrame(() => sidebarToggleRef.current?.focus({ preventScroll: true }));
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [sidebarOverlayOpen, accountMenuOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    accountPopoverRef.current?.focus({ preventScroll: true });
    const onPointerDown = (event) => {
      if (!accountPopoverRef.current?.contains(event.target) && !accountButtonRef.current?.contains(event.target)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [accountMenuOpen]);

  if (!w) return null;
  const openSidebar = () => {
    if (compactSidebar) setCompactSidebarOpen(true);
    else setDesktopSidebarOpen(true);
    requestAnimationFrame(() => sidebarToggleRef.current?.focus({ preventScroll: true }));
  };
  const closeSidebar = () => {
    if (compactSidebar) setCompactSidebarOpen(false);
    else setDesktopSidebarOpen(false);
    setAccountMenuOpen(false);
    requestAnimationFrame(() => sidebarToggleRef.current?.focus({ preventScroll: true }));
  };
  const openSidebarSection = (headingId) => {
    openSidebar();
    requestAnimationFrame(() => {
      const heading = document.getElementById(headingId);
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView({ block: "nearest" });
    });
  };
  const dismissSidebarOverlay = () => {
    if (sidebarOverlayOpen) closeSidebar();
    else setAccountMenuOpen(false);
  };
  const openWorkspace = (id) => {
    dismissSidebarOverlay();
    navigate({ type: "workspace", workspaceId: id });
  };
  const openDecisionDraft = (initialMessage = "", memorySettings) => {
    dismissSidebarOverlay();
    navigate({ type: "new-conversation", draft: { ...createConversationDraft(), memorySettings }, initialMessage });
  };
  const openGlobal = (type) => {
    dismissSidebarOverlay();
    if (view.type !== type) navigate({ type });
  };
  const archivedWorkspaces = state.workspaces.filter((item) => !item.showcase && item.archived);
  const dismissArchiveNotice = () => {
    clearTimeout(archiveNoticeTimer.current);
    setArchiveNotice(false);
  };
  const manageWorkspaces = (payload) => {
    if (!payload.ids.length) return;
    if (["archive", "delete"].includes(payload.operation)) {
      const ids = new Set(payload.ids);
      for (const id of ids) {
        openingJobs.current.get(id)?.abort();
        const pending = pendingTurns.current.get(id);
        pendingTurns.current.delete(id);
        pending?.controller.abort();
      }
      setTurns((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !ids.has(id))));
    }
    send("MANAGE_WORKSPACES", payload);
    if (["archive", "delete"].includes(payload.operation) && payload.ids.includes(view.workspaceId)) {
      navigate({ type: "home" }, { replace: true });
    }
    if (payload.operation === "archive") {
      clearTimeout(archiveNoticeTimer.current);
      setArchiveNotice(true);
      archiveNoticeTimer.current = setTimeout(dismissArchiveNotice, 4000);
    }
  };
  const openAccountDialog = (type) => {
    setAccountMenuOpen(false);
    setAccountDialog(type);
  };
  const closeAccountDialog = () => {
    setAccountDialog(null);
    requestAnimationFrame(() => {
      const returnFocus = accountButtonRef.current ? accountButtonRef : sidebarToggleRef;
      returnFocus.current?.focus({ preventScroll: true });
    });
  };
  const confirmLogout = () => {
    dismissArchiveNotice();
    const pending = [...pendingTurns.current.values()];
    pendingTurns.current.clear();
    for (const { controller } of pending) controller.abort();
    setTurns({});
    setSummaryPreviews({});
    setAccountDialog(null);
    if (onAccountLogout) {
      void onAccountLogout();
      return;
    }
    sessionRoute.current.ended = true;
    navigate({ type: "login" }, { replace: true });
    try {
      sessionStorage.setItem(localSessionKey, "true");
    } catch {
      /* 存储不可用时，会话状态仅在当前页面生效。 */
    }
  };
  const browseAsGuest = () => {
    sessionRoute.current.ended = false;
    navigate({ type: "home" }, { replace: true });
    try {
      sessionStorage.removeItem(localSessionKey);
    } catch {
      /* 存储不可用时，仍可进入当前页面的本地工作区。 */
    }
  };
  const writePaneWidths = (next) => {
    paneWidthsRef.current = next;
    setPaneWidths(next);
    try {
      localStorage.setItem(paneKey, JSON.stringify(next));
    } catch {
      /* 宽度记不住时，这次拖动仍然生效。 */
    }
  };
  const beginPaneResize = (side, event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const bounds = side === "left" ? leftPaneBounds : RIGHT_PANE;
    const startX = event.clientX;
    const startWidth = clampPane(paneWidthsRef.current[side], bounds);
    const handle = event.currentTarget;
    try {
      handle.setPointerCapture?.(event.pointerId);
    } catch {
      /* 指针未被浏览器捕获时，仍监听这次拖动。 */
    }
    document.body.classList.add("is-resizing-pane");
    const move = (e) => {
      const delta = side === "left" ? e.clientX - startX : startX - e.clientX;
      const width = clampPane(startWidth + delta, bounds);
      const next = { ...paneWidthsRef.current, [side]: width };
      paneWidthsRef.current = next;
      setPaneWidths(next);
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      document.body.classList.remove("is-resizing-pane");
      try {
        localStorage.setItem(paneKey, JSON.stringify(paneWidthsRef.current));
      } catch {
        /* 同上。 */
      }
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };
  const nudgePane = (side, event) => {
    const dir = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    event.preventDefault();
    const bounds = side === "left" ? leftPaneBounds : RIGHT_PANE;
    const signed = side === "left" ? dir : -dir;
    const step = event.shiftKey ? 32 : 16;
    writePaneWidths({
      ...paneWidthsRef.current,
      [side]: clampPane(clampPane(paneWidthsRef.current[side], bounds) + signed * step, bounds),
    });
  };

  if (view.type === "login") {
    return <LoginPreview preview onBack={browseAsGuest} onBrowseAsGuest={browseAsGuest} />;
  }

  return (
    <div
      className={`app ${view.type === "workspace" && w.formed ? "decision-view" : ""} ${!right ? "right-collapsed" : ""} ${sidebarOverlayOpen ? "sidebar-overlay-open" : ""}`}
    >
      <div
        className="body"
        style={sidebarExpanded && !compactSidebar ? { "--sidebar-width": `${leftPaneWidth}px` } : undefined}
      >
        <Sidebar
          view={view}
          w={w}
          sidebarExpanded={sidebarExpanded}
          showcasesHeadingId={showcasesHeadingId}
          recentHeadingId={recentHeadingId}
          sidebarOverlayOpen={sidebarOverlayOpen}
          closeSidebar={closeSidebar}
          compactSidebar={compactSidebar}
          leftPaneWidth={leftPaneWidth}
          leftPaneBounds={leftPaneBounds}
          beginPaneResize={beginPaneResize}
          nudgePane={nudgePane}
          openGlobal={openGlobal}
          sidebarToggleRef={sidebarToggleRef}
          openSidebar={openSidebar}
          openSidebarSection={openSidebarSection}
          state={state}
          openWorkspace={openWorkspace}
          turns={turns}
          manageWorkspaces={manageWorkspaces}
          accountButtonRef={accountButtonRef}
          accountMenuOpen={accountMenuOpen}
          setAccountMenuOpen={setAccountMenuOpen}
          account={account}
          guest={guest}
        />

        <main
          inert={sidebarOverlayOpen}
          aria-label={view.type === "home" ? "主页" : undefined}
          className={`main ${view.type === "new-conversation" || (view.type === "workspace" && !w.formed) ? "main-cabin" : ""}`}
        >
          <div className="pane-edges">
            {!right && view.type === "workspace" && w.formed && (
              <Button
                isIconOnly
                variant="ghost"
                size="sm"
                className="reopen-right"
                aria-label="展开右侧栏"
                onPress={() => setRight(true)}
              >
                <PanelRight size={17} />
              </Button>
            )}
          </div>
          {view.type === "home" ? (
            <HomePage
              memoryProfile={state.memoryProfile}
              workspaces={state.workspaces}
              showcases={state.workspaces.filter((item) => item.showcase)}
              onStartDecision={openDecisionDraft}
              onSubmitDecision={(message) => startConversation(createConversationDraft(), message)}
              onOpenMemory={() => openGlobal("memory")}
              onOpenWorkspace={openWorkspace}
            />
          ) : view.type === "new-conversation" ? (
            <Icebreaker memoryProfile={state.memoryProfile} key={view.draft.id} workspace={view.draft} initialMessage={view.initialMessage} send={send} />
          ) : view.type === "memory" ? (
            <MemoryEvolution
              profile={state.memoryProfile || emptyMemoryProfile}
              navigation={view}
              onUpdate={async (payload) => {
                const previous = stateRef.current;
                const next = dispatch({ type: "UPDATE_MEMORY_PROFILE", payload });
                if (next === previous) return false;
                setSummaryPreviews({});
                if (!onAccountSave) return true;
                savedState.current = next;
                return onAccountSave(accountSnapshot(next));
              }}
            />
          ) : view.type === "admin" && account?.role === "admin" ? (
            <AdminPage
              section={view.section}
              onSectionChange={(section) => navigate({ type: "admin", section })}
              runProps={{
                run: adminRun,
                saved: state.adminBatch,
                workspaces: state.workspaces,
                open: (workspaceId) => navigate({ type: "workspace", workspaceId }),
              }}
            />
          ) : view.type === "workspace" && !w.formed ? (
            <Icebreaker
              key={w.id}
              workspace={w}
              memoryProfile={state.memoryProfile}
              onMemoryChange={(payload) => send("SET_DECISION_MEMORY", payload)}
              send={send}
              busy={busy}
              pendingText={pendingText}
              readOnly={w.showcase === "conversation" || !!w.archived}
              onOpenExample={
                w.showcase === "conversation"
                  ? () => {
                      navigate({
                        type: "workspace",
                        workspaceId: w.id,
                        preview: true,
                        demoWorkspace: studyPanel(),
                      });
                    }
                  : undefined
              }
            />
          ) : (
            <div className="workspace-main">
              {view.demoWorkspace && (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => navigate({ type: "workspace", workspaceId: w.id })}
                >
                  返回示例对话
                </Button>
              )}
              {view.type === "workspace" && (
                <DecisionSheet
                  key={`${w.id}:${validSelectedNodeId || "draft"}`}
                  workspace={readOnlyDecision ? shownWorkspace : withDecisionMemory(shownWorkspace, state.memoryProfile)}
                  memoryProfile={state.memoryProfile}
                  onMemoryChange={(payload) => send("SET_DECISION_MEMORY", payload)}
                  canStoreCanvas={(entry) =>
                    new Blob([JSON.stringify({ snapshot: accountSnapshot(stateRef.current), entry })]).size <
                    8 * 1024 * 1024 - 4096
                  }
                  historyWorkspace={historyWorkspace}
                  selectedNodeId={validSelectedNodeId}
                  onViewNode={viewDecision}
                  onBeginDraft={beginDecisionDraft}
                  readOnly={readOnlyDecision || !!w.archived}
                  busy={busy}
                  cardTurn={cardTurn}
                  summaryTurn={
                    activeTurn?.type === "REQUEST_WRAP_UP" &&
                    activeTurn.revision === String(w.revision || 0) &&
                    !validSelectedNodeId
                      ? activeTurn
                      : null
                  }
                  summaryPreview={
                    !validSelectedNodeId && summaryPreviews[w.id]?.revision === String(w.revision || 0)
                      ? summaryPreviews[w.id].summary
                      : null
                  }
                  onCloseSummary={() => closeSummary(w.id)}
                  selection={selection}
                  onSelect={(s) => {
                    setSelection(s);
                    if (s && !compactSidebar) setDesktopRight(true);
                  }}
                  send={send}
                />
              )}
            </div>
          )}
        </main>
        {view.type === "workspace" && w.formed && (
          <aside
            className="agent"
            inert={sidebarOverlayOpen}
            aria-hidden={sidebarOverlayOpen || undefined}
            style={{ width: paneWidths.right }}
          >
            <div
              className="pane-resize"
              role="separator"
              aria-orientation="vertical"
              aria-label="调整右侧栏宽度"
              aria-valuemin={RIGHT_PANE.min}
              aria-valuemax={RIGHT_PANE.max}
              aria-valuenow={paneWidths.right}
              tabIndex={0}
              onPointerDown={(event) => beginPaneResize("right", event)}
              onKeyDown={(event) => nudgePane("right", event)}
            />
            <Companion
              key={`${w.id}:${validSelectedNodeId || "draft"}`}
              workspace={isLiveWorkspace(w) && !validSelectedNodeId ? withDecisionMemory(w, state.memoryProfile) : shownWorkspace}
              readOnly={
                !!w.archived ||
                (isLiveWorkspace(w)
                  ? !!validSelectedNodeId || Boolean(w.closure && w.closure.status !== "draft")
                  : readOnlyDecision)
              }
              busy={busy}
              showPending={busy && ["SEND_CHAT", "REQUEST_RESEARCH"].includes(activeTurn.type) && !validSelectedNodeId}
              turn={activeTurn}
              selection={selection}
              onClearSelection={() => setSelection(null)}
              onCloseRight={() => setRight(false)}
              send={send}
            />
          </aside>
        )}
        {accountMenuOpen && (
          <section
            className={`account-popover${sidebarExpanded ? "" : " from-sidebar-rail"}`}
            id="account-popover"
            ref={accountPopoverRef}
            tabIndex={-1}
            aria-label={`${account?.username || (guest ? "游客" : "周予安")}的账户`}
          >
            <div className="account-popover-profile">
              <AccountAvatar avatar={account?.avatar} />
              <div>
                <strong>{account?.username || (guest ? "游客" : "周予安")}</strong>
                {account && <span className="account-credits">积分 {formatCredits(account.credits)}</span>}
              </div>
            </div>
            <div className="account-popover-actions">
              <button type="button" aria-haspopup="dialog" onClick={() => openAccountDialog("avatar")}>
                <CircleUserRound size={16} aria-hidden="true" />
                <span>切换头像</span>
              </button>
              <button type="button" aria-haspopup="dialog" onClick={() => openAccountDialog("archive")}>
                <Archive size={16} aria-hidden="true" />
                <span>归档决策</span>
              </button>
              <button type="button" aria-haspopup="dialog" onClick={() => openAccountDialog("feedback")}>
                <MessageSquare size={16} aria-hidden="true" />
                <span>意见反馈</span>
              </button>
              <button
                type="button"
                className="account-popover-last"
                aria-haspopup="dialog"
                onClick={() => openAccountDialog("logout")}
              >
                <LogOut size={16} aria-hidden="true" />
                <span>{guest ? "返回登录入口" : "退出登录"}</span>
              </button>
            </div>
          </section>
        )}
      </div>
      {accountDialog === "archive" && (
        <ArchivedDecisions
          tasks={archivedWorkspaces}
          onOpen={(id) => {
            closeAccountDialog();
            openWorkspace(id);
          }}
          onDelete={(id) => manageWorkspaces({ operation: "delete", ids: [id] })}
          onRestore={(id) => send("RESTORE_WORKSPACE", id)}
          onClose={closeAccountDialog}
        />
      )}
      {accountDialog === "logout" && (
        <LogoutDialog guest={guest} onClose={closeAccountDialog} onConfirm={confirmLogout} />
      )}
      {accountDialog === "avatar" && (
        <AvatarDialog
          avatar={account?.avatar}
          onChange={onAccountAvatarChange}
          onClose={closeAccountDialog}
          onSaved={(choice) => {
            closeAccountDialog();
            toast.success(choice ? "头像已更新" : "已恢复默认头像");
          }}
        />
      )}
      {accountDialog === "feedback" && (
        <FeedbackDialog onClose={closeAccountDialog} onSubmitFeedback={onFeedback} />
      )}
      <div className="archive-complete" role="status">
        {archiveNotice && (
          <span className="archive-notice">
            <CircleCheck size={17} aria-hidden="true" />
            <span>
              决策已归档{" "}
              <button
                type="button"
                onClick={() => {
                  dismissArchiveNotice();
                  openAccountDialog("archive");
                }}
              >
                查看归档
              </button>
            </span>
          </span>
        )}
      </div>
      <Toast.Provider />
    </div>
  );
}

export default App;
