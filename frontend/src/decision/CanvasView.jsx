import { useState } from "react";
import { CellPreview, CellPreviewProvider } from "../cells/CellOverlays.jsx";
import { sourceMeta } from "../documents/SourceLibrary.jsx";
import { publicSourceUrl } from "../lib/orchestrate.js";
import { templates } from "../../../shared/canvas.mjs";

function sourceLabel(s, index) {
  if (s.url) return "[" + (index + 1) + "]";
  return (s.id.startsWith("document:") ? "个人资料" : "你提供的") + " [" + (index + 1) + "]";
}

function Evidence({ source: s, index, claims, print }) {
  const url = publicSourceUrl(s.url);
  const labels = claims.filter((i) => i.refs.includes(s.id)).map((i) => i.label);
  return (
    <article className="cv-proof" data-unit="">
      <strong>
        {sourceLabel(s, index)} {s.title}
      </strong>
      {url && <small>{sourceMeta(s, url)}</small>}
      <small>引用于 {labels.join("、")}</small>
      {s.excerpt && <blockquote>原文节选 · {s.excerpt}</blockquote>}
      {s.text && (
        <p>
          {url ? "检索摘要 · " : ""}
          {s.text}
        </p>
      )}
      {url && (
        <a href={url.href} target="_blank" rel="noreferrer">
          {print ? url.href : "打开原文 ↗"}
        </a>
      )}
    </article>
  );
}

function Claim({ item, view, onSource, print, matrix }) {
  const pending = item.basis === "pending";
  return (
    <>
      {!matrix && <strong>{item.label}</strong>}
      {item.text && <p>{matrix && !print && item.text.length > 98 ? item.text.slice(0, 96) + "…" : item.text}</p>}
      <div className="cv-refs">
        {pending && item.status !== "待核实" && <span>{matrix ? "依据待核实" : "待核实"}</span>}
        {item.basis === "inference" && <span>AI 推断</span>}
        {item.refs.map((id) => {
          const i = view.sources.findIndex((s) => s.id === id);
          const s = view.sources[i];
          if (!s) return null;
          const label = sourceLabel(s, i);
          return print ? (
            <b key={id}>{label}</b>
          ) : (
            <button
              type="button"
              key={id}
              aria-label={"查看依据 " + s.title}
              title={s.title + "\n" + (s.excerpt || s.text || "").slice(0, 130)}
              onClick={() => onSource(i)}
            >
              {label}
            </button>
          );
        })}
      </div>
      {item.check && <small>核实 · {item.check}</small>}
    </>
  );
}

export function CanvasView({ view, interactive, print = false, thumbnail = false }) {
  const [focus, setFocus] = useState(null);
  const { template, rows, columns, items, sources } = view;
  const claims = [...rows.flatMap((r) => r.cells), ...items];
  const props = { view, onSource: setFocus, print: print || thumbnail };
  const card = (item, i) => (
    <article data-unit="" key={i} className="cv-point" data-kind={item.basis}>
      {["fork", "risks", "factors"].includes(template) && (
        <small className="cv-index">
          {{ fork: "路径", risks: "核实项", factors: "因素" }[template]} {i + 1}
        </small>
      )}
      <Claim {...props} item={item} />
    </article>
  );
  const matrix = !!columns.length && (
    <div className="cv-scroll">
      <table style={{ minWidth: 132 + columns.length * 152 }}>
        <thead>
          <tr>
            <th>判断因素</th>
            {columns.map((c) => (
              <th scope="col" key={c.id}>
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} data-unit="">
              <th>
                {r.label}
                {r.floor && <small>底线</small>}
              </th>
              {r.cells.map((item, i) => (
                <td key={i}>
                  {interactive ? (
                    <CellPreview
                      selection={item.selection}
                      buttonProps={{ className: "cv-status", "data-status": item.status }}
                    >
                      {item.status} ↗
                    </CellPreview>
                  ) : (
                    <strong className="cv-status" data-status={item.status}>
                      {item.status}
                    </strong>
                  )}
                  <Claim {...props} item={item} matrix />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>暂无可对比的维度。</p>}
    </div>
  );
  const groups = template === "tradeoff" ? ["获得", "放弃", "待核实"] : [];
  const selected = focus === "all" ? sources : focus != null && sources[focus] ? [sources[focus]] : [];
  return (
    <div className="cv-view" data-template={template}>
      <header data-unit="">
        {view.title !== templates[template] && <small>{templates[template]}</small>}
        <h3>{view.title}</h3>
        {view.fallback && <small>展示已有检索依据，尚未生成新的分析。</small>}
      </header>
      {interactive ? <CellPreviewProvider {...interactive}>{matrix}</CellPreviewProvider> : matrix}
      {!!columns.length && !!items.length && <h4 className="cv-findings">补充查证 · 格点判断保持不变</h4>}
      {groups.length ? (
        <div className="cv-points">
          {groups.map((g) => {
            const list = items.filter((i) => (i.basis === "pending" ? "待核实" : i.group) === g);
            return list.length ? (
              <section key={g}>
                <h4>{g}</h4>
                {list.map(card)}
              </section>
            ) : null;
          })}
        </div>
      ) : (
        <div className="cv-points">{items.map(card)}</div>
      )}
      <footer data-unit="">
        <span>
          {view.retrieved != null && <>检索获得 {view.retrieved} 条 · </>}
          画板查阅 {view.consulted} 条 · 实际引用 {sources.filter((s) => s.url).length} 条 · {view.pending} 项待核实
        </span>
        {!!sources.length && !print && !thumbnail && (
          <button type="button" onClick={() => setFocus("all")}>
            查看依据 ({sources.length})
          </button>
        )}
      </footer>
      {print &&
        sources.map((source, i) => <Evidence key={source.id} index={i} source={source} claims={claims} print />)}
      {!print && !!selected.length && (
        <EvidenceDialog close={() => setFocus(null)}>
          {selected.map((s) => (
            <Evidence source={s} index={sources.indexOf(s)} key={s.id} claims={claims} />
          ))}
        </EvidenceDialog>
      )}
    </div>
  );
}

function EvidenceDialog({ children, close }) {
  return (
    <CanvasDialog title="判断依据" close={close}>
      {children}
    </CanvasDialog>
  );
}

export function CanvasDialog({ title, close, children }) {
  return (
    <dialog
      className="cv-dialog"
      aria-label={title}
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="cv-line">
        <strong>{title}</strong>
        <button type="button" onClick={close}>
          关闭 ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
