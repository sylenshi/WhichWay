import { useState, useRef, useLayoutEffect, useId } from "react";
import { CellPreview, CellPreviewProvider } from "../cells/CellOverlays.jsx";
import { sourceMeta } from "../documents/SourceLibrary.jsx";
import { publicSourceUrl } from "../lib/orchestrate.js";
import { templates } from "../../../shared/canvas.mjs";

function useCitation() {
  const [active, setActive] = useState(null);
  const timer = useRef(null);
  const id = useId();
  const hold = () => clearTimeout(timer.current);
  const leave = () => {
    hold();
    timer.current = setTimeout(() => setActive(null), 180);
  };
  useLayoutEffect(() => () => clearTimeout(timer.current), []);
  function trigger(source, index) {
    const open = (event) => {
      hold();
      setActive({ anchor: event.currentTarget, source, index });
    };
    return {
      onPointerEnter: (e) => {
        if (e.pointerType !== "touch") open(e);
      },
      onPointerLeave: (e) => {
        if (e.pointerType !== "touch") leave();
      },
      onFocus: open,
      onBlur: leave,
      onClick: open,
      "aria-controls": active?.source === source ? id : undefined,
    };
  }
  return { active, trigger, hold, leave, id, setActive };
}

function CitationCard({ citation }) {
  const {
    active: { anchor, source, index },
    id,
    hold,
    leave,
    setActive,
  } = citation;
  const ref = useRef(null);
  useLayoutEffect(() => {
    const card = ref.current;
    if (card.showPopover && !card.matches(":popover-open")) card.showPopover();
    const rect = anchor.getBoundingClientRect();
    const left = Math.min(window.innerWidth - card.offsetWidth - 10, rect.left);
    const below = rect.bottom + 6;
    card.style.maxHeight = "";
    const above = rect.top - 16;
    const room = window.innerHeight - below - 10;
    const useBelow = card.offsetHeight <= room || room >= above;
    card.style.maxHeight = Math.max(80, useBelow ? room : above) + "px";
    const top = useBelow ? below : rect.top - card.offsetHeight - 6;
    card.style.left = Math.max(10, left) + "px";
    card.style.top = Math.max(10, top) + "px";
    const close = () => setActive(null);
    const outside = (event) => {
      if (!card.contains(event.target) && !anchor.contains(event.target)) close();
    };
    const key = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
      if (event.key === "Tab" && event.shiftKey && card.contains(event.target)) {
        event.preventDefault();
        anchor.focus();
      }
      if (event.key === "Tab" && !event.shiftKey && event.target === anchor) {
        event.preventDefault();
        card.querySelector("a")?.focus();
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", outside, true);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", outside, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
    };
  }, [anchor, setActive]);
  const url = publicSourceUrl(source.url);
  return (
    <aside
      id={id}
      ref={ref}
      popover="manual"
      className="cv-citation"
      aria-label="引用来源"
      onPointerEnter={hold}
      onPointerLeave={leave}
      onFocus={hold}
      onBlur={leave}
    >
      <strong>
        [{index + 1}] {source.title}
      </strong>
      <small>{sourceMeta(source, url)}</small>
      <p>{(source.excerpt || source.text || "").slice(0, 240)}</p>
      <a href={url.href} target="_blank" rel="noreferrer">
        打开原文 ↗
      </a>
    </aside>
  );
}

function Evidence({ source: s, index, claims, print }) {
  const url = publicSourceUrl(s.url);
  const labels = claims.filter((i) => i.refs.includes(s.id)).map((i) => i.label);
  return (
    <article className="cv-proof" data-unit="">
      <strong>
        [{index + 1}] {s.title}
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

function Claim({ item, view, citation, print, matrix, truncate }) {
  const pending = item.basis === "pending";
  return (
    <>
      {!matrix && <strong>{item.label}</strong>}
      {item.text && <p>{matrix && truncate && item.text.length > 98 ? item.text.slice(0, 96) + "…" : item.text}</p>}
      <div className="cv-refs">
        {pending && item.status !== "待核实" && <span>{matrix ? "依据待核实" : "待核实"}</span>}
        {item.basis === "inference" && <span>AI 推断</span>}
        {item.refs.map((id) => {
          const i = view.sources.findIndex((s) => s.id === id);
          const s = view.sources[i];
          if (!s) return null;
          const label = "[" + (i + 1) + "]";
          return print ? (
            <b key={id}>{label}</b>
          ) : (
            <button type="button" key={id} aria-label={"查看依据 " + s.title} {...citation.trigger(s, i)}>
              {label}
            </button>
          );
        })}
      </div>
      {item.check && <small>核实 · {item.check}</small>}
    </>
  );
}

export function CanvasView({ view, interactive, print = false, thumbnail = false, snapshot = false }) {
  const [showAll, setShowAll] = useState(false);
  const citation = useCitation();
  const { template, rows, columns, items, sources } = view;
  const claims = [...rows.flatMap((r) => r.cells), ...items];
  const props = { view, citation, truncate: !!interactive, print: print || thumbnail };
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
  return (
    <div className="cv-view" data-template={template}>
      <header data-unit="">
        {!snapshot && view.title !== templates[template] && <small>{templates[template]}</small>}
        <h3>{snapshot ? templates[template] : view.title}</h3>
        {view.fallback && <small>展示已有检索依据，尚未生成新的分析。</small>}
      </header>
      {interactive ? <CellPreviewProvider {...interactive}>{matrix}</CellPreviewProvider> : matrix}
      {template === "matrix" ? null : groups.length ? (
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
          画板查阅 {view.consulted} 条 · 实际引用 {sources.length} 条 · {view.pending} 项待核实
        </span>
        {!!sources.length && !print && !thumbnail && (
          <button type="button" onClick={() => setShowAll(true)}>
            查看引用 ({sources.length})
          </button>
        )}
      </footer>
      {print && !!sources.length && (
        <>
          <h3>引用来源</h3>
          {sources.map((source, i) => (
            <Evidence key={source.id} index={i} source={source} claims={claims} print />
          ))}
        </>
      )}
      {citation.active && sources[citation.active.index] === citation.active.source && (
        <CitationCard citation={citation} />
      )}
      {showAll && (
        <CanvasDialog title="引用来源" close={() => setShowAll(false)}>
          {sources.map((source, i) => (
            <Evidence key={source.id} index={i} source={source} claims={claims} />
          ))}
        </CanvasDialog>
      )}
    </div>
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
