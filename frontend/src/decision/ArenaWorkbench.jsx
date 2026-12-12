import React from "react";
import { ChevronDown, CircleHelp } from "lucide-react";
import { CellPreview, CellPreviewProvider } from "../cells/CellOverlays.jsx";
import { VerificationItem } from "./DecisionChoice.jsx";

const priorityOrder = ["必须满足", "优先考虑", "一般考虑"];
const getCellSummary = (cell) => {
  const text = cell?.summary || cell?.text || "还没有依据";
  return text.length > 36 ? `${text.slice(0, 36)}…` : text;
};

function ArenaStatusPill({ status }) {
  if (status === "个人取舍") return null;
  const label = status === "满足" || status === "部分满足" || status === "不满足" ? status : "待核实";
  const tone = label === "满足" ? "ok" : label === "部分满足" ? "partial" : label === "不满足" ? "no" : "pending";
  return <span className={`arena-status-pill ${tone}`}>{label}</span>;
}

export function ArenaWorkbench({ workspace, selection, onSelect, send, readOnly = false, busy }) {
  const candidates = workspace.candidates || [];
  const criteria = [...(workspace.criteria || [])].sort(
    (a, b) => priorityOrder.indexOf(a.priority) - priorityOrder.indexOf(b.priority),
  );
  const openActions = (workspace.actions || []).filter((a) => a.status !== "已完成");
  const otherActions = openActions.filter(
    (a) => !candidates.some((c) => c.id === a.candidateId) || !criteria.some((k) => k.id === a.criterionId),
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
          const selected = selection?.candidateId === c.id && selection?.criterionId === k.id;
          const pending = openActions.some((a) => a.candidateId === c.id && a.criterionId === k.id);
          return (
            <div className="arena-cell-wrap" key={c.id}>
              <CellPreview
                selection={{ candidateId: c.id, criterionId: k.id }}
                buttonProps={{
                  className: `arena-cell ${selected ? "selected" : ""} ${status === "不满足" && k.priority === "必须满足" ? "is-redline" : ""}`,
                  "aria-label": `${c.name}，${k.name}：${getCellSummary(cell)}，${status}`,
                }}
              >
                <span className="arena-cell-summary">{getCellSummary(cell)}</span>
                <span className="cell-meta-inline">
                  <ArenaStatusPill status={status} />
                  {pending && <CircleHelp className="cell-question-mark" size={13} aria-label="有待核实事项" />}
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
                  candidateName={candidates.find((c) => c.id === action.candidateId)?.name}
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
