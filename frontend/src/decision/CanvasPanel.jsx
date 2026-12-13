import { useEffect, useRef, useState } from "react";
import { Bookmark, Download } from "lucide-react";
import { availableTemplates, templates } from "../../../shared/canvas.mjs";
import { isLiveWorkspace } from "../state/index.js";
import { requestOrchestration, snapshotWorkspace } from "../lib/orchestrate.js";
import { canvasView, evidenceRecords, fallbackCanvas, galleryEntry } from "./canvas-data.js";
import { CanvasDialog, CanvasView } from "./CanvasView.jsx";
import "./canvas.css";

function ExportPreview({ view, close }) {
  const [format, setFormat] = useState("PNG");
  const [status, setStatus] = useState("");
  const preview = useRef(null);
  const download = async () => {
    setStatus("正在生成…");
    try {
      const { exportCanvas } = await import("./canvas-export.js");
      await exportCanvas(preview.current, view.title, format);
      setStatus("文件已生成");
    } catch {
      setStatus("生成失败，请重试或改用 PDF。");
    }
  };
  return (
    <CanvasDialog title="导出预览" close={close}>
      <p className="cv-warning">导出将包含画板和全部引用依据，可能含个人信息及私人资料。请核对后再分享。</p>
      <div className="cv-print-scroll">
        <div ref={preview} className="cv-print" style={{ width: Math.max(900, 140 + view.columns.length * 180) }}>
          <CanvasView view={view} print />
        </div>
      </div>
      <div className="cv-line">
        <select aria-label="文件格式" value={format} onChange={(e) => setFormat(e.target.value)}>
          <option>PNG</option>
          <option>PDF</option>
        </select>
        <span role="status">{status}</span>
        <button className="cv-main" disabled={status === "正在生成…"} onClick={download}>
          确认导出 {format}
        </button>
      </div>
    </CanvasDialog>
  );
}

function Gallery({ entries, send, onViewNode, openExport, writable, nodes }) {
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
              <button key={e.id} onClick={() => setId(e.id)}>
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
          <div className="cv-line">
            <small>来源 · {entry.branchTitle}</small>
            {nodes?.some((n) => n.id === entry.branch) && (
              <button
                onClick={() => {
                  setId(null);
                  onViewNode(entry.branch);
                }}
              >
                查看来源节点
              </button>
            )}
            {writable && (
              <button
                onClick={() => {
                  const title = window.prompt("画板名称", entry.title)?.trim();
                  if (title) send("GALLERY_RENAME", { id, title: title.slice(0, 80) });
                }}
              >
                重命名
              </button>
            )}
            <button onClick={() => openExport(entry)}>导出</button>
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
          <CanvasView view={entry} />
        </CanvasDialog>
      )}
    </details>
  );
}

export function CanvasPanel({
  workspace: w,
  history,
  send,
  busy,
  readOnly,
  onSelect,
  onViewNode,
  selectedNodeId,
  canStore,
}) {
  const [progress, setProgress] = useState("");
  const [notice, setNotice] = useState("");
  const [exportView, setExport] = useState(null);
  const live = isLiveWorkspace(w);
  const writable = live && !history.archived;
  const editable = writable && !readOnly && w.formed;
  const revision = String(w.revision || 0);
  const branch = w.draftBaseId || w.headDecisionId || "";
  const turn = JSON.stringify([w.id, branch, revision]);
  const snapshot = snapshotWorkspace(w);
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
    const timer = setTimeout(
      async () => {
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
                setProgress(stage === "retrying" ? "正在重试画板生成…" : stage === "checking" ? "正在核对依据…" : "正在查证…");
              },
            },
          );
          if (controller.signal.aborted) return;
          if (result.revision !== revision) throw Error("stale canvas");
          const next =
            result.action === "keep"
              ? current
              : result.action === "hide"
                ? { hidden: true, version: 1 }
                : result.canvas;
          send("CANVAS_RESULT", {
            workspaceId: w.id,
            revision,
            branch,
            turn,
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
      },
      450,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [turn, auto, dirty, ready, w.canvasEdit]);
  const save = () => {
    const entry = galleryEntry(w, view, selectedNodeId);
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
              <button onClick={() => setExport(view)}>
                <Download />
                导出
              </button>
            )}
          </div>
          {(progress || notice) && (
            <p className="cv-note" role="status">
              {progress || notice}
            </p>
          )}
          {view && (
            <CanvasView
              view={view}
              interactive={{ workspace: w, readOnly, busy, send, onDiscuss: onSelect }}
            />
          )}
        </>
      )}
      {(writable || !!history.canvasGallery?.length) && (
        <Gallery
          entries={history.canvasGallery || []}
          send={send}
          onViewNode={onViewNode}
          nodes={history.decisionNodes}
          openExport={setExport}
          writable={writable}
        />
      )}
      {exportView && <ExportPreview view={exportView} close={() => setExport(null)} />}
    </section>
  );
}
