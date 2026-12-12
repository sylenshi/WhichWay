import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Clock3, GitFork, Lightbulb, ListChecks, Target } from "lucide-react";
import { CellPreview, CellPreviewProvider } from "../cells/CellOverlays.jsx";
import { wrapBoardDocument } from "../lib/board-document.js";
import { DecisionVisualization } from "./DecisionVisualization.jsx";
import { InlineCitations } from "../documents/SourceLibrary.jsx";

const statuses = [
  { label: "满足", tone: "ok" },
  { label: "部分满足", tone: "partial" },
  { label: "不满足", tone: "no" },
  { label: "待核实", tone: "pending" },
  { label: "个人取舍", tone: "personal" },
];

function AgentFrame({ document }) {
  const frameRef = useRef(null);
  const [height, setHeight] = useState(360);
  const srcDoc = useMemo(() => wrapBoardDocument(document), [document]);
  useEffect(() => {
    const onMessage = (event) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      if (!event.data || event.data.type !== "whichway-board-height") return;
      const next = Number(event.data.height);
      if (!Number.isFinite(next)) return;
      setHeight(Math.min(1600, Math.max(160, Math.ceil(next))));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [srcDoc]);
  return (
    <iframe
      ref={frameRef}
      className="decision-board-frame"
      title="思路画板"
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      style={{ height }}
    />
  );
}

function tradeoffGroups(workspace, candidateId) {
  const advantages = { label: "优势", tone: "ok", items: [] };
  const disadvantages = { label: "劣势", tone: "no", items: [] };
  for (const criterion of workspace.criteria || []) {
    const cell = workspace.cells?.[candidateId]?.[criterion.id];
    if (cell?.status === "个人取舍") continue;
    const favorable = cell?.status === "满足";
    const item = {
      id: criterion.id,
      label:
        favorable || cell?.status === "不满足"
          ? criterion.name
          : cell?.status === "部分满足"
            ? `${criterion.name}仍有限制`
            : `需确认${criterion.name}`,
      hardLine: criterion.priority === "必须满足",
    };
    (favorable ? advantages : disadvantages).items.push(item);
  }
  return [advantages, disadvantages];
}

function GuidedComparison({ workspace }) {
  const criteria = [...(workspace.criteria || [])].sort(
    (left, right) => Number(right.priority === "必须满足") - Number(left.priority === "必须满足"),
  );
  const candidates = workspace.candidates || [];
  const availableSources = new Set((workspace.sources || []).filter(({ url }) => url).map(({ id }) => id));
  return (
    <div className="guided-comparison">
      {criteria.length > 0 && candidates.length > 0 ? (
        <div className="guided-matrix-scroll" role="region" aria-label="各方案在同一维度上的差异" tabIndex={0}>
          <table className="guided-matrix" style={{ minWidth: 88 + 118 * candidates.length }}>
            <thead>
              <tr>
                <th scope="col">判断因素</th>
                {candidates.map((candidate) => (
                  <th scope="col" key={candidate.id}>
                    {candidate.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {criteria.map((criterion) => (
                <tr key={criterion.id}>
                  <th scope="row">
                    {criterion.name}
                    {criterion.priority === "必须满足" && <small className="guided-redline">底线</small>}
                  </th>
                  {candidates.map((candidate) => {
                    const cell = workspace.cells?.[candidate.id]?.[criterion.id];
                    const status = statuses.find(({ label }) => label === cell?.status) || statuses[3];
                    const note = cell?.summary || cell?.text;
                    const cited = (cell?.sourceIds || []).filter((id) => availableSources.has(id));
                    return (
                      <td key={candidate.id}>
                        <CellPreview
                          selection={{ candidateId: candidate.id, criterionId: criterion.id }}
                          buttonProps={{ className: "guided-cell" }}
                        >
                          <span className="guided-cell-status" data-tone={status.tone}>
                            {status.label}
                          </span>
                          {note && <span>{note}</span>}
                          {cell?.nextCheck && (
                            <span className="guided-cell-check">
                              <b>下一步</b> {cell.nextCheck}
                            </span>
                          )}
                          {cited.length > 0 && <span className="guided-cell-citations">{cited.length} 条公开依据</span>}
                        </CellPreview>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="comparison-empty">确定方案和判断因素后，就能在这里逐项比较。</p>
      )}
    </div>
  );
}

export function DecisionComparison({ workspace, readOnly, busy, onSelect, send }) {
  return (
    <CellPreviewProvider workspace={workspace} readOnly={readOnly} busy={busy} send={send} onDiscuss={onSelect}>
      <GuidedComparison workspace={workspace} />
    </CellPreviewProvider>
  );
}

const diagramIcons = { fork: GitFork, timeline: Clock3, sequence: ListChecks };

function TradeoffDiagram({ board }) {
  const checks = board.checks || [];
  return (
    <div className="tradeoff-diagram" data-layout={board.layout}>
      <div className="tradeoff-diagram-focus">
        <span className="tradeoff-diagram-focus-icon">
          <Target size={18} aria-hidden="true" />
        </span>
        <div>
          <h4>{board.focus.title}</h4>
          {board.focus.detail && <p>{board.focus.detail}</p>}
        </div>
      </div>
      {checks.length > 0 && (
        <div className="tradeoff-diagram-checks">
          <h4>
            <ListChecks size={15} aria-hidden="true" />
            先核实
          </h4>
          <ul>
            {checks.map(({ title, detail }, index) => (
              <li key={index}>
                <strong>{title}</strong>
                {detail && <p>{detail}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="tradeoff-diagram-connector" aria-hidden="true">
        <ArrowDown size={14} />
      </div>
      <ol className="tradeoff-diagram-steps" style={{ "--step-count": board.steps.length }}>
        {board.steps.map(({ when, title, detail }, index) => (
          <li key={index}>
            {when && <span className="tradeoff-diagram-when">{when}</span>}
            <h4>{title}</h4>
            {detail && <p>{detail}</p>}
          </li>
        ))}
      </ol>
      {board.note && (
        <aside className="tradeoff-diagram-note">
          <Lightbulb size={16} aria-hidden="true" />
          <div>
            <h4>{board.note.title}</h4>
            {board.note.detail && <p>{board.note.detail}</p>}
          </div>
        </aside>
      )}
    </div>
  );
}

function TradeoffCanvas({ workspace, board, onRetry }) {
  const candidates = workspace.candidates || [];
  const criteria = workspace.criteria || [];
  const finding = workspace.background?.findings?.[0];
  const Icon = diagramIcons[board?.layout] || GitFork;
  return (
    <section className="tradeoff-canvas" aria-label="方案取舍画布">
      <div className="tradeoff-canvas-heading">
        <span className="tradeoff-canvas-symbol">
          <Icon size={17} aria-hidden="true" />
        </span>
        <h3>{board?.title || "选择分岔"}</h3>
        {onRetry && (
          <button type="button" onClick={onRetry}>
            重新绘制
          </button>
        )}
      </div>
      {board ? (
        <TradeoffDiagram board={board} />
      ) : (
        <div className="tradeoff-map">
          <div className="tradeoff-map-goal">
            <Target size={16} aria-hidden="true" />
            <strong>{workspace.guided && workspace.goal ? workspace.goal : workspace.title}</strong>
          </div>
          {candidates.length > 0 && (
            <>
              <div className="tradeoff-map-join" aria-hidden="true" />
              <div className="tradeoff-map-paths" data-many={candidates.length > 3}>
                {candidates.map((candidate) => {
                  const ranked = criteria
                    .map((criterion) => ({ criterion, cell: workspace.cells?.[candidate.id]?.[criterion.id] }))
                    .filter(({ cell }) => cell?.summary || cell?.text || cell?.nextCheck)
                    .sort((left, right) => {
                      const weight = ({ criterion, cell }) =>
                        (criterion.priority === "必须满足" ? 8 : 0) +
                        (cell.nextCheck ? 4 : 0) +
                        (cell.status === "不满足" ? 2 : 0);
                      return weight(right) - weight(left);
                    });
                  const focus = ranked[0];
                  return (
                    <article className="tradeoff-map-path" key={candidate.id}>
                      <h4>{candidate.name}</h4>
                      {focus ? (
                        <CellPreview
                          selection={{ candidateId: candidate.id, criterionId: focus.criterion.id }}
                          buttonProps={{ className: "tradeoff-map-pin" }}
                        >
                          <span>{focus.criterion.name}</span>
                          <small>{focus.cell.nextCheck || focus.cell.summary || focus.cell.text}</small>
                        </CellPreview>
                      ) : (
                        candidate.role && <p>{candidate.role}</p>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}
          {finding && (
            <div className="tradeoff-map-question">
              <Lightbulb size={17} aria-hidden="true" />
              <span>
                {finding.text} <InlineCitations workspace={workspace} ids={finding.sourceIds} />
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function DecisionBoard({ workspace, readOnly, busy, onSelect, send, canvas, onRetryCanvas }) {
  const [showSaved, setShowSaved] = useState(false);
  const agentBoard = workspace?.board?.supplement && workspace.board.document ? workspace.board : null;
  const criteria = workspace.criteria || [];
  return (
    <CellPreviewProvider workspace={workspace} readOnly={readOnly} busy={busy} send={send} onDiscuss={onSelect}>
      <div className="decision-board">
        {workspace.guided || canvas !== undefined ? (
          <TradeoffCanvas workspace={workspace} board={canvas} onRetry={onRetryCanvas} />
        ) : (
          <DecisionVisualization workspace={workspace} statuses={statuses} />
        )}
        {workspace.guided || canvas !== undefined ? null : criteria.length ? (
          <div className="tradeoff-grid">
            {workspace.candidates.map((candidate) => {
              return (
                <article className="tradeoff-option" key={candidate.id}>
                  <h3>{candidate.name}</h3>
                  {tradeoffGroups(workspace, candidate.id).map((group) => (
                    <div className="tradeoff-group" data-tone={group.tone} key={group.tone}>
                      <h4>{group.label}</h4>
                      {group.items.length ? (
                        <ul>
                          {group.items.map((item) => (
                            <li key={item.id}>
                              <CellPreview
                                selection={{ candidateId: candidate.id, criterionId: item.id }}
                                buttonProps={{ className: "tradeoff-criterion" }}
                              >
                                {item.label}
                                {item.hardLine && <span>底线</span>}
                              </CellPreview>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>暂无记录</p>
                      )}
                    </div>
                  ))}
                </article>
              );
            })}
          </div>
        ) : (
          <p className="comparison-empty">添加对比维度后，这里会列出各方案的优势和劣势。</p>
        )}
        {agentBoard && (
          <details className="saved-board" onToggle={(event) => setShowSaved(event.currentTarget.open)}>
            <summary>已保存的思路画板 · {agentBoard.title}</summary>
            {showSaved && <AgentFrame document={agentBoard.document} />}
          </details>
        )}
      </div>
    </CellPreviewProvider>
  );
}
