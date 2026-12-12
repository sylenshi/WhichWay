import { useId, useState } from "react";
import { FileText } from "lucide-react";
import { CellPreview } from "../cells/CellOverlays.jsx";

function cellAt(workspace, candidateId, criterionId) {
  if (!Object.hasOwn(workspace.cells || {}, candidateId)) return null;
  const row = workspace.cells[candidateId];
  return Object.hasOwn(row || {}, criterionId) ? row[criterionId] : null;
}

function ComparisonChart({ widget, workspace, criteria, statuses }) {
  const [selectedId, setSelectedId] = useState(criteria[0].id);
  const rowsId = useId();
  const criterion = criteria.find(({ id }) => id === selectedId) || criteria[0];
  const canSwitch = widget.mode === "interactive" && criteria.length > 1;
  return (
    <>
      {canSwitch ? (
        <div className="widget-dimensions" role="group" aria-label="切换对照维度">
          {criteria.map(({ id, name, priority }) => (
            <button
              type="button"
              key={id}
              aria-controls={rowsId}
              aria-pressed={id === criterion.id}
              onClick={() => setSelectedId(id)}
            >
              {name}
              {priority === "必须满足" && <span>底线</span>}
            </button>
          ))}
        </div>
      ) : (
        <div className="widget-dimension">
          {criterion.name}
          {criterion.priority === "必须满足" && <span>底线</span>}
        </div>
      )}
      <ul className="widget-candidates" id={rowsId}>
        {workspace.candidates.map(({ id, name }) => {
          const cell = cellAt(workspace, id, criterion.id);
          const status = statuses.find(({ label }) => label === cell?.status) || statuses[3];
          const content = (
            <>
              <span className="widget-candidate-name">{name}</span>
              <span className="widget-candidate-status">
                {status.label}
                {cell && <FileText size={13} aria-label="查看引用详情" />}
              </span>
              {cell?.summary && <span className="widget-candidate-summary">{cell.summary}</span>}
            </>
          );
          return (
            <li key={id} data-tone={status.tone}>
              {cell ? (
                <CellPreview
                  selection={{ candidateId: id, criterionId: criterion.id }}
                  buttonProps={{ className: "widget-candidate" }}
                >
                  {content}
                </CellPreview>
              ) : (
                <div className="widget-candidate">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function DecisionDiagram({ steps, workspace }) {
  return (
    <ol className="widget-steps">
      {steps.map(({ label, note, reference }, index) => {
        const linked =
          reference &&
          workspace.candidates.some(({ id }) => id === reference.candidateId) &&
          workspace.criteria.some(({ id }) => id === reference.criterionId) &&
          cellAt(workspace, reference.candidateId, reference.criterionId);
        return (
          <li key={index}>
            <span className="widget-step-dot" aria-hidden="true" />
            {linked ? (
              <CellPreview selection={reference} buttonProps={{ className: "widget-step-reference" }}>
                {label} <FileText size={13} aria-label="查看引用详情" />
              </CellPreview>
            ) : (
              <strong>{label}</strong>
            )}
            {note && <p>{note}</p>}
          </li>
        );
      })}
    </ol>
  );
}

export function DecisionVisualization({ workspace, statuses }) {
  const titleId = useId();
  const widget = workspace.visualization;
  if (!widget?.title) return null;

  let content;
  if (widget.module === "chart" && Array.isArray(widget.criterionIds) && workspace.candidates.length >= 2) {
    const criteria = widget.criterionIds.map((id) => workspace.criteria.find((item) => item.id === id)).filter(Boolean);
    if (!criteria.length) return null;
    content = <ComparisonChart widget={widget} workspace={workspace} criteria={criteria} statuses={statuses} />;
  } else if (widget.module === "diagram" && Array.isArray(widget.steps) && widget.steps.length >= 2) {
    content = <DecisionDiagram steps={widget.steps} workspace={workspace} />;
  } else {
    return null;
  }
  return (
    <section className="comparison-widget" aria-labelledby={titleId}>
      <h3 id={titleId}>{widget.title}</h3>
      {widget.reason && <p className="widget-reason">{widget.reason}</p>}
      {content}
    </section>
  );
}
