import { useEffect, useRef, useState } from "react";
import { Bookmark, Download } from "lucide-react";
import { availableTemplates, templates } from "../../../shared/canvas.mjs";
import { mergeSources } from "../state/live-turn.js";
import { isLiveWorkspace } from "../state/index.js";
import { requestOrchestration, snapshotWorkspace } from "../lib/orchestrate.js";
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

function SnapshotTree({ tree, branch }) {
  if (!tree?.length) return <small>{tree ? "暂无决策节点" : "旧快照未保存演进树"}</small>;
  const children = new Map();
  const ids = new Set(tree.map((node) => node.id));
  for (const node of tree) {
    const parent = ids.has(node.parentId) ? node.parentId : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(node);
  }
  const render = (id) =>
    children.has(id) && (
      <ul>
        {children.get(id).map((node) => (
          <li key={node.id}>
            <div data-unit="" aria-current={node.id === branch ? "step" : undefined}>
              <strong>{node.title}</strong>
              {node.answer && <span>{node.answer}</span>}
              <small>
                {node.draft || (node.confirmedAt ? new Date(node.confirmedAt).toLocaleString("zh-CN") : node.date)}
              </small>
              {node.id === branch && <b>画板来源</b>}
            </div>
            {render(node.id)}
          </li>
        ))}
      </ul>
    );
  return <div className="cv-tree">{render(null)}</div>;
}

export function Snapshot({ view, print = false, editor }) {
  return (
    <div className="cv-sheet" style={{ minWidth: view.columns.length ? 190 + view.columns.length * 152 : 0 }}>
      <header data-unit="">
        {editor || <h2>{view.title}</h2>}
        <small>
          {new Date(view.savedAt).toLocaleString("zh-CN")} · 来源 · {view.branchTitle}
        </small>
        <h3>决策演进树</h3>
      </header>
      <SnapshotTree tree={view.tree} branch={view.branch} />
      <CanvasView view={view} print={print} snapshot />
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

function Gallery({ entries, send, openExport, writable }) {
  const [editing, setEditing] = useState(false);
  const [filter, setFilter] = useState("");
  const [id, setId] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const entry = entries.find((e) => e.id === id);
  const visible = entries.filter((e) => !filter || e.template === filter);
  return (
    <details className="cv-gallery" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>我的画廊 · {entries.length}</summary>
      {expanded && (
        <>
          <select aria-label="画廊类型" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">全部类型</option>
            {Object.entries(templates).map(([key, name]) => (
              <option value={key} key={key}>
                {name}
              </option>
            ))}
          </select>
          {!visible.length && (
            <p>{entries.length ? "没有此类型的画板。" : "保存喜欢的画板，随时回看当时的分析和依据。"}</p>
          )}
          <div className="cv-thumbs">
            {visible.map((e) => (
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
        <CanvasDialog title="画廊快照" close={() => setId(null)}>
          <div className="cv-line cv-actions">
            {writable && !editing && <button onClick={() => setEditing(true)}>重命名</button>}
            <button disabled={editing} onClick={() => openExport(entry)}>
              导出 PDF
            </button>
            {writable && (
              <button
                onClick={() => {
                  if (window.confirm("删除这张画廊快照？原始决策记录将保留。")) {
                    send("GALLERY_DELETE", entry.id);
                    setId(null);
                  }
                }}
              >
                删除
              </button>
            )}
          </div>
          <div className="cv-sheet-scroll">
            <Snapshot
              view={entry}
              editor={editing && <RenameForm entry={entry} send={send} close={() => setEditing(false)} />}
            />
          </div>
        </CanvasDialog>
      )}
    </details>
  );
}

export function CanvasPanel({ workspace: w, history, send, busy, readOnly, onSelect, selectedNodeId, canStore }) {
  const [progress, setProgress] = useState("");
  const [notice, setNotice] = useState("");
  const [exportView, setExport] = useState(null);
  const live = isLiveWorkspace(w);
  const writable = live && !history.archived;
  const editable = writable && !readOnly && w.formed;
  const revision = String(w.revision || 0);
  const branch = w.draftBaseId || w.headDecisionId || "";
  const snapshot = snapshotWorkspace(w);
  const turn = canvasInputKey(snapshot, branch);
  const allowed = availableTemplates(snapshot);
  const current = w.decisionCanvas;
  const canvas = current?.hidden ? null : current || fallbackCanvas(w);
  const view = canvasView(w, canvas);
  const ready = editable && !busy && !!allowed.length;
  const latest = useRef(null);
  latest.current = { snapshot, w, send, current, branch, revision };
  const auto = w.canvasAnalyzedTurn !== turn;
  const dirty = !!w.canvasDirty || !!(current?.template && current.version !== 2 && snapshot.sources?.length);
  useEffect(() => {
    if (!ready || (!auto && !dirty)) {
      setProgress("");
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const { snapshot, w, send, current, branch, revision } = latest.current;
      setProgress("正在分析…");
      setNotice("");
      try {
        const result = await requestOrchestration(
          {
            revision,
            workspace: snapshot,
            trigger: {
              type: "decision-canvas",
              turn,
              previous: current?.template,
              priorTitle: current?.title,
              refresh: dirty,
              auto,
              records: evidenceRecords(w, snapshot),
            },
          },
          controller.signal,
          {
            onProgress: (stage) => {
              if (controller.signal.aborted) return;
              setProgress(
                stage === "retrying" ? "正在重试画板生成…" : stage === "checking" ? "正在核对依据…" : "正在查证…",
              );
            },
          },
        );
        if (controller.signal.aborted) return;
        if (result.revision !== revision) throw Error("stale canvas");
        const next =
          result.action === "keep" ? current : result.action === "hide" ? { hidden: true, version: 1 } : result.canvas;
        send("CANVAS_RESULT", {
          workspaceId: w.id,
          revision,
          branch,
          turn: result.sources?.length
            ? canvasInputKey(snapshotWorkspace(mergeSources(w, result.sources)), branch)
            : turn,
          edit: w.canvasEdit,
          canvas: next,
          sources: result.sources,
        });
      } catch {
        if (!controller.signal.aborted) setNotice("画板更新失败，下轮将自动重试。");
      } finally {
        if (!controller.signal.aborted) {
          setProgress("");
        }
      }
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [turn, revision, auto, dirty, ready, w.canvasEdit]);
  const save = () => {
    const entry = galleryEntry(history, view, selectedNodeId);
    if (!canStore(entry)) {
      setNotice("存储空间不足，请先导出并清理旧快照。");
      return;
    }
    send("GALLERY_ADD", entry);
    setNotice("已保存到我的画廊");
  };
  if (!view && !progress && !notice && !history.canvasGallery?.length) return null;
  return (
    <section className="cv-panel" aria-label="智能辅助画板">
      {(view || progress || notice) && (
        <>
          <div className="cv-line">
            <strong>智能辅助画板</strong>
            {view && writable && (
              <button disabled={!!progress || (!view.rows.length && !view.items.length)} onClick={save}>
                <Bookmark />
                保存
              </button>
            )}
            {view && (
              <button onClick={() => setExport(galleryEntry(history, view, selectedNodeId))}>
                <Download />
                导出 PDF
              </button>
            )}
          </div>
          {(progress || notice) && (
            <p className="cv-note" role="status">
              {progress || notice}
            </p>
          )}
          {view && <CanvasView view={view} interactive={{ workspace: w, readOnly, busy, send, onDiscuss: onSelect }} />}
        </>
      )}
      {(writable || !!history.canvasGallery?.length) && (
        <Gallery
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
