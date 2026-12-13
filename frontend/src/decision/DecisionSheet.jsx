import { Button } from "@heroui/react";
import { Target } from "lucide-react";
import { ensureDecisionHistory } from "../lib/decision-history.js";
import { isLiveWorkspace } from "../state/index.js";
import { BranchGraph } from "./BranchGraph.jsx";
import { SingleDecisionCard } from "./CoachingWorkbench.jsx";
import { DecisionWrapUp } from "./DecisionWrapUp.jsx";

import { CanvasPanel } from "./CanvasPanel.jsx";

export function DecisionSheet({
  workspace,
  historyWorkspace,
  canStoreCanvas,
  onSelect,
  send,
  selectedNodeId,
  onViewNode = () => {},
  onBeginDraft = () => {},
  readOnly = !!workspace.decision,
  busy = false,
  cardTurn,
  summaryTurn,
  summaryPreview,
  onCloseSummary,
}) {
  const history = historyWorkspace || ensureDecisionHistory(workspace);
  const comparisonReadOnly = readOnly || Boolean(workspace.closure && workspace.closure.status !== "draft");
  return (
    <>
      <div className="page-heading compact">
        <div>
          <h1>{workspace.title}</h1>
        </div>
        {!readOnly && isLiveWorkspace(workspace) && (
          <Button
            size="sm"
            variant="secondary"
            isDisabled={busy || !!summaryPreview}
            onPress={() => send("REQUEST_WRAP_UP")}
            title="导出当前分支的决策进度"
          >
            {summaryTurn?.status === "pending" ? "正在生成决策纪要…" : "生成决策纪要"}
          </Button>
        )}
      </div>
      {summaryTurn?.status === "failed" && (
        <p className="turn-inline-error" role="alert">
          决策纪要生成失败。{summaryTurn.error}
        </p>
      )}
      {workspace.guided && workspace.goal && (
        <div className="guidance-goal">
          <Target size={15} aria-hidden="true" />
          <span>决策目标</span>
          <strong>{workspace.goal}</strong>
        </div>
      )}

      <BranchGraph workspace={history} selectedNodeId={selectedNodeId} onViewNode={onViewNode} send={send} />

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
        />
      </div>
      {summaryTurn?.status === "pending" && (
        <section className="single-card decision-wrap-up" aria-label="生成决策纪要">
          <h2 className="single-card-question" role="status">
            正在整理当前进度
          </h2>
          <div className="single-confirm-row">
            <Button size="sm" variant="secondary" onPress={onCloseSummary}>
              取消生成
            </Button>
          </div>
        </section>
      )}
      {summaryPreview && (
        <DecisionWrapUp workspace={workspace} preview={summaryPreview} onClosePreview={onCloseSummary} />
      )}

      <CanvasPanel
        key={workspace.draftBaseId || workspace.headDecisionId || "root"}
        workspace={workspace}
        history={history}
        send={send}
        busy={busy}
        readOnly={comparisonReadOnly}
        onSelect={onSelect}
        onViewNode={onViewNode}
        selectedNodeId={selectedNodeId}
        canStore={canStoreCanvas}
      />
    </>
  );
}
