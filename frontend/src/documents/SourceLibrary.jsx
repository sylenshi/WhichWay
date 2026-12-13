import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { publicSourceUrl } from "../lib/orchestrate.js";
import { cellPreviewPosition } from "../cells/cell-overlay-position.js";

// 来源的一行元信息：类型 · 站点 · 作者 · 日期。
export function sourceMeta(source, url) {
  const date = source.date || (source.retrievedAt ? `检索于 ${source.retrievedAt.slice(0, 10)}` : "");
  return [
    source.kind,
    source.sourceType && source.sourceType !== "未知" && `AI 分类为${source.sourceType}`,
    url?.hostname,
    source.author,
    date,
  ]
    .filter(Boolean)
    .join(" · ");
}

// 参考源和角标只收带公开链接的资料；没有链接的个人记录留在格点详情里。
export function publicSource(source) {
  const url = publicSourceUrl(source?.url);
  const title = source?.title?.trim();
  if (!url || !title) return null;
  return { ...source, title, url: url.href, meta: sourceMeta(source, url) };
}

export function SourceItem({ source, note }) {
  return (
    <li>
      <a className="research-source-link" href={source.url} target="_blank" rel="noopener noreferrer">
        {source.title}
      </a>
      <small>{source.meta}</small>
      {note?.length > 0 && <small className="research-source-note">引用于：{note.join("；")}</small>}
      {source.excerpt && (
        <details>
          <summary>查看原文节选</summary>
          <small>{source.excerpt}</small>
        </details>
      )}
      {source.text?.trim() && (
        <details>
          <summary>查看检索摘要</summary>
          <small>{source.text}</small>
        </details>
      )}
    </li>
  );
}

export function ResearchSources({ sources }) {
  const items = (sources || []).map(publicSource).filter(Boolean);
  if (!items.length) return null;
  return (
    <ul className="research-sources" aria-label="检索来源">
      {items.map((source) => (
        <SourceItem key={source.id} source={source} />
      ))}
    </ul>
  );
}

// 角标旁的小窗：固定在标号旁边，不把摘要嵌进对话把侧栏撑高。
function CitationPopover({ source, anchor, onClose }) {
  const [position, setPosition] = useState(null);
  useEffect(() => {
    const panel = document.getElementById("citation-popover");
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const width = Math.min(280, window.innerWidth - 24);
      const height = Math.min(240, panel?.scrollHeight || 240);
      setPosition(
        cellPreviewPosition(
          { x: rect.left, y: rect.bottom },
          { width, height },
          { width: window.innerWidth, height: window.innerHeight },
        ),
      );
    };
    place();
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    const onPointer = (event) => {
      if (panel?.contains(event.target) || anchor.contains(event.target)) return;
      onClose();
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [anchor, onClose, source.id]);
  return createPortal(
    <div
      id="citation-popover"
      className="citation-popover"
      role="dialog"
      aria-label="引用来源"
      style={position || { visibility: "hidden" }}
    >
      <a className="research-source-link" href={source.url} target="_blank" rel="noopener noreferrer">
        {source.title}
      </a>
      <small>{source.meta}</small>
      {source.excerpt ? <p>原文节选 · {source.excerpt}</p> : source.text?.trim() && <p>{source.text}</p>}
    </div>,
    document.body,
  );
}

// 气泡里的角标：话里实际参考了来源才出现，点开后在标号旁边看摘要和原链接。
export function InlineCitations({ workspace, ids }) {
  const [open, setOpen] = useState(null);
  const stored = workspace.sources || [];
  const cited = (ids || []).map((id) => publicSource(stored.find((source) => source.id === id))).filter(Boolean);
  if (!cited.length) return null;
  return (
    <div className="inline-citations" aria-label="引用来源">
      {cited.map((source, index) => (
        <span className="inline-citation" key={source.id}>
          <button
            type="button"
            className="inline-citation-mark"
            aria-expanded={open?.id === source.id}
            aria-label={`引用 ${index + 1}：${source.title}`}
            onClick={(event) =>
              setOpen(open?.id === source.id ? null : { id: source.id, source, anchor: event.currentTarget })
            }
          >
            [{index + 1}]
          </button>
        </span>
      ))}
      {open && <CitationPopover source={open.source} anchor={open.anchor} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function SourceLibrary({ workspace }) {
  const nameOf = (collection, id) => (workspace[collection] || []).find((item) => item.id === id)?.name || id;
  // 从资料能找回它支撑的判断：列出引用这条来源的格点。
  const citedBy = (sourceId) =>
    Object.entries(workspace.cells || {}).flatMap(([candidateId, row]) =>
      Object.entries(row || {})
        .filter(([, cell]) => (cell?.sourceIds || []).includes(sourceId))
        .map(([criterionId]) => `${nameOf("candidates", candidateId)} · ${nameOf("criteria", criterionId)}`),
    );
  const items = (workspace.sources || []).map(publicSource).filter(Boolean);
  if (!items.length) {
    return <p className="comparison-empty">查公开依据后，检索到的资料会集中放在这里。</p>;
  }
  return (
    <ul className="research-sources source-library" aria-label="参考源">
      {items.map((source) => (
        <SourceItem key={source.id} source={source} note={citedBy(source.id)} />
      ))}
    </ul>
  );
}
