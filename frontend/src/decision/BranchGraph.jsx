import { useEffect, useRef, useState } from "react";
import { Button } from "@heroui/react";
import { activeLineageIds, decisionGraphLayout } from "../lib/decision-history.js";
import { questionBatchTitle } from "../lib/decision-stage.js";
import { isLiveWorkspace } from "../state/index.js";

function nodeTime(node) {
  return node.confirmedAt
    ? new Date(node.confirmedAt).toLocaleString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : node.date;
}

export function BranchGraph({ workspace, selectedNodeId, onViewNode, send }) {
  const confirmedNodes = workspace.decisionNodes || [];
  const live = isLiveWorkspace(workspace);
  const activeParentKey = workspace.draftBaseId || workspace.headDecisionId || "__root__";
  const hasDraftNode =
    !workspace.decision &&
    (!workspace.closure || workspace.closure.status === "draft") &&
    (live
      ? !workspace.closure &&
        Boolean(
          workspace.activeCard ||
          workspace.pendingQuestions?.length ||
          (!workspace.awaitingNextCard && workspace.question && workspace.activeStepLabel),
        )
      : confirmedNodes.length > 0 || !!workspace.activeStepLabel);

  const activeDraftItem = hasDraftNode
    ? [
        {
          id: "__draft__",
          parentId: workspace.draftBaseId || workspace.headDecisionId || null,
          date: "当前",
          title: live
            ? questionBatchTitle(workspace.activeCard, workspace.activeStepLabel || workspace.question)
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
      if (baseId !== "__root__" && !confirmedNodes.some((n) => n.id === baseId)) return false;
      return true;
    })
    .map(([baseId, snap]) => ({
      id: `__stashed__:${baseId}`,
      stashedBaseId: baseId,
      parentId: baseId === "__root__" ? null : baseId,
      date: "待继续",
      title: live
        ? questionBatchTitle(snap.activeCard, snap.activeStepLabel || "待继续分支")
        : snap.activeStepLabel || "待继续分支",
      isDraft: true,
      isStashedDraft: true,
    }));

  const rawNodes = [...confirmedNodes, ...activeDraftItem, ...stashedDraftItems];
  const nodes = decisionGraphLayout(rawNodes);
  const focusedNodeId = selectedNodeId || (hasDraftNode ? "__draft__" : workspace.headDecisionId);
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
    const measure = () =>
      setOverflow({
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
      scroll.scrollLeft = Math.max(0, node.offsetLeft - scroll.clientWidth / 2 + node.offsetWidth / 2);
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
                height: 72 + maxLane * 60,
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
                {hasMultiRootOrigin && <circle cx={originX} cy={originY} r={3.5} className="decision-origin-dot" />}
              </svg>
              {nodes.map((node) => {
                const isSelected = node.id === focusedNodeId;
                const inLineage = lineage.has(node.id);
                const isCurrentConfirmed = !hasDraftNode && workspace.headDecisionId === node.id;
                const siblings = node.questionBatch
                  ? confirmedNodes.filter(
                      (other) =>
                        other.id !== node.id &&
                        other.parentId === node.parentId &&
                        other.title === node.title &&
                        other.questionBatch,
                    )
                  : [];
                const branchAnswer = node.questionBatch?.answers.find(({ value }, index) =>
                  siblings.some((sibling) => sibling.questionBatch.answers[index]?.value !== value),
                )?.value;
                return (
                  <button
                    type="button"
                    key={node.id}
                    data-node-id={node.id}
                    title={[node.title, branchAnswer, nodeTime(node)].filter(Boolean).join("\n")}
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
                    {!node.isActiveDraft && !node.isStashedDraft && (
                      <small>{[nodeTime(node), branchAnswer].filter(Boolean).join(" · ")}</small>
                    )}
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
              <small>{nodeTime(node)}</small>
              <span>{node.title || node.label}</span>
              <p>{node.detail}</p>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
