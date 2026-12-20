import { useEffect, useRef, useState } from "react";
import { Button } from "@heroui/react";
import { activeLineageIds, decisionGraphLayout } from "../lib/decision-history.js";
import { graphNodes, distinguishingAnswer } from "./graph-nodes.js";
import { isLiveWorkspace } from "../state/index.js";
import "./decision-graph.css";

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
  const [expanded, setExpanded] = useState(false);
  const { rawNodes, hasDraftNode, count } = graphNodes(workspace, { expanded });
  const focused = rawNodes.find(n => n.facts?.includes(selectedNodeId));
  const focusedNodeId = focused?.id || selectedNodeId || (hasDraftNode ? "__draft__" : workspace.headDecisionId);
  return (
    <section className="hgit-bar" aria-label="决策演进时间线">
      {rawNodes.length ? (
        <DecisionTimeline
          key={workspace.id}
          rawNodes={rawNodes.map((node) => ({ ...node, answer: distinguishingAnswer(node, confirmedNodes) }))}
          focusedNodeId={focusedNodeId}
          currentId={!hasDraftNode ? workspace.headDecisionId : null}
          onSelect={(node) => {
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
        />
      ) : (
        <p className="decision-tree-empty">
          {live ? "暂无决策记录，提交一批问题后开始记录。" : "暂无决策记录，确认一次选择后开始记录。"}
        </p>
      )}
      {count > 0 && (
        <button type="button" className="stage-facts-toggle" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? "收起阶段问答" : "展开阶段问答"} · {count}
        </button>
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

export function DecisionTimeline({ rawNodes, focusedNodeId, currentId, onSelect, print }) {
  const nodes = decisionGraphLayout(rawNodes);
  const NodeTag = onSelect ? "button" : "div";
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
    if (print || !scroll) return undefined;
    const measure = () =>
      setOverflow({
        left: scroll.scrollLeft > 2,
        right: scroll.scrollLeft + scroll.clientWidth < scroll.scrollWidth - 2,
      });
    // 把焦点节点放到中间：节点增减、改名、焦点切换，以及视口变宽变窄时都重来一次。
    const center = () => {
      const node = scroll.querySelector(".decision-node.selected");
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
  }, [print, nodes.length, focusedNodeId, titleSignature]);

  const width = Math.max(onSelect ? 380 : 0, maxX + 108);
  const height = 72 + maxLane * 60;
  // A4 横向打印时给标题和页边距留出空间，保持节点与 SVG 连线等比缩放。
  return (
    <div className="decision-graph-wrap" data-unit="">
      <div ref={graphRef} className="decision-graph-scroll">
        <div
          className="decision-graph-canvas"
          style={{
            width,
            height,
            zoom: print ? Math.min(1, 960 / width, 530 / height) : undefined,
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
            const isCurrentConfirmed = currentId === node.id;
            const branchAnswer = node.answer || (node.facts?.length ? node.facts.length + " 组问答" : "");
            return (
              <NodeTag
                type={onSelect ? "button" : undefined}
                key={node.id}
                data-node-id={node.id}
                title={[node.title, branchAnswer, node.draft || nodeTime(node)].filter(Boolean).join("\n")}
                className={`decision-node ${isSelected ? "selected" : ""} ${inLineage ? "in-lineage" : "off-lineage"} ${isCurrentConfirmed ? "current" : ""} ${node.isActiveDraft ? "draft-node" : ""} ${node.isStashedDraft ? "stashed-draft-node" : ""} ${node.muted ? "muted-node" : ""}`}
                style={{ left: node.x - 89, top: node.y - 5 }}
                aria-label={
                  node.isActiveDraft
                    ? `当前进行中：${node.title}`
                    : node.isStashedDraft
                      ? `待继续分支：${node.title}`
                      : `第${node.col + 1}步决策：${node.title}${branchAnswer ? ` · ${branchAnswer}` : ""}`
                }
                aria-pressed={onSelect ? isSelected : undefined}
                aria-current={!onSelect && isSelected ? "step" : undefined}
                onClick={onSelect ? () => onSelect(node) : undefined}
              >
                <i />
                <span>{node.title}</span>
                {!onSelect && isSelected ? (
                  <small>画板来源</small>
                ) : (
                  !node.isDraft && <small>{[nodeTime(node), branchAnswer].filter(Boolean).join(" · ")}</small>
                )}
              </NodeTag>
            );
          })}
        </div>
      </div>
      {overflow.left && <span className="decision-graph-fade left" aria-hidden="true" />}
      {overflow.right && <span className="decision-graph-fade right" aria-hidden="true" />}
    </div>
  );
}
