import { DocumentDraft, DocumentUploadButton, SentDocument, documentOnlyMessage, useDocumentAttachment } from "./DocumentAttachment.jsx";
import React, { useReducer, useEffect, useId, useRef, useState } from "react";
import {
  Button,
  ScrollShadow,
  Toast,
  Tooltip,
  toast,
} from "@heroui/react";
import {
  Archive,
  BookOpen,
  Brain,
  BriefcaseBusiness,
  ChartNoAxesColumnIncreasing,
  CircleCheck,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  Library,
  LogOut,
  MessageSquare,
  Plus,
  Sparkles,
  Table2,
  Grid2X2,
  House,
  ListChecks,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Target,
  UsersRound,
  X,
} from "lucide-react";
import {
  ensureDecisionHistory,
  workspaceAtDecision,
  decisionGraphLayout,
  activeLineageIds,
} from "./decision-history.js";
import { assembleProduct, canStartDecisionGuidance, createConversationDraft, formFoundation, initialState, isLiveWorkspace, reducer, loadState, storageKey } from "./state.js";
import { automaticWrapUpDue, questionBatchTitle } from "./decision-stage.js";
import { pagePath, pageRoute } from "./page-routes.js";
import { orchestrationErrorMessage, requestOrchestration, snapshotWorkspace, triggerFrom } from "./orchestrate.js";
import "./styles.css";
import "./density-pass.css";
import "./decision-refinement.css";
import "./cell-overlays.css";
import { VerificationItem } from "./DecisionChoice.jsx";
import { CellPreview, CellPreviewProvider } from "./CellOverlays.jsx";
import { InlineCitations, ResearchSources, SourceLibrary } from "./SourceLibrary.jsx";
import { SingleDecisionCard } from "./CoachingWorkbench.jsx";
import { DecisionWrapUp } from "./DecisionWrapUp.jsx";
import { RecentWorkspaces } from "./RecentWorkspaces.jsx";
import { MemoryEvolution } from "./MemoryEvolution.jsx";
import { emptyMemoryProfile, memoryForChat } from "./memory-profile.js";
import { FeedbackDialog } from "./FeedbackDialog.jsx";
import { ArchivedDecisions } from "./ArchivedDecisions.jsx";
import { LoginPreview } from "./LoginPreview.jsx";
import { ChatProgress, ChatReplyActions, ExpertConsultations } from "./ChatResponse.jsx";
import { getExpert } from "../../shared/experts.mjs";
import { ExpertAvatar } from "./ExpertVisuals.jsx";
import { ExpertsPage } from "./ExpertsPage.jsx";
import { HomePage } from "./HomePage.jsx";
import { ExpertIcon } from "./SidebarIcons.jsx";
import { DecisionBoard, DecisionComparison } from "./DecisionBoard.jsx";
import brandIcon from "./assets/whichway-symbol.png";
import brandLockup from "./assets/whichway-brand.png";
import accountAvatar from "./assets/account-avatar.jpg";
import collage from "./assets/decision-collage.jpg";

const paneKey = "whichway-pane-widths";
const LEFT_PANE = { min: 168, max: 360, fallback: 180 };
const LEFT_PANE_MAX_RATIO = 0.243;
const RIGHT_PANE = { min: 280, max: 480, fallback: 320 };
const SIDEBAR_OVERLAY_MAX_WIDTH = 800;

const sidebarDestinations = [
  { type: "home", label: "主页", Icon: House },
  { type: "memory", label: "记忆偏好", Icon: Brain },
  { type: "experts", label: "专家团队", Icon: ExpertIcon },
];

function SidebarTooltip({ label, enabled = true, placement = "right", children }) {
  return (
    <Tooltip isDisabled={!enabled} delay={250} closeDelay={100}>
      {children}
      <Tooltip.Content placement={placement} offset={12}>{label}</Tooltip.Content>
    </Tooltip>
  );
}

function clampPane(value, { min, max, fallback }) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function loadPaneWidths() {
  try {
    const saved = JSON.parse(localStorage.getItem(paneKey) || "{}");
    return {
      left: clampPane(saved.left, LEFT_PANE),
      right: clampPane(saved.right, RIGHT_PANE),
    };
  } catch {
    return { left: LEFT_PANE.fallback, right: RIGHT_PANE.fallback };
  }
}
const priorityOrder = ["必须满足", "优先考虑", "一般考虑"];

function InsightCard({ insight, onAccept, onDismiss }) {
  if (!insight || insight.status === "已忽略") return null;
  const done = insight.status === "已记下";
  const stale = insight.status === "已失效";
  if (insight.crystallize) {
    return (
      <div className="draft-artifact">
        <div className="draft-head">
          <span className="draft-badge">
            <Sparkles size={12} /> {insight.crystallize === "foundation" ? "可以开启这场决策" : "长程陪跑路线图"}
          </span>
        </div>
        <strong className="draft-q">{insight.question}</strong>
        {Array.isArray(insight.pivots) && insight.pivots.length > 0 && (
          <div className="draft-pivots">
            {insight.pivots.map((item, idx) => (
              <div className="draft-pivot" key={idx}>
                <span>{item.label}</span>
                <p>{item.text}</p>
              </div>
            ))}
          </div>
        )}
        {done ? (
          <span className="insight-done">已开启决策面板</span>
        ) : (
          <div className="insight-actions">
            <Button size="sm" onPress={onAccept}>
              开启长程陪跑
            </Button>
            {onDismiss && <Button size="sm" variant="tertiary" onPress={onDismiss}>继续聊聊</Button>}
          </div>
        )}
      </div>
    );
  }
  const line =
    insight.reason ||
    insight.apply?.cellSummary ||
    insight.apply?.cellText ||
    "将这条新信息记录到面板中。";
  const writeStatus = insight.apply?.cellStatus;
  const writeSummary = insight.apply?.cellSummary || insight.apply?.cellText || "";
  const title = insight.apply?.addCandidate
    ? `新增方案 · ${insight.apply.addCandidate.name}`
    : insight.apply?.addCriterion
      ? `新增维度 · ${insight.apply.addCriterion.name}`
      : insight.apply?.candidateName && insight.apply?.criterionName
        ? `${insight.apply.candidateName} · ${insight.apply.criterionName}`
        : "更新到面板？";
  return (
    <div className="insight-card">
      <strong>{title}</strong>
      <p>{line}</p>
      {writeStatus ? (
        <p>
          确认后写入：{writeSummary ? `${writeSummary} · ` : ""}
          {writeStatus}
        </p>
      ) : null}
      {stale ? (
        <span className="insight-done">此格点已有新修改</span>
      ) : done ? (
        <span className="insight-done">{insight.sources?.length ? "已收录依据" : "已同步到面板"}</span>
      ) : (
        <div className="insight-actions">
          <Button size="sm" onPress={onAccept}>
            {insight.sources?.length ? "收录依据" : "同步更新"}
          </Button>
          <Button size="sm" variant="tertiary" onPress={onDismiss}>
            暂不更新
          </Button>
        </div>
      )}
    </div>
  );
}

function ComposerSendButton({ disabled, onClick }) {
  return (
    <button type="button" className="cabin-send" aria-label="发送" disabled={disabled} onClick={onClick}>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
        <path d="M8.08 3.21a1.04 1.04 0 0 1 1.84 0l5.48 10.12a.87.87 0 0 1-1.14 1.2l-4.9-2.24a.86.86 0 0 0-.72 0l-4.9 2.24a.87.87 0 0 1-1.14-1.2Z" />
      </svg>
    </button>
  );
}

function SideComposer({
  locked = false,
  placeholder,
  label,
  value = "",
  onChange,
  onSend,
  disabled = false,
}) {
  const fieldRef = useRef(null);
  const document = useDocumentAttachment();
  const canSend = !locked && !disabled && document.ready && Boolean(value.trim() || document.attachment);
  const submit = () => {
    if (!canSend) return;
    onSend?.(document.attachment);
    document.clear();
  };
  useEffect(() => {
    const el = fieldRef.current;
    if (!el || locked) return;
    if (!value) {
      el.style.height = "44px";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 44), 120)}px`;
  }, [value, locked]);
  return (
    <>
      {!locked && <DocumentDraft document={document} />}
      <div className={`cabin-composer is-grown${locked ? " is-locked" : ""}`}>
        <DocumentUploadButton document={document} disabled={locked || disabled} />
        <textarea
          ref={fieldRef}
          rows={2}
          readOnly={locked}
          disabled={locked || disabled}
          aria-label={label}
          placeholder={placeholder}
          value={locked ? "" : value}
          onChange={(event) => onChange?.(event.target.value)}
          onKeyDown={(event) => {
            if (!canSend) return;
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <ComposerSendButton disabled={!canSend} onClick={submit} />
      </div>
    </>
  );
}

const getCellSummary = (cell) => {
  const text = cell?.summary || cell?.text || "还没有依据";
  return text.length > 36 ? `${text.slice(0, 36)}…` : text;
};

function ArenaStatusPill({ status }) {
  if (status === "个人取舍") return null;
  const label =
    status === "满足" || status === "部分满足" || status === "不满足"
      ? status
      : "待核实";
  const tone =
    label === "满足"
      ? "ok"
      : label === "部分满足"
        ? "partial"
        : label === "不满足"
          ? "no"
          : "pending";
  return <span className={`arena-status-pill ${tone}`}>{label}</span>;
}

function ArenaWorkbench({
  workspace,
  selection,
  onSelect,
  send,
  readOnly = false,
  busy,
}) {
  const candidates = workspace.candidates || [];
  const criteria = [...(workspace.criteria || [])].sort(
    (a, b) =>
      priorityOrder.indexOf(a.priority) - priorityOrder.indexOf(b.priority),
  );
  const openActions = (workspace.actions || []).filter(
    (a) => a.status !== "已完成",
  );
  const otherActions = openActions.filter(
    (a) =>
      !candidates.some((c) => c.id === a.candidateId) ||
      !criteria.some((k) => k.id === a.criterionId),
  );

  const renderRows = (rows) =>
    rows.map((k) => (
      <React.Fragment key={k.id}>
        <div
          className={`arena-crit ${k.priority === "必须满足" ? "tier-redline" : k.priority === "一般考虑" ? "tier-secondary" : "tier-core"}`}
        >
          <div className="arena-crit-head">
            <strong>{k.name}</strong>
          </div>
        </div>
        {candidates.map((c) => {
          const cell = workspace.cells?.[c.id]?.[k.id] || {};
          const status = cell.status || "待核实";
          const selected =
            selection?.candidateId === c.id && selection?.criterionId === k.id;
          const pending = openActions.some(
            (a) => a.candidateId === c.id && a.criterionId === k.id,
          );
          return (
            <div className="arena-cell-wrap" key={c.id}>
              <CellPreview
                selection={{ candidateId: c.id, criterionId: k.id }}
                buttonProps={{
                  className: `arena-cell ${selected ? "selected" : ""} ${status === "不满足" && k.priority === "必须满足" ? "is-redline" : ""}`,
                  "aria-label": `${c.name}，${k.name}：${getCellSummary(cell)}，${status}`,
                }}
              >
                <span className="arena-cell-summary">
                  {getCellSummary(cell)}
                </span>
                <span className="cell-meta-inline">
                  <ArenaStatusPill status={status} />
                  {pending && (
                    <CircleHelp
                      className="cell-question-mark"
                      size={13}
                      aria-label="有待核实事项"
                    />
                  )}
                </span>
              </CellPreview>
            </div>
          );
        })}
      </React.Fragment>
    ));

  return (
    <CellPreviewProvider workspace={workspace} readOnly={readOnly} busy={busy} send={send} onDiscuss={onSelect}>
    <div className="arena-workbench compact-matrix">
      {otherActions.length > 0 && (
        <details className="other-verifications">
          <summary>
            其他待核实 · {otherActions.length}
            <ChevronDown size={12} />
          </summary>
          <div>
            {otherActions.map((action) => (
              <VerificationItem
                readOnly={readOnly}
                key={action.id}
                action={action}
                send={send}
                candidateName={
                  candidates.find((c) => c.id === action.candidateId)?.name
                }
              />
            ))}
          </div>
        </details>
      )}

      {candidates.length ? (
        <div
          className="arena-stage"
          style={{ "--arena-cols": Math.max(candidates.length, 1) }}
          role="region"
          aria-label="候选比较对照表"
        >
          <div className="arena-grid">
            <div className="arena-corner">
              <span>对比维度</span>
            </div>
            {candidates.map((c) => (
                <div key={c.id} className="arena-contender-head">
                  <strong className="contender-name">{c.name}</strong>
                </div>
              ))}
            {renderRows(criteria)}
          </div>
        </div>
      ) : null}
    </div>
    </CellPreviewProvider>
  );
}

function BranchGraph({ workspace, selectedNodeId, onViewNode, send }) {
  const confirmedNodes = workspace.decisionNodes || [];
  const live = isLiveWorkspace(workspace);
  const activeParentKey =
    workspace.draftBaseId || workspace.headDecisionId || "__root__";
  const hasDraftNode =
    !workspace.decision && (!workspace.closure || workspace.closure.status === "draft") &&
    (live ? !workspace.closure && Boolean(workspace.activeCard || workspace.pendingQuestions?.length ||
      (!workspace.awaitingNextCard && workspace.question && workspace.activeStepLabel))
      : confirmedNodes.length > 0 || !!workspace.activeStepLabel);

  const activeDraftItem = hasDraftNode
    ? [
        {
          id: "__draft__",
          parentId: workspace.draftBaseId || workspace.headDecisionId || null,
          date: "当前",
          title: live ? questionBatchTitle(workspace.activeCard, workspace.activeStepLabel || workspace.question)
            : workspace.activeStepLabel || "当前推进",
          isDraft: true,
          isActiveDraft: true,
        },
      ]
    : [];

  const stashedDraftItems = Object.entries(workspace.branchDrafts || {})
    .filter(([baseId, snap]) => {
      if (!snap) return false;
      if (hasDraftNode && baseId === activeParentKey) return false;
      if (baseId !== "__root__" && !confirmedNodes.some((n) => n.id === baseId))
        return false;
      return true;
    })
    .map(([baseId, snap]) => ({
      id: `__stashed__:${baseId}`,
      stashedBaseId: baseId,
      parentId: baseId === "__root__" ? null : baseId,
      date: "待继续",
      title: live ? questionBatchTitle(snap.activeCard, snap.activeStepLabel || "待继续分支")
        : snap.activeStepLabel || "待继续分支",
      isDraft: true,
      isStashedDraft: true,
    }));

  const rawNodes = [...confirmedNodes, ...activeDraftItem, ...stashedDraftItems];
  const nodes = decisionGraphLayout(rawNodes);
  const focusedNodeId =
    selectedNodeId || (hasDraftNode ? "__draft__" : workspace.headDecisionId);
  const lineage = activeLineageIds(nodes, focusedNodeId);
  const maxLane = Math.max(0, ...nodes.map((n) => n.lane));
  const maxX = nodes.length ? Math.max(...nodes.map((n) => n.x)) : 260;
  const rootNodes = nodes.filter((n) => !n.parentId && n.col === 0);
  const hasMultiRootOrigin = rootNodes.length > 1;
  const originX = 14;
  const originY = 22;
  const graphRef = useRef(null);
  // 时间线比视口宽时，两端用渐隐提示还能滚；已经滚到头的那一侧不渐隐。
  const [overflow, setOverflow] = useState({ left: false, right: false });
  const titleSignature = nodes.map((node) => node.title).join("\n");

  const edgeItems = nodes
    .map((node) => {
      const parent = nodes.find((n) => n.id === node.parentId);
      if (parent) {
        const inLineage = lineage.has(node.id) && lineage.has(parent.id);
        let d;
        if (parent.y === node.y) {
          d = `M ${parent.x} ${parent.y} L ${node.x} ${node.y}`;
        } else {
          const r = 10;
          const dirY = node.y > parent.y ? 1 : -1;
          const turnX = parent.x + 98;
          d =
            `M ${parent.x} ${parent.y} ` +
            `L ${turnX - r} ${parent.y} ` +
            `Q ${turnX} ${parent.y} ${turnX} ${parent.y + dirY * r} ` +
            `L ${turnX} ${node.y - dirY * r} ` +
            `Q ${turnX} ${node.y} ${turnX + r} ${node.y} ` +
            `L ${node.x} ${node.y}`;
        }
        return {
          key: `edge-${node.id}`,
          d,
          inLineage,
          isDraft: !!node.isDraft,
        };
      }
      if (hasMultiRootOrigin && !node.parentId && node.col === 0) {
        const inLineage = lineage.has(node.id);
        let d;
        if (node.y === originY) {
          d = `M ${originX} ${originY} L ${node.x} ${node.y}`;
        } else {
          const r = 8;
          d =
            `M ${originX} ${originY} ` +
            `L ${originX} ${node.y - r} ` +
            `Q ${originX} ${node.y} ${originX + r} ${node.y} ` +
            `L ${node.x} ${node.y}`;
        }
        return {
          key: `root-origin-${node.id}`,
          d,
          inLineage,
          isDraft: !!node.isDraft,
        };
      }
      return null;
    })
    .filter(Boolean)
    .sort((a, b) => Number(a.inLineage) - Number(b.inLineage));

  useEffect(() => {
    const scroll = graphRef.current;
    if (!scroll) return undefined;
    const measure = () => setOverflow({
      left: scroll.scrollLeft > 2,
      right: scroll.scrollLeft + scroll.clientWidth < scroll.scrollWidth - 2,
    });
    // 把焦点节点放到中间：节点增减、改名、焦点切换，以及视口变宽变窄时都重来一次。
    const center = () => {
      const node = scroll.querySelector(`[data-node-id="${focusedNodeId}"]`);
      if (!node) return;
      if (scroll.scrollWidth <= scroll.clientWidth + 4) {
        scroll.scrollLeft = 0;
        return;
      }
      scroll.scrollLeft = Math.max(
        0,
        node.offsetLeft - scroll.clientWidth / 2 + node.offsetWidth / 2,
      );
    };
    center();
    measure();
    const observer = new ResizeObserver(() => {
      center();
      measure();
    });
    observer.observe(scroll);
    scroll.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      scroll.removeEventListener("scroll", measure);
    };
  }, [workspace.id, nodes.length, focusedNodeId, titleSignature]);

  return (
    <section className="hgit-bar" aria-label="决策演进时间线">
      {nodes.length ? (
        <div className="decision-graph-wrap">
          <div ref={graphRef} className="decision-graph-scroll">
          <div
            className="decision-graph-canvas"
            style={{
              width: Math.max(380, maxX + 108),
              height: 60 + maxLane * 60,
            }}
          >
            <svg width="100%" height="100%" aria-hidden="true">
              {edgeItems.map((edge) => (
                <path
                  key={edge.key}
                  d={edge.d}
                  className={`decision-edge ${edge.inLineage ? "in-lineage" : "off-lineage"} ${edge.isDraft ? "draft" : ""}`}
                />
              ))}
              {hasMultiRootOrigin && (
                <circle
                  cx={originX}
                  cy={originY}
                  r={3.5}
                  className="decision-origin-dot"
                />
              )}
            </svg>
            {nodes.map((node) => {
              const isSelected = node.id === focusedNodeId;
              const inLineage = lineage.has(node.id);
              const isCurrentConfirmed =
                !hasDraftNode && workspace.headDecisionId === node.id;
              const siblings = node.questionBatch ? confirmedNodes.filter((other) =>
                other.id !== node.id && other.parentId === node.parentId && other.title === node.title && other.questionBatch) : [];
              const branchAnswer = node.questionBatch?.answers.find(({ value }, index) =>
                siblings.some((sibling) => sibling.questionBatch.answers[index]?.value !== value))?.value;
              return (
                <button
                  type="button"
                  key={node.id}
                  data-node-id={node.id}
                  title={branchAnswer ? `${node.title}\n${branchAnswer}` : node.title}
                  className={`decision-node ${isSelected ? "selected" : ""} ${inLineage ? "in-lineage" : "off-lineage"} ${isCurrentConfirmed ? "current" : ""} ${node.isActiveDraft ? "draft-node" : ""} ${node.isStashedDraft ? "stashed-draft-node" : ""} ${node.muted ? "muted-node" : ""}`}
                  style={{ left: node.x - 89, top: node.y - 5 }}
                  aria-label={
                    node.isActiveDraft
                      ? `当前进行中：${node.title}`
                      : node.isStashedDraft
                        ? `待继续分支：${node.title}`
                        : `第${node.col + 1}步决策：${node.title}${branchAnswer ? ` · ${branchAnswer}` : ""}`
                  }
                  aria-pressed={isSelected}
                  onClick={() => {
                    if (node.isActiveDraft) {
                      onViewNode(null);
                    } else if (node.isStashedDraft) {
                      send?.("ACTIVATE_BRANCH_DRAFT", {
                        baseNodeId: node.stashedBaseId,
                      });
                      onViewNode(null);
                    } else {
                      onViewNode(node.id);
                    }
                  }}
                >
                  <i />
                  <span>{node.title}</span>
                  {branchAnswer && <small>{branchAnswer}</small>}
                </button>
              );
            })}
          </div>
        </div>
        {overflow.left && <span className="decision-graph-fade left" aria-hidden="true" />}
        {overflow.right && <span className="decision-graph-fade right" aria-hidden="true" />}
        </div>
      ) : (
        <p className="decision-tree-empty">
          {live ? "暂无决策记录，提交一批问题后开始记录。" : "暂无决策记录，确认一次选择后开始记录。"}
        </p>
      )}
      {selectedNodeId && !workspace.decision && (
        <div className="hgit-return">
          <Button size="sm" variant="secondary" onPress={() => onViewNode(null)}>
            返回当前推进 <span aria-hidden="true">→</span>
          </Button>
        </div>
      )}
      {!!workspace.legacyBranches?.length && (
        <details className="legacy-decision-log">
          <summary>早期过程记录 · {workspace.legacyBranches.length}</summary>
          {workspace.legacyBranches.map((node) => (
            <div key={node.id}>
              <small>{node.date}</small>
              <span>{node.title || node.label}</span>
              <p>{node.detail}</p>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

function useTradeoffCanvas(workspace, enabled) {
  const [completed, setCompleted] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const snapshot = snapshotWorkspace(workspace);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const key = JSON.stringify([workspace.id, snapshot.title, snapshot.goal, snapshot.nodeTitle, snapshot.card,
    snapshot.decisionStage?.answers, snapshot.nodes.map(({ id }) => id), snapshot.candidates, snapshot.criteria,
    snapshot.cells, snapshot.background?.findings, attempt]);
  const ready = completed?.key === key;
  useEffect(() => {
    if (!enabled || ready) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await requestOrchestration({ revision: String(workspace.revision || 0),
          trigger: { type: "tradeoff-canvas" }, workspace: snapshotRef.current }, controller.signal);
        if (controller.signal.aborted) return;
        const board = result.board;
        setCompleted({ key, board: board?.focus && board.steps?.length ? board : null });
      } catch {
        if (!controller.signal.aborted) setCompleted({ key, board: null });
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [enabled, key, ready]);
  return { board: ready ? completed.board : null, drawing: enabled && !ready,
    retry: ready && !completed.board && enabled ? () => setAttempt((value) => value + 1) : undefined };
}

function DecisionSheet({
  workspace,
  historyWorkspace,
  selection,
  onSelect,
  send,
  selectedNodeId,
  onViewNode = () => {},
  onBeginDraft = () => {},
  onToggleConsultation,
  readOnly = !!workspace.decision,
  busy = false,
  cardTurn,
  summaryTurn,
  summaryPreview,
  onCloseSummary,
}) {
  const history = historyWorkspace || ensureDecisionHistory(workspace);
  const comparisonReadOnly = readOnly || Boolean(workspace.closure && workspace.closure.status !== "draft");
  const hasComparisonMatrix = workspace.guided || (workspace.candidates || []).length > 0;
  const [comparisonView, setComparisonView] = useState("chart");
  const comparisonId = useId();
  const live = isLiveWorkspace(workspace);
  const hasCanvas = workspace.guided || (live && !workspace.demoScenario && !workspace.showcase);
  const canvas = useTradeoffCanvas(workspace, hasCanvas && !readOnly && !busy &&
    comparisonView === "chart" && (workspace.candidates?.length > 0 || Boolean(workspace.goal)));

  return (
    <>
      <div className="page-heading compact">
        <div>
          <h1>{workspace.title}</h1>
        </div>
        {!readOnly && isLiveWorkspace(workspace) && (
          <Button size="sm" variant="secondary" isDisabled={busy || !!summaryPreview} onPress={() => send("REQUEST_WRAP_UP")}
            title="导出当前分支的决策进度">
            {summaryTurn?.status === "pending" ? "正在生成决策纪要…" : "生成决策纪要"}
          </Button>
        )}
      </div>
      {summaryTurn?.status === "failed" && (
        <p className="turn-inline-error" role="alert">决策纪要生成失败。{summaryTurn.error}</p>
      )}
      {workspace.guided && workspace.goal && (
        <div className="guidance-goal">
          <Target size={15} aria-hidden="true" />
          <span>决策目标</span>
          <strong>{workspace.goal}</strong>
        </div>
      )}

      <BranchGraph
        workspace={history}
        selectedNodeId={selectedNodeId}
        onViewNode={onViewNode}
        send={send}
      />

      <div hidden={!!summaryPreview || summaryTurn?.status === "pending"}>
        <SingleDecisionCard
          workspace={workspace}
          historyWorkspace={history}
          readOnly={readOnly}
          selectedNodeId={selectedNodeId}
          send={send}
          busy={busy}
          turn={selectedNodeId ? null : cardTurn}
          onBeginDraft={onBeginDraft}
          onViewNode={onViewNode}
          onToggleConsultation={onToggleConsultation}
        />
      </div>
      {summaryTurn?.status === "pending" && (
        <section className="single-card decision-wrap-up" aria-label="生成决策纪要">
          <h2 className="single-card-question" role="status">正在整理当前进度</h2>
          <div className="single-confirm-row">
            <Button size="sm" variant="secondary" onPress={onCloseSummary}>取消生成</Button>
          </div>
        </section>
      )}
      {summaryPreview && <DecisionWrapUp workspace={workspace} preview={summaryPreview} onClosePreview={onCloseSummary} />}

      {hasComparisonMatrix && (
        <section className="comparison-panel" aria-label="方案对照">
          <div className="comparison-header">
            <div className="comparison-switch" role="group" aria-label="切换方案对照视图">
              <button type="button" aria-pressed={comparisonView === "chart"} aria-controls={comparisonId} onClick={() => setComparisonView("chart")}>
                <ChartNoAxesColumnIncreasing size={15} aria-hidden="true" /> 取舍图
              </button>
              <button type="button" aria-pressed={comparisonView === "table"} aria-controls={comparisonId} onClick={() => setComparisonView("table")}>
                <Table2 size={15} aria-hidden="true" /> 对比表
              </button>
              <button type="button" aria-pressed={comparisonView === "sources"} aria-controls={comparisonId} onClick={() => setComparisonView("sources")}>
                <Library size={15} aria-hidden="true" /> 参考源
              </button>
            </div>
            {canvas.drawing && <span className="comparison-status" role="status">正在绘制取舍图…</span>}
          </div>
          <div id={comparisonId} className="comparison-content">
            {comparisonView === "sources" ? (
              <SourceLibrary workspace={workspace} />
            ) : comparisonView === "table" ? (
              live || workspace.guided
                ? <DecisionComparison workspace={workspace} onSelect={onSelect} send={send} readOnly={comparisonReadOnly} busy={busy} />
                : <ArenaWorkbench workspace={workspace} selection={selection} onSelect={onSelect} send={send} readOnly={comparisonReadOnly} busy={busy} />
            ) : (
              <DecisionBoard workspace={workspace} onSelect={onSelect} send={send} readOnly={comparisonReadOnly} busy={busy}
                canvas={hasCanvas ? canvas.board : undefined} onRetryCanvas={canvas.retry} />
            )}
          </div>
        </section>
      )}
    </>
  );
}

function Icebreaker({ workspace, send, onOpenExample, initialMessage = "", readOnly = false, busy = false, pendingText = "正在整理…" }) {
  const [message, setMessage] = useState(initialMessage);
  const document = useDocumentAttachment();
  const canSend = document.ready && Boolean(message.trim() || document.attachment);
  const streamRef = useRef(null);
  const fieldRef = useRef(null);
  const grown = message.length > 0;
  const lastInsight = workspace.chat?.at(-1)?.insight;
  const mustReview = (workspace.coldStartTurns || 0) >= 6 && lastInsight?.foundation && lastInsight.status === "待确认";
  // 收起过一次的草案不整卡弹出，只在输入框上方留一条提示，想看再点开。
  const quietDraft = !readOnly && !mustReview && lastInsight?.quiet && lastInsight.status === "待确认"
    ? lastInsight
    : null;
  const sendText = () => {
    if (!canSend || busy || mustReview || readOnly) return;
    send("SEND_CHAT", { text: message.trim() || documentOnlyMessage, attachment: document.attachment });
    setMessage("");
    document.clear();
  };
  useEffect(() => {
    streamRef.current?.scrollTo?.({
      top: streamRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [workspace.chat?.length]);
  useEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    if (!message) {
      el.style.height = "22px";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 22), 168)}px`;
  }, [message]);
  return (
    <div className="chat-cabin">
      <header className="cabin-head">
        <div className="cabin-title">
          <div>
            <strong>{workspace.title}</strong>
            <small>
              {workspace.archived
                ? "已归档 · 只读"
                : readOnly
                  ? "示例对话 · 只读"
                  : "问径 · 长程决策前期梳理"}
            </small>
          </div>
        </div>
      </header>

      <div className="cabin-stream" ref={streamRef}>
        <div className="cabin-stream-inner">
          {(workspace.chat || []).map((m) => (
            <div
              className={`cabin-msg ${m.who === "you" ? "you" : "ai"}`}
              key={m.id}
            >
              {m.who === "ai" && (
                <div className="cabin-agent-row">
                  {getExpert(m.expertId) ? <ExpertAvatar expert={getExpert(m.expertId)} compact />
                    : <img src={brandIcon} width="22" height="22" alt="" />}
                  <span>{getExpert(m.expertId)?.name || "小径AI"}</span>
                </div>
              )}
              <div className="cabin-bubble">
                <p>{m.text}</p>
                <SentDocument attachment={m.attachment} />
                <ResearchSources sources={m.sources} />
              </div>
              {m.insight && !m.insight.quiet && !workspace.archived && (!readOnly || onOpenExample) && (
                <InsightCard
                  insight={m.insight}
                  onAccept={() => {
                    if (readOnly) {
                      onOpenExample(m.insight.foundation);
                      return;
                    }
                    send("ACCEPT_INSIGHT", m.insight.id);
                    toast.success("已开启长程陪跑面板");
                  }}
                  onDismiss={readOnly || (mustReview && m.insight === lastInsight) ? undefined : () => send("DISMISS_INSIGHT", m.insight.id)}
                />
              )}
            </div>
          ))}
          {busy && (
            <div className="cabin-msg ai">
              <div className="cabin-bubble"><p>{pendingText}</p></div>
            </div>
          )}
        </div>
      </div>

      <footer className="cabin-dock">
        {readOnly || mustReview ? (
          <div className="cabin-dock-inner">
            <div className="cabin-composer is-locked">
              <button type="button" className="cabin-plus" disabled aria-label="上传资料">
                <Plus size={16} />
              </button>
              <textarea
                rows={1}
                readOnly
                disabled
                aria-label={mustReview ? "开启决策台后继续梳理" : workspace.archived ? "已归档，不能继续对话" : "当前为示例项目，请勿在此对话"}
                placeholder={mustReview ? "开启决策台后继续梳理" : workspace.archived ? "已归档，不能继续对话" : "当前为示例项目，请勿在此对话"}
                value=""
              />
              <ComposerSendButton disabled />
            </div>
          </div>
        ) : (
          <div className="cabin-dock-inner">
            {quietDraft && (
              <button
                type="button"
                className="cabin-draft-hint"
                aria-label={`查看开场草案：${quietDraft.title}`}
                onClick={() => send("SHOW_QUIET_DRAFT", quietDraft.id)}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>小径AI 整理了一份草案「{quietDraft.title}」，想看看就点开</span>
              </button>
            )}
          <DocumentDraft document={document} />
          <div className={`cabin-composer ${grown ? "is-grown" : ""}`}>
            <DocumentUploadButton document={document} disabled={busy} />
            <textarea
              ref={fieldRef}
              rows={1}
              aria-label="向问径发消息"
              placeholder="说说你目前的处境与顾虑…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={busy}
              onKeyDown={(e) => {
                if (busy) return;
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  sendText();
                }
              }}
            />
            <ComposerSendButton disabled={busy || !canSend} onClick={sendText} />
          </div>
        </div>
        )}
      </footer>
    </div>
  );
}

function Companion({ workspace, readOnly = false, busy = false, showPending, turn, selection, onClearSelection, onToggleConsultation, onCloseRight, send }) {
  const [message, setMessage] = useState("");
  const chatRef = useRef(null);
  const chat = workspace.chat || [];
  const candidate = (workspace.candidates || []).find((c) => c.id === selection?.candidateId);
  const criterion = (workspace.criteria || []).find((c) => c.id === selection?.criterionId);
  const lockedCopy = workspace.archived
    ? "已归档，不能继续对话"
    : workspace.showcase
      ? "当前为示例项目，请勿在此对话"
      : workspace.closure?.final
        ? "本次讨论已结束"
      : workspace.closure?.automatic
        ? "纪要已生成，可在主页面选择继续讨论"
      : workspace.closure?.status === "waiting"
        ? "等待回看条件，可以从纪要继续"
        : workspace.closure ? "已保存决策纪要，可以从纪要继续" : "正在回看历史，不能在此对话";
  useEffect(() => {
    chatRef.current?.scrollTo?.({ top: chatRef.current.scrollHeight });
  }, [workspace.chat?.length, showPending]);
  const sendMessage = (attachment) => {
    const text = message.trim();
    if ((!text && !attachment) || busy || readOnly) return;
    send("SEND_CHAT", {
      text: text || documentOnlyMessage,
      attachment,
      context: candidate && criterion ? { candidateId: candidate.id, criterionId: criterion.id } : null,
    });
    setMessage("");
  };
  return (
    <>
      <div className="agent-head">
        <div className="agent-heading">
          <span className="agent-accent" aria-hidden="true" />
          <strong>小径</strong>
          <span>决策 Copilot</span>
        </div>
        <div className="agent-head-actions">
          {!readOnly && isLiveWorkspace(workspace) && onToggleConsultation && (
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(workspace.expertConsultation)}
              disabled={busy}
              className={`agent-consult-toggle${workspace.expertConsultation ? " is-on" : ""}`}
              onClick={onToggleConsultation}
              title={workspace.expertConsultation ? "专家会诊已开启，点击关闭" : "开启专家会诊"}
            >
              <UsersRound size={12} aria-hidden="true" />
              <span>{workspace.expertConsultation ? "会诊已开" : "专家会诊"}</span>
            </button>
          )}
          <Button isIconOnly variant="ghost" size="sm" className="agent-close" aria-label="收起右侧栏" onPress={onCloseRight}>
            <PanelRight size={16} />
          </Button>
        </div>
      </div>
      <ScrollShadow
        ref={chatRef}
        className="project-chat-stream pure-chat-scroll"
        id="copilot-panel"
        role="region"
        aria-label="小径 对话"
      >
        {!chat.length && (
          <p className="copilot-empty-guide">
            随时聊聊刚收到的新消息或你的犹豫。
          </p>
        )}
        {chat.map((m) => (
          <div
            className={`chat-message ${m.who === "you" ? "user" : "assistant"}`}
            key={m.id}
            aria-label={m.who === "you" ? "你" : getExpert(m.expertId)?.name || "小径"}
          >
            {m.who !== "you" && (
              <div className="chat-who">
                {getExpert(m.expertId) ? <ExpertAvatar expert={getExpert(m.expertId)} compact />
                  : <img src={brandIcon} width="16" height="16" alt="" />}
                <span>{getExpert(m.expertId)?.name || "小径"}</span>
              </div>
            )}
            {m.who !== "you" && <ExpertConsultations consultations={m.consultations} />}
            <p>{m.text}</p>
            <SentDocument attachment={m.attachment} />
            <InlineCitations workspace={workspace} ids={m.citedIds} />
            {m.who !== "you" && <ChatReplyActions id={`${m.id}:${m.regeneratedAt || 0}`} text={m.text} />}
          </div>
        ))}
        {showPending && <ChatProgress turn={turn} />}
      </ScrollShadow>
      <div className="project-chat-compose">
        {!readOnly && candidate && criterion && (
          <div className="copilot-context-bar">
            <span>
              围绕：
              <strong>
                {candidate.name} · {criterion.name}
              </strong>
            </span>
            <button type="button" aria-label="清除选中格点" onClick={onClearSelection}>
              <X size={12} />
            </button>
          </div>
        )}
        <SideComposer
          locked={readOnly}
          placeholder={readOnly ? lockedCopy : "跟问径聊聊新情况或你的纠结…"}
          label={readOnly ? lockedCopy : "向问径发消息"}
          value={message}
          onChange={setMessage}
          onSend={sendMessage}
          disabled={busy}
        />
      </div>
    </>
  );
}

const localSessionKey = "whichway-local-session-ended";

function AccountAvatar({ avatarUrl }) {
  const [brokenUrl, setBrokenUrl] = useState(null);
  const showZhihu = Boolean(avatarUrl && avatarUrl !== brokenUrl);
  return (
    <img src={showZhihu ? avatarUrl : accountAvatar} alt="" referrerPolicy="no-referrer"
      onError={showZhihu ? () => setBrokenUrl(avatarUrl) : undefined} />
  );
}

function LogoutDialog({ onClose, onConfirm, guest = false }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    dialogRef.current.showModal();
  }, []);

  return (
    <dialog ref={dialogRef} className="confirmation-dialog logout-dialog" aria-labelledby="logout-title" aria-describedby="logout-description"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="logout-header">
        <h1 id="logout-title">{guest ? "返回登录入口？" : "确认退出登录？"}</h1>
        <button type="button" className="account-bell" aria-label="关闭退出确认" onClick={onClose}><X size={16} /></button>
      </header>
      <p id="logout-description">{guest ? "返回入口会停止正在执行的任务，游客资料仍保存在当前浏览器。" : "退出登录会停止所有执行中的任务，请谨慎操作。"}</p>
      <footer className="confirmation-actions">
        <button type="button" autoFocus onClick={onClose}>取消</button>
        <button type="button" className="confirmation-danger" onClick={onConfirm}>{guest ? "返回登录入口" : "退出登录"}</button>
      </footer>
    </dialog>
  );
}

function ConsultationConfirmDialog({ onClose, onConfirm }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="confirmation-dialog consultation-dialog"
      aria-labelledby="consultation-dialog-title"
      aria-describedby="consultation-dialog-description"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <header className="logout-header">
        <h1 id="consultation-dialog-title">开启专家会诊？</h1>
        <button type="button" className="account-bell" aria-label="关闭专家会诊提示" onClick={onClose}><X size={16} /></button>
      </header>
      <p id="consultation-dialog-description">
        开启后，小径会在当前决策中按需调度专家团，汇总不同视角的意见。你可以随时关闭。
      </p>
      <footer className="confirmation-actions">
        <button type="button" autoFocus onClick={onClose}>取消</button>
        <button type="button" className="confirmation-primary" onClick={onConfirm}>确认开启</button>
      </footer>
    </dialog>
  );
}

function browserRoute(workspaces, { signedIn, ended }) {
  if (ended) return { type: "login" };
  const route = pageRoute(globalThis.location?.pathname || "/", workspaces);
  return signedIn && route.type === "login" ? { type: "home" } : route;
}

function hasEndedSession(signedIn) {
  try { return !signedIn && sessionStorage.getItem(localSessionKey) === "true"; }
  catch { return false; }
}

function restoreView(route, workspaces, entry) {
  if (route.type === "new-conversation") {
    const initialMessage = typeof entry?.whichwayPrompt === "string" ? entry.whichwayPrompt : "";
    return { ...route, draft: createConversationDraft(), initialMessage };
  }
  if (route.preview) {
    const workspace = workspaces.find(({ id }) => id === route.workspaceId);
    const foundation = workspace?.chat?.findLast((message) => message.insight?.foundation)?.insight.foundation;
    if (foundation) {
      return { ...route, demoWorkspace: { ...formFoundation(workspace, foundation), showcase: "decision" } };
    }
    return { ...route, preview: false };
  }
  return route;
}

function App({ account, guest = false, initialSnapshot, onAccountSave, onAccountLogout } = {}) {
  const sessionRoute = useRef(null);
  if (sessionRoute.current === null) {
    const signedIn = Boolean(account || guest);
    sessionRoute.current = { signedIn, ended: hasEndedSession(signedIn) };
  }
  const [state, dispatch] = useReducer(
    reducer,
    undefined,
    () => {
      const saved = account ? assembleProduct(initialSnapshot?.workspace) : (loadState() || initialState);
      const route = browserRoute(saved.workspaces, sessionRoute.current);
      return route.type === "workspace"
        ? reducer(saved, { type: "SWITCH_WORKSPACE", payload: route.workspaceId })
        : saved;
    },
  );
  const [accountExpertTeam, setAccountExpertTeam] = useState(() => initialSnapshot?.expertTeam || []);
  const savedState = useRef({ workspace: state, expertTeam: accountExpertTeam });
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(() => {
    try {
      const saved = localStorage.getItem("whichway-sidebar-visible");
      if (saved === "true" || saved === "false") return saved === "true";
    } catch { /* 无法读取存储时使用默认布局。 */ }
    return true;
  });
  const [compactSidebarOpen, setCompactSidebarOpen] = useState(false);
  useEffect(() => {
    try { localStorage.setItem("whichway-sidebar-visible", String(desktopSidebarOpen)); }
    catch { /* 存储不可用时仍允许展开和收起侧栏。 */ }
  }, [desktopSidebarOpen]);
  const [right, setRight] = useState(true);
  const showcasesHeadingId = useId();
  const recentHeadingId = useId();
  const [view, setView] = useState(() => restoreView(browserRoute(state.workspaces, sessionRoute.current), state.workspaces, globalThis.history?.state));
  const [selection, setSelection] = useState(null);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [accountDialog, setAccountDialog] = useState(null);
  const [consultationConfirmOpen, setConsultationConfirmOpen] = useState(false);
  const [archiveNotice, setArchiveNotice] = useState(false);
  const archiveNoticeTimer = useRef(null);
  useEffect(() => () => clearTimeout(archiveNoticeTimer.current), []);
  const accountButtonRef = useRef(null);
  const accountPopoverRef = useRef(null);
  const sidebarToggleRef = useRef(null);
  const [turns, setTurns] = useState({});
  const [summaryPreviews, setSummaryPreviews] = useState({});
  const [paneWidths, setPaneWidths] = useState(loadPaneWidths);
  const [windowWidth, setWindowWidth] = useState(() => typeof window === "undefined" ? 1480 : window.innerWidth);
  useEffect(() => {
    const updateWidth = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, []);
  const compactSidebar = windowWidth <= SIDEBAR_OVERLAY_MAX_WIDTH;
  const sidebarExpanded = compactSidebar ? compactSidebarOpen : desktopSidebarOpen;
  const sidebarOverlayOpen = compactSidebar && compactSidebarOpen;
  useEffect(() => {
    if (!compactSidebar) setCompactSidebarOpen(false);
  }, [compactSidebar]);
  const leftPaneBounds = {
    ...LEFT_PANE,
    max: Math.max(LEFT_PANE.min, Math.min(LEFT_PANE.max, Math.round(windowWidth * LEFT_PANE_MAX_RATIO))),
  };
  const leftPaneWidth = clampPane(paneWidths.left, leftPaneBounds);
  const paneWidthsRef = useRef(paneWidths);
  paneWidthsRef.current = paneWidths;
  const stateRef = useRef(state);
  const pendingTurns = useRef(new Map());
  stateRef.current = state;

  const activateView = (nextView) => {
    if (nextView.type === "workspace" && nextView.workspaceId !== stateRef.current.activeWorkspaceId) {
      const action = { type: "SWITCH_WORKSPACE", payload: nextView.workspaceId };
      stateRef.current = reducer(stateRef.current, action);
      dispatch(action);
    }
    setSelection(null);
    setSelectedNodeId(null);
    setConsultationConfirmOpen(false);
    setView(nextView);
    setRight(true);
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
  const pendingText = activeTurn?.stages?.at(-1)?.stage === "researching" ? "正在查找资料…" : "正在整理…";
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
    const speak = type === "SEND_CHAT" || type === "REQUEST_RESEARCH";
    pendingTurns.current.get(workspaceId)?.controller.abort();
    pendingTurns.current.set(workspaceId, token);
    setTurns((previous) => ({ ...previous, [workspaceId]: { status: "pending", type, revision, startedAt: Date.now(), stages: [] } }));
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
      const personalMemory = type === "SEND_CHAT"
        ? memoryForChat(stateRef.current.memoryProfile) : "";
      const result = await requestOrchestration({
        revision,
        trigger: triggerFrom(type, payload, workspace),
        workspace: snapshotWorkspace(workspace, account ? { expertTeam: accountExpertTeam } : undefined),
        ...(personalMemory && { personalMemory }),
      }, controller.signal, { onProgress });
      if (!isCurrent()) return;
      const current = currentWorkspace();
      if (!current || current.archived) return;
      if (String(current.revision || 0) !== revision) {
        if (attempt < 1) return runTurn(current, type, payload, attempt + 1);
        return;
      }
      if (String(result?.revision) !== revision) throw new Error("这次没有生成，工作区保持原样。");
      if (type === "REQUEST_WRAP_UP") {
        if (!result.wrapUp?.markdown) throw new Error("这次未生成可导出的纪要。");
        setSummaryPreviews((previous) => ({ ...previous, [workspaceId]: { revision, summary: result.wrapUp } }));
      } else {
        dispatch({ type: "APPLY_TURN", workspaceId, payload: { ...result, speak: speak || !!result.automaticWrapUp } });
      }
    } catch (error) {
      if (isCurrent()) {
        const message = orchestrationErrorMessage(error);
        if (speak) failChatTurn(workspaceId, revision, type, message);
        else setTurns((previous) => ({ ...previous, [workspaceId]: { status: "failed", type, payload, revision, error: message } }));
      }
    } finally {
      clearTimeout(timer);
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
    const next = reducer(current, action);
    if (next === current) return;
    const created = next.workspaces.find((item) => item.id === next.activeWorkspaceId);
    dismissSidebarOverlay();
    setConsultationConfirmOpen(false);
    stateRef.current = next;
    dispatch(action);
    navigate({ type: "workspace", workspaceId: created.id }, { replace: view.type === "new-conversation" });
    void runTurn(created, "SEND_CHAT", firstMessage);
  };
  const send = (type, payload) => {
    const orchestrated = ["SEND_CHAT", "ANSWER_CLOZE_STEP", "ANSWER_QUESTION_BATCH", "ANSWER_CHOICE", "MAKE_DECISION",
      "REQUEST_RESEARCH", "RESUME_WRAP_UP", "REQUEST_NEXT_STAGE_CARD", "START_DECISION_GUIDANCE"].includes(type);
    const current = stateRef.current;
    if (view.type === "new-conversation" && type === "SEND_CHAT") {
      startConversation(view.draft, payload);
      return;
    }
    const workspace = current.workspaces.find((item) => item.id === current.activeWorkspaceId);
    const pending = pendingTurns.current.get(workspace?.id);
    if (view.type === "workspace" && workspace?.formed &&
      (type === "REQUEST_RESEARCH" || (type === "SEND_CHAT" && payload?.advice))) {
      setRight(true);
    }
    if (type === "REQUEST_WRAP_UP") {
      if (isLiveWorkspace(workspace) && workspace.formed && !workspace.archived && !pending) {
        void runTurn(workspace, type, payload);
      }
      return;
    }
    if (workspace && isLiveWorkspace(workspace) && orchestrated) {
      if (pending) return;
      const next = reducer(current, { type, payload });
      const nextWorkspace = next.workspaces.find((item) => item.id === next.activeWorkspaceId);
      if (nextWorkspace === workspace) return;
      stateRef.current = next;
      dispatch({ type, payload });
      if (type === "REQUEST_RESEARCH") setSelection(payload || null);
      if (type === "ANSWER_CLOZE_STEP" && nextWorkspace.pendingQuestions?.length) return;
      if (type === "RESUME_WRAP_UP" && !nextWorkspace.awaitingNextCard) return;
      void runTurn(nextWorkspace, type, payload);
      return;
    }
    if (pending && ["ACTIVATE_BRANCH_DRAFT", "BEGIN_DECISION_DRAFT", "SWITCH_TO_NODE_BRANCH"].includes(type)) return;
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
  const needsGuidance = canStartDecisionGuidance(w);
  const needsAutomaticWrapUp = isLiveWorkspace(w) && !w.archived && automaticWrapUpDue(w);
  useEffect(() => {
    if (view.type !== "workspace" || activeTurn || pendingTurns.current.has(w.id)) return;
    if (needsAutomaticWrapUp) send("REQUEST_NEXT_STAGE_CARD");
    else if (needsGuidance) send("START_DECISION_GUIDANCE");
  }, [view.type, needsAutomaticWrapUp, needsGuidance, activeTurn?.status, w.id]);
  const cardTurn = activeTurn &&
    !["SEND_CHAT", "REQUEST_RESEARCH", "REQUEST_WRAP_UP"].includes(activeTurn.type) &&
    activeTurn.revision === String(w.revision || 0) && !w.archived
    ? {
        ...activeTurn,
        onRetry: () => {
          if (!pendingTurns.current.has(w.id)) void runTurn(w, activeTurn.type, activeTurn.payload);
        },
      }
    : null;
  const historyWorkspace = ensureDecisionHistory(w);
  const validSelectedNodeId =
    selectedNodeId &&
    (historyWorkspace.decisionNodes || []).some((n) => n.id === selectedNodeId)
      ? selectedNodeId
      : null;
  const shownWorkspace = workspaceAtDecision(
    historyWorkspace,
    validSelectedNodeId,
  );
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
    if (onAccountSave) {
      if (savedState.current.workspace === state && savedState.current.expertTeam === accountExpertTeam) return;
      savedState.current = { workspace: state, expertTeam: accountExpertTeam };
      onAccountSave(savedState.current);
      return;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      toast.danger("保存失败，请检查浏览器存储设置");
    }
  }, [state, accountExpertTeam, onAccountSave]);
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
  const openDecisionDraft = (initialMessage = "") => {
    dismissSidebarOverlay();
    navigate({ type: "new-conversation", draft: createConversationDraft(), initialMessage });
  };
  const requestToggleConsultation = () => {
    if (!isLiveWorkspace(w) || w.archived || busy) return;
    if (w.expertConsultation) {
      dispatch({ type: "SET_EXPERT_CONSULTATION", workspaceId: w.id, payload: false });
      toast.info("已关闭专家会诊");
      return;
    }
    setConsultationConfirmOpen(true);
  };
  const confirmEnableConsultation = () => {
    setConsultationConfirmOpen(false);
    if (!isLiveWorkspace(w) || w.archived) return;
    dispatch({ type: "SET_EXPERT_CONSULTATION", workspaceId: w.id, payload: true });
    toast.success("已开启专家会诊，小径将按需调度专家团");
  };
  const openGlobal = (type) => {
    dismissSidebarOverlay();
    if (view.type !== type) navigate({ type });
  };
  const archivedWorkspaces = state.workspaces.filter(
    (item) => !item.showcase && item.archived,
  );
  const dismissArchiveNotice = () => {
    clearTimeout(archiveNoticeTimer.current);
    setArchiveNotice(false);
  };
  const manageWorkspaces = (payload) => {
    if (!payload.ids.length) return;
    if (["archive", "delete"].includes(payload.operation)) {
      const ids = new Set(payload.ids);
      for (const id of ids) {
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
    if (onAccountLogout) { void onAccountLogout(); return; }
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
    return <LoginPreview onBack={browseAsGuest} onBrowseAsGuest={browseAsGuest} />;
  }

  const currentDecisionId = view.type === "workspace" && view.entry !== "create" ? w.id : null;
  const sidebarToggleLabel = sidebarExpanded ? "收起左侧栏" : "展开左侧栏";
  const SidebarToggleIcon = sidebarExpanded ? PanelLeftClose : PanelLeftOpen;
  const sidebarSections = [
    { label: "决策示例", Icon: BookOpen, headingId: showcasesHeadingId, active: currentDecisionId && w.showcase },
    { label: "我的决策", Icon: ClipboardList, headingId: recentHeadingId, active: currentDecisionId && !w.showcase && !w.archived },
  ];

  return (
    <div
      className={`app ${view.type === "workspace" && w.formed ? "decision-view" : ""} ${!right ? "right-collapsed" : ""} ${sidebarOverlayOpen ? "sidebar-overlay-open" : ""}`}
    >
      <div className="body" style={sidebarExpanded && !compactSidebar ? { "--sidebar-width": `${leftPaneWidth}px` } : undefined}>
        {sidebarOverlayOpen && <div className="sidebar-backdrop" aria-hidden="true" onClick={closeSidebar} />}
        <aside id="workspace-sidebar" className={`sidebar${sidebarExpanded ? "" : " is-collapsed"}`} aria-label="左侧栏">
          {sidebarExpanded && !compactSidebar && (
            <div
              className="pane-resize"
              role="separator"
              aria-orientation="vertical"
              aria-label="调整左侧栏宽度"
              aria-valuemin={LEFT_PANE.min}
              aria-valuemax={leftPaneBounds.max}
              aria-valuenow={leftPaneWidth}
              tabIndex={0}
              onPointerDown={beginPaneResize}
              onKeyDown={nudgePane}
            />
          )}
          <div className="sidebar-brand">
            <SidebarTooltip label="返回主页" enabled={!sidebarExpanded} placement="bottom">
              <Button variant="ghost" className="brand" aria-label="问径 WhichWay，返回主页"
                onPress={() => openGlobal("home")}>
                {sidebarExpanded
                  ? <img className="brand-lockup" src={brandLockup} width="1766" height="786" alt="" />
                  : <img className="brand-symbol" src={brandIcon} width="34" height="34" alt="" />}
              </Button>
            </SidebarTooltip>
            <SidebarTooltip label={sidebarToggleLabel} enabled={!sidebarOverlayOpen}>
              <Button
                isIconOnly
                variant="ghost"
                size="sm"
                className="sidebar-collapse"
                aria-label={sidebarToggleLabel}
                aria-controls="workspace-sidebar"
                aria-expanded={sidebarExpanded}
                ref={sidebarToggleRef}
                onPress={sidebarExpanded ? closeSidebar : openSidebar}
              >
                <SidebarToggleIcon size={17} aria-hidden="true" />
              </Button>
            </SidebarTooltip>
          </div>
          <div className="sidebar-navigation">
            <nav className="sidebar-actions" aria-label="主要功能">
              {sidebarDestinations.map(({ type, label, Icon }) => (
                <SidebarTooltip key={type} label={label} enabled={!sidebarExpanded}>
                  <Button variant="ghost"
                    className={`nav-item${view.type === type ? " active" : ""}`}
                    aria-label={label}
                    aria-current={view.type === type ? "page" : undefined}
                    onPress={() => openGlobal(type)}>
                    <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                    <span hidden={!sidebarExpanded}>{label}</span>
                  </Button>
                </SidebarTooltip>
              ))}
            </nav>
          </div>
          {!sidebarExpanded && (
            <nav className="sidebar-actions sidebar-compact-sections" aria-label="决策分组">
              {sidebarSections.map(({ label, Icon, headingId, active }) => (
                <SidebarTooltip key={headingId} label={label}>
                  <Button variant="ghost" className={`nav-item${active ? " active" : ""}`}
                    aria-label={label} aria-expanded={false} aria-controls="sidebar-decisions"
                    onPress={() => openSidebarSection(headingId)}>
                    <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                </SidebarTooltip>
              ))}
            </nav>
          )}
          <div id="sidebar-decisions" className="sidebar-scroll" hidden={!sidebarExpanded}>
            <section className="sidebar-section" aria-labelledby={showcasesHeadingId}>
              <h2 id={showcasesHeadingId} className="sidebar-section-heading" tabIndex={-1}>
                <BookOpen size={18} strokeWidth={1.75} aria-hidden="true" />
                <span>决策示例</span>
              </h2>
              <div className="sidebar-section-list">
                {state.workspaces.filter((item) => item.showcase).map((item) => (
                  <button
                    type="button"
                    className={`nav-item workspace-item ${view.type === "workspace" && item.id === w.id ? "active" : ""}`}
                    aria-current={view.type === "workspace" && item.id === w.id ? "page" : undefined}
                    key={item.id}
                    title={item.title}
                    onClick={() => openWorkspace(item.id)}
                  >
                    <span>{item.title}</span>
                  </button>
                ))}
              </div>
            </section>
            <RecentWorkspaces
              headingId={recentHeadingId}
              workspaces={state.workspaces}
              activeId={currentDecisionId}
              turns={turns}
              onOpen={openWorkspace}
              onManage={manageWorkspaces}
            />
          </div>
          <div className="sidebar-bottom">
            <div className="account-footer">
              <SidebarTooltip label="账户菜单" enabled={!sidebarExpanded}>
                <Button variant="ghost" className="account-card" ref={accountButtonRef}
                  aria-label="账户菜单" aria-expanded={accountMenuOpen}
                  aria-controls={accountMenuOpen ? "account-popover" : undefined}
                  onPress={() => setAccountMenuOpen((open) => !open)}>
                  <AccountAvatar avatarUrl={account?.avatarUrl} />
                  <span className="account-meta" hidden={!sidebarExpanded}>
                    <strong>{account?.username || (guest ? "游客" : "周予安")}</strong>
                  </span>
                </Button>
              </SidebarTooltip>
            </div>
          </div>
        </aside>

        <main
          inert={sidebarOverlayOpen}
          aria-label={view.type === "home" ? "主页" : undefined}
          className={`main ${view.type === "new-conversation" || view.type === "workspace" && !w.formed ? "main-cabin" : ""}`}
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
            <Icebreaker key={view.draft.id} workspace={view.draft} initialMessage={view.initialMessage} send={send} />
          ) : view.type === "experts" ? (
            <ExpertsPage onStartDecision={openDecisionDraft}
              accountTeam={account ? accountExpertTeam : undefined} onAccountTeamChange={setAccountExpertTeam} />
          ) : view.type === "memory" ? (
            <MemoryEvolution profile={state.memoryProfile || emptyMemoryProfile} navigation={view}
              onUpdate={(payload) => dispatch({ type: "UPDATE_MEMORY_PROFILE", payload })} />
          ) : view.type === "workspace" && !w.formed ? (
            <Icebreaker key={w.id} workspace={w} send={send} busy={busy} pendingText={pendingText}
              readOnly={w.showcase === "conversation" || !!w.archived}
              onOpenExample={w.showcase === "conversation" ? (foundation) => {
                navigate({ type: "workspace", workspaceId: w.id, preview: true,
                  demoWorkspace: { ...formFoundation(w, foundation), showcase: "decision" } });
              } : undefined} />
          ) : (
            <div className="workspace-main">
              {view.demoWorkspace && <Button size="sm" variant="secondary" onPress={() => navigate({ type: "workspace", workspaceId: w.id })}>返回示例对话</Button>}
              {view.type === "workspace" && (
                <DecisionSheet
                  key={`${w.id}:${validSelectedNodeId || "draft"}`}
                  workspace={shownWorkspace}
                  historyWorkspace={historyWorkspace}
                  selectedNodeId={validSelectedNodeId}
                  onViewNode={viewDecision}
                  onBeginDraft={beginDecisionDraft}
                  onToggleConsultation={requestToggleConsultation}
                  readOnly={readOnlyDecision || !!w.archived}
                  busy={busy}
                  cardTurn={cardTurn}
                  summaryTurn={activeTurn?.type === "REQUEST_WRAP_UP" &&
                    activeTurn.revision === String(w.revision || 0) && !validSelectedNodeId ? activeTurn : null}
                  summaryPreview={!validSelectedNodeId && summaryPreviews[w.id]?.revision === String(w.revision || 0)
                    ? summaryPreviews[w.id].summary : null}
                  onCloseSummary={() => closeSummary(w.id)}
                  selection={selection}
                  onSelect={(s) => {
                    setSelection(s);
                    if (s) setRight(true);
                  }}
                  send={send}
                />
              )}
            </div>
          )}
        </main>
        {view.type === "workspace" && w.formed && (
          <aside className="agent" inert={sidebarOverlayOpen} aria-hidden={sidebarOverlayOpen || undefined} style={{ width: paneWidths.right }}>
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
              workspace={isLiveWorkspace(w) && !validSelectedNodeId ? w : shownWorkspace}
              readOnly={!!w.archived || (isLiveWorkspace(w)
                ? !!validSelectedNodeId || Boolean(w.closure && w.closure.status !== "draft")
                : readOnlyDecision)}
              busy={busy}
              showPending={busy && ["SEND_CHAT", "REQUEST_RESEARCH"].includes(activeTurn.type) && !validSelectedNodeId}
              turn={activeTurn}
              selection={selection}
              onClearSelection={() => setSelection(null)}
              onToggleConsultation={requestToggleConsultation}
              onCloseRight={() => setRight(false)}
              send={send}
            />
          </aside>
        )}
        {accountMenuOpen && (
          <section className={`account-popover${sidebarExpanded ? "" : " from-sidebar-rail"}`} id="account-popover" ref={accountPopoverRef}
            tabIndex={-1} aria-label={`${account?.username || (guest ? "游客" : "周予安")}的账户`}>
            <div className="account-popover-profile">
              <AccountAvatar avatarUrl={account?.avatarUrl} />
              <div>
                <strong>{account?.username || (guest ? "游客" : "周予安")}</strong>
              </div>
            </div>
            <div className="account-popover-actions">
              <button type="button" aria-haspopup="dialog" onClick={() => openAccountDialog("archive")}>
                <Archive size={16} aria-hidden="true" />
                <span>归档决策</span>
              </button>
              <button type="button" aria-haspopup="dialog" onClick={() => openAccountDialog("feedback")}>
                <MessageSquare size={16} aria-hidden="true" />
                <span>意见反馈</span>
              </button>
              <button type="button" className="account-popover-last" aria-haspopup="dialog" onClick={() => openAccountDialog("logout")}>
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
          onOpen={(id) => { closeAccountDialog(); openWorkspace(id); }}
          onDelete={(id) => manageWorkspaces({ operation: "delete", ids: [id] })}
          onRestore={(id) => send("RESTORE_WORKSPACE", id)}
          onClose={closeAccountDialog}
        />
      )}
      {accountDialog === "logout" && <LogoutDialog guest={guest} onClose={closeAccountDialog} onConfirm={confirmLogout} />}
      {consultationConfirmOpen && (
        <ConsultationConfirmDialog
          onClose={() => setConsultationConfirmOpen(false)}
          onConfirm={confirmEnableConsultation}
        />
      )}
      {accountDialog === "feedback" && <FeedbackDialog onClose={closeAccountDialog} onSaved={() => {
        closeAccountDialog();
        toast.success("反馈已保存在当前浏览器");
      }} />}
      <div className="archive-complete" role="status">
        {archiveNotice && (
          <span className="archive-notice">
            <CircleCheck size={17} aria-hidden="true" />
            <span>决策已归档 <button type="button" onClick={() => {
              dismissArchiveNotice();
              openAccountDialog("archive");
            }}>查看归档</button></span>
          </span>
        )}
      </div>
      <Toast.Provider />
    </div>
  );
}

export { ArenaWorkbench, DecisionSheet, Companion, Icebreaker };
export default App;
