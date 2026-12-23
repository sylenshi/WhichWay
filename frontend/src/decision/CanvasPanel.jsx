import { hasInterruptedCard } from "../lib/card-recovery.js";
import { useEffect, useRef, useState } from "react";
import { Bookmark, Check, Download, Flag, Pencil, Ellipsis, X, Trash2 } from "lucide-react";
import { DecisionTimeline } from "./BranchGraph.jsx";
import { availableTemplates, templates } from "./canvas-templates.js";
import { mergeSources } from "../state/live-turn.js";
import { isLiveWorkspace } from "../state/index.js";
import { snapshotWorkspace } from "../lib/orchestrate.js";
import { canvasJob } from "./canvas-job.js";
import {
  canvasInputKey,
  canvasView,
  evidenceRecords,
  fallbackCanvas,
  galleryEntry,
  publicCanvas,
} from "./canvas-data.js";
import { CanvasDialog, CanvasView } from "./CanvasView.jsx";
import { printCanvas } from "./canvas-export.js";
import "./canvas.css";

function ExportPreview({ view, close }) {
  const [status, setStatus] = useState("");
  const preview = useRef(null);
  const frame = useRef(null);
  const print = () => {
    setStatus("");
    try {
      printCanvas(frame.current, preview.current, view.title);
    } catch {
      setStatus("未能打开打印窗口，请检查浏览器打印设置后重试。");
    }
  };
  return (
    <CanvasDialog title="导出预览" close={close}>
      <p className="cv-warning">在浏览器打印窗口中选择「另存为 PDF」。快照可能含个人信息，请核对后再分享。</p>
      <div className="cv-print-scroll">
        <div ref={preview} className="cv-print">
          <Snapshot view={view} print />
        </div>
      </div>
      <iframe ref={frame} title="画板打印文档" className="cv-print-frame" aria-hidden="true" tabIndex={-1} />
      <div className="cv-line">
        <span role="status">{status}</span>
        <button className="cv-main" onClick={print}>
          打印 / 另存为 PDF
        </button>
      </div>
    </CanvasDialog>
  );
}

function SnapshotTree({ view, print }) {
  if (!view.tree?.length) return <small>{view.tree ? "暂无决策节点" : "旧快照未保存演进树"}</small>;
  const nodes = view.tree.map((node) => ({
    ...node,
    isDraft: Boolean(node.draft),
    isActiveDraft: node.draft === "进行中",
    isStashedDraft: node.draft === "待继续",
  }));
  return (
    <section className="cv-timeline" aria-label="决策演进树">
      <DecisionTimeline rawNodes={nodes} focusedNodeId={view.branch} print={print} />
    </section>
  );
}

export function Snapshot({ view, print = false, editor, rename, actions }) {
  const hasSource = view.tree?.some((node) => node.id === view.branch);
  return (
    <div className="cv-sheet">
      <header data-unit="">
        <div className="cv-identity">
          {editor || (
            <div className="cv-title">
              <h2>{view.title}</h2>
              {rename}
            </div>
          )}
          <small>
            {new Date(view.savedAt).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" })} 保存
            {!hasSource && view.branchTitle && " · 来源 · " + view.branchTitle}
          </small>
        </div>
        {actions}
      </header>
      <SnapshotTree view={view} print={print} />
      <div className="cv-sheet-scroll">
        <div style={{ minWidth: !print && view.columns.length ? 190 + view.columns.length * 152 : 0 }}>
          <CanvasView view={view} print={print} snapshot />
        </div>
      </div>
    </div>
  );
}

function SnapshotActions({ entry, writable, editing, send, close, openExport }) {
  const menu = useRef(null);
  return (
    <div className="cv-tools">
      {!editing && (
        <>
          <button className="cv-main" aria-label="导出 PDF" onClick={() => openExport(entry)}>
            <Download />
            <span>导出 PDF</span>
          </button>
          {writable && (
            <details
              ref={menu}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && event.currentTarget.open) {
                  event.preventDefault();
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector("summary").focus();
                }
              }}
            >
              <summary aria-label="更多操作" title="更多操作">
                <Ellipsis size={18} />
              </summary>
              <button
                className="cv-delete"
                onClick={() => {
                  menu.current.open = false;
                  if (window.confirm("删除这张画廊快照？原始决策记录将保留。")) {
                    send("GALLERY_DELETE", entry.id);
                    close();
                  }
                }}
              >
                <Trash2 />
                删除快照
              </button>
            </details>
          )}
        </>
      )}
      <button className="cv-icon cv-close" aria-label="关闭" title="关闭" onClick={close}>
        <X />
      </button>
    </div>
  );
}

function RenameForm({ entry, send, close }) {
  const [name, setName] = useState(entry.title);
  return (
    <form
      className="cv-rename"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        send("GALLERY_RENAME", { id: entry.id, title: name.trim() });
        close();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <input
        aria-label="画板名称"
        autoFocus
        onFocus={(e) => e.target.select()}
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button className="cv-main" disabled={!name.trim()} type="submit">
        保存名称
      </button>
      <button type="button" onClick={close}>
        取消
      </button>
    </form>
  );
}

function Gallery({ entries, send, openExport, writable, initiallyOpen }) {
  const [editing, setEditing] = useState(false);
  const [id, setId] = useState(null);
  const [expanded, setExpanded] = useState(initiallyOpen);
  const entry = entries.find((e) => e.id === id);
  return (
    <details className="cv-gallery" open={expanded} onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>我的画廊 · {entries.length}</summary>
      {expanded && (
        <>
          {!entries.length && <p>保存喜欢的画板，随时回看当时的分析和依据。</p>}
          <div className="cv-thumbs">
            {entries.map((e) => (
              <button
                key={e.id}
                onClick={() => {
                  setEditing(false);
                  setId(e.id);
                }}
              >
                <div className="cv-mini" inert aria-hidden="true">
                  <CanvasView view={e} thumbnail />
                </div>
                <strong>{e.title}</strong>
                <small>
                  {templates[e.template]} · {new Date(e.savedAt).toLocaleString("zh-CN")}
                </small>
              </button>
            ))}
          </div>
        </>
      )}
      {entry && (
        <CanvasDialog title={entry.title} customHeader close={() => setId(null)}>
          <Snapshot
            view={entry}
            editor={editing && <RenameForm entry={entry} send={send} close={() => setEditing(false)} />}
            rename={
              writable && (
                <button className="cv-icon" aria-label="重命名" title="重命名" onClick={() => setEditing(true)}>
                  <Pencil />
                </button>
              )
            }
            actions={
              <SnapshotActions
                entry={entry}
                writable={writable}
                editing={editing}
                send={send}
                close={() => setId(null)}
                openExport={openExport}
              />
            }
          />
        </CanvasDialog>
      )}
    </details>
  );
}

const stages = { analyzing: "分析决策", searching: "检索资料", generating: "生成画板", checking: "核对引用" };

export function advanceCanvas(progress, stage) {
  if (stage === "prepared") return { ...progress, waiting: true, retry: false };
  if (stage === "researching" || stage === "research-filtering") stage = "searching";
  if (stage === "retrying") {
    return { ...progress, stage: progress.stage === "checking" ? "generating" : progress.stage, retry: true };
  }
  if (!Object.hasOwn(stages, stage)) return progress;
  return { stage, searched: progress.searched || stage === "searching" };
}

export function CanvasProgress({ progress }) {
  const { stage, searched, retry, done } = progress;
  const keys = Object.keys(stages);
  const index = keys.indexOf(stage);
  const label = done || (retry ? "重试中" : progress.waiting ? "等待决策卡" : stages[stage]);
  return (
    <div className="cv-progress" data-finished={done ? "true" : undefined} role="status" aria-label={label} title={label}>
      {keys.map((key, i) => {
        const skipped = (done && i > index) || (key === "searching" && !searched && (done || index > i));
        const active = !done && i === index;
        const complete = !skipped && (done || i < index);
        const description = stages[key] + (skipped ? "（已跳过）" : complete ? "（已完成）" : "");
        return (
          <span key={key} title={description} className={skipped ? "is-skipped" : complete ? "is-done" : active ? "is-active" : ""}
            aria-current={active ? "step" : undefined}>
            <i>{complete && <Check size={10} strokeWidth={3} />}</i>
            <span>{active ? label : stages[key]}</span>
          </span>
        );
      })}
      {done && (
        <span className="is-done cv-result" aria-current="step" title={done}>
          <i><Flag size={11} fill="currentColor" aria-hidden="true" /></i>
          <span>{done}</span>
        </span>
      )}
    </div>
  );
}

export function CanvasPanel({ workspace: w, history, send, busy, cardTurn, readOnly, onSelect, selectedNodeId, canStore }) {
  const [running, setProgress] = useState(null);
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [saved]);
  const [exportView, setExport] = useState(null);
  const live = isLiveWorkspace(w);
  const writable = live && !history.archived && !history.adminPreview;
  const editable = writable && !readOnly && w.formed;
  const revision = String(w.revision || 0);
  const branch = w.draftBaseId || w.headDecisionId || "";
  const snapshot = snapshotWorkspace(w);
  const turn = canvasInputKey(snapshot, branch);
  const allowed = availableTemplates(snapshot);
  const current = w.decisionCanvas;
  const initializing = editable && w.initialPanelPending;
  const initialProgress = initializing && cardTurn?.status === "pending" &&
    (cardTurn.stages || []).reduce((state, event) => advanceCanvas(state, event.stage), { stage: "analyzing" });
  const progress = initialProgress || running || (!notice && current?.progress?.done && current.progress);
  const canvas = initializing || current?.hidden ? null : current || fallbackCanvas(w);
  const view = canvasView(w, canvas);
  const eligible = editable && !initializing && !!allowed.length;
  const preparing = busy && cardTurn?.status === "pending" &&
    ["ANSWER_CHOICE", "ANSWER_CLOZE_STEP", "ANSWER_QUESTION_BATCH", "MAKE_DECISION"].includes(cardTurn.type);
  const failed = cardTurn?.status === "failed" || (!busy && hasInterruptedCard(w));
  const pending = useRef(null);
  useEffect(() => () => pending.current?.job.abort(), []);
  const latest = useRef(null);
  latest.current = { snapshot, w, send, current, branch, revision };
  const auto = w.canvasAnalyzedTurn !== turn;
  const dirty = !!w.canvasDirty || !!(current?.template && current.version !== 2 && snapshot.sources?.length);
  useEffect(() => {
    const previous = pending.current;
    pending.current = null;
    if (!eligible || failed || (busy && !preparing) || (!auto && !dirty)) {
      previous?.job.abort();
      setProgress(null);
      return;
    }
    const { snapshot, w, current } = latest.current;
    const body = {
      revision,
      workspace: snapshot,
      trigger: {
        type: "decision-canvas", turn, previous: current?.template, priorTitle: current?.title,
        refresh: dirty, auto, records: evidenceRecords(w, snapshot),
      },
    };
    const sameRound = previous && previous.revision === revision && previous.branch === branch &&
      previous.id === w.id && previous.memory === JSON.stringify(snapshot.memoryContext) && previous.goal === snapshot.goal && !previous.job.signal.aborted;
    if (sameRound && preparing) {
      pending.current = previous;
      return;
    }
    const reuse = sameRound && !preparing;
    if (!reuse) previous?.job.abort();
    const task = reuse ? previous : {
      id: w.id, revision, branch, memory: JSON.stringify(snapshot.memoryContext), goal: snapshot.goal, status: { stage: "analyzing" },
      job: canvasJob((stage) => {
        task.status = advanceCanvas(task.status, stage);
        setProgress(task.status);
      }),
    };
    const { job } = task;
    if (preparing) {
      pending.current = task;
      setProgress(task.status);
      setNotice("");
      job.prepare(body);
      return;
    }
    const timer = setTimeout(async () => {
      const { send } = latest.current;
      setProgress(task.status);
      setNotice("");
      try {
        const result = await job.finish(body, w);
        if (job.signal.aborted) return;
        if (result.revision !== revision) throw Error("stale canvas");
        const next =
          result.action === "keep" ? current : result.action === "hide" ? { hidden: true, version: 1 } : result.canvas;
        const done = result.action === "keep" ? "保留原画板" : next?.fallback ? "已复用依据" : "已更新";
        send("CANVAS_RESULT", {
          workspaceId: w.id,
          revision,
          branch,
          turn: result.sources?.length
            ? canvasInputKey(snapshotWorkspace(mergeSources(w, result.sources)), branch)
            : turn,
          edit: w.canvasEdit,
          canvas: next && !next.hidden ? { ...next, progress: { ...task.status, done } } : next,
          sources: result.sources,
        });
        setProgress(null);
      } catch {
        if (!job.signal.aborted) {
          setProgress(null);
          setNotice("画板更新失败，下轮将自动重试。");
        }
      }
    }, reuse ? 0 : 450);
    return () => {
      clearTimeout(timer);
      job.abort();
    };
  }, [turn, revision, branch, auto, dirty, eligible, busy, preparing, failed, w.canvasEdit]);
  const save = () => {
    const entry = galleryEntry(history, view, selectedNodeId);
    if (!canStore(entry)) {
      setNotice("存储空间不足，请先导出并清理旧快照。");
      return;
    }
    send("GALLERY_ADD", entry);
    setSaved(true);
    setNotice("");
  };
  if (!view && !progress && !notice && !history.canvasGallery?.length) return null;
  return (
    <section className="cv-panel" aria-label="智能辅助画板">
      {(view || progress || notice) && (
        <>
          <div className="cv-line cv-heading">
            <strong>智能辅助画板</strong>
            <div className="cv-status-slot">
              {progress ? <CanvasProgress progress={progress} /> :
                notice && <span className="cv-note" role="status" title={notice}>{notice}</span>}
            </div>
            {view && writable && (
              <button aria-label="保存" disabled={(!!progress && !progress.done) || (!view.rows.length && !view.items.length)} onClick={save}>
                {saved ? <Check /> : <Bookmark />}<span>{saved ? "已保存" : "保存"}</span>
              </button>
            )}
            {view && (
              <button aria-label="导出 PDF" onClick={() => setExport(galleryEntry(history, view, selectedNodeId))}>
                <Download /><span>导出 PDF</span>
              </button>
            )}
          </div>
          {view && <CanvasView view={view} interactive={{ workspace: w, readOnly, busy, send, onDiscuss: onSelect }} />}
        </>
      )}
      {(writable || !!history.canvasGallery?.length) && (
        <Gallery
          initiallyOpen={!!history.showcase}
          entries={(history.canvasGallery || []).map(publicCanvas)}
          send={send}
          openExport={setExport}
          writable={writable}
        />
      )}
      {exportView && <ExportPreview view={exportView} close={() => setExport(null)} />}
    </section>
  );
}
