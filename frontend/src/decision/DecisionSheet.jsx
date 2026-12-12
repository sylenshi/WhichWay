import { useId, useState } from "react";
import { Button } from "@heroui/react";
import { ChartNoAxesColumnIncreasing, Library, Table2, Target } from "lucide-react";
import { SourceLibrary } from "../documents/SourceLibrary.jsx";
import { ensureDecisionHistory } from "../lib/decision-history.js";
import { isLiveWorkspace } from "../state/index.js";
import { ArenaWorkbench } from "./ArenaWorkbench.jsx";
import { BranchGraph } from "./BranchGraph.jsx";
import { DecisionBoard, DecisionComparison } from "./DecisionBoard.jsx";
import { SingleDecisionCard } from "./CoachingWorkbench.jsx";
import { DecisionWrapUp } from "./DecisionWrapUp.jsx";
import { useTradeoffCanvas } from "./use-tradeoff-canvas.js";

export function DecisionSheet({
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
  const canvas = useTradeoffCanvas(
    workspace,
    hasCanvas &&
      !readOnly &&
      !busy &&
      comparisonView === "chart" &&
      (workspace.candidates?.length > 0 || Boolean(workspace.goal)),
  );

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
          onToggleConsultation={onToggleConsultation}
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

      {hasComparisonMatrix && (
        <section className="comparison-panel" aria-label="方案对照">
          <div className="comparison-header">
            <div className="comparison-switch" role="group" aria-label="切换方案对照视图">
              <button
                type="button"
                aria-pressed={comparisonView === "chart"}
                aria-controls={comparisonId}
                onClick={() => setComparisonView("chart")}
              >
                <ChartNoAxesColumnIncreasing size={15} aria-hidden="true" /> 取舍图
              </button>
              <button
                type="button"
                aria-pressed={comparisonView === "table"}
                aria-controls={comparisonId}
                onClick={() => setComparisonView("table")}
              >
                <Table2 size={15} aria-hidden="true" /> 对比表
              </button>
              <button
                type="button"
                aria-pressed={comparisonView === "sources"}
                aria-controls={comparisonId}
                onClick={() => setComparisonView("sources")}
              >
                <Library size={15} aria-hidden="true" /> 参考源
              </button>
            </div>
            {canvas.drawing && (
              <span className="comparison-status" role="status">
                正在绘制取舍图…
              </span>
            )}
          </div>
          <div id={comparisonId} className="comparison-content">
            {comparisonView === "sources" ? (
              <SourceLibrary workspace={workspace} />
            ) : comparisonView === "table" ? (
              live || workspace.guided ? (
                <DecisionComparison
                  workspace={workspace}
                  onSelect={onSelect}
                  send={send}
                  readOnly={comparisonReadOnly}
                  busy={busy}
                />
              ) : (
                <ArenaWorkbench
                  workspace={workspace}
                  selection={selection}
                  onSelect={onSelect}
                  send={send}
                  readOnly={comparisonReadOnly}
                  busy={busy}
                />
              )
            ) : (
              <DecisionBoard
                workspace={workspace}
                onSelect={onSelect}
                send={send}
                readOnly={comparisonReadOnly}
                busy={busy}
                canvas={hasCanvas ? canvas.board : undefined}
                onRetryCanvas={canvas.retry}
              />
            )}
          </div>
        </section>
      )}
    </>
  );
}
