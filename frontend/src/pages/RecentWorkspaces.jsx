import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Tooltip } from "@heroui/react";
import { Archive, ChevronsDown, ClipboardList, Loader, Pencil } from "lucide-react";
import { formatRecentTime, sortRecentWorkspaces, workspaceActivityTime } from "../lib/recent-workspaces.js";
import "./recent-workspaces.css";

function WorkspaceActionDialog({ action, onCancel, onConfirm }) {
  const ref = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  const archiving = action.operation === "archive";
  const [title, setTitle] = useState(action.title ?? "");

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector("input")?.select();

    const position = () => {
      const rect = action.anchor?.getBoundingClientRect();
      if (!rect) return;
      const left = rect.right + 8;
      const canAnchor = rect.width > 0 && left + dialog.offsetWidth + 8 <= window.innerWidth;
      dialog.style.left = canAnchor ? left + "px" : "";
      const centeredTop = rect.top + (rect.height - dialog.offsetHeight) / 2;
      const maxTop = window.innerHeight - dialog.offsetHeight - 8;
      dialog.style.top = canAnchor ? Math.max(8, Math.min(centeredTop, maxTop)) + "px" : "";
      dialog.classList.toggle("is-anchored", canAnchor);
    };

    position();
    if (action.anchor) window.addEventListener("resize", position);
    return () => {
      if (action.anchor) window.removeEventListener("resize", position);
      dialog.close();
    };
  }, [action]);

  return createPortal(
    <dialog
      ref={ref}
      className={archiving ? "recent-dialog archive-confirmation" : "recent-dialog"}
      aria-labelledby={titleId}
      aria-describedby={archiving ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (archiving || title.trim()) onConfirm(archiving ? undefined : title.trim());
        }}
      >
        <h2 id={titleId}>{archiving ? "归档决策" : "重命名决策"}</h2>
        {archiving ? (
          <p id={descriptionId}>
            {action.ids
              ? `确认归档全部 ${action.ids.length} 项决策吗？归档后可在「账户菜单 → 归档决策」查看或恢复。`
              : "确认归档这项决策吗？归档后可在「账户菜单 → 归档决策」查看或恢复。"}
          </p>
        ) : (
          <label>
            决策名称
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} required />
          </label>
        )}
        <div className="recent-dialog-actions">
          <button type="button" onClick={onCancel}>
            取消
          </button>
          <button type="submit" className="primary-button" disabled={!archiving && !title.trim()}>
            {archiving ? "确认归档" : "保存"}
          </button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}

const initialLimit = 5;

export function RecentWorkspaces({ workspaces, activeId, turns, onOpen, onManage, headingId: providedHeadingId }) {
  const [now, setNow] = useState(Date.now);
  const [limit, setLimit] = useState(initialLimit);
  const [action, setAction] = useState(null);
  const fallbackHeadingId = useId();
  const headingId = providedHeadingId ?? fallbackHeadingId;
  const visible = sortRecentWorkspaces(workspaces.filter((item) => !item.showcase && !item.archived));
  const remaining = Math.max(0, visible.length - limit);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  return (
    <section className="sidebar-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="sidebar-section-heading" tabIndex={-1}>
        <ClipboardList size={18} strokeWidth={1.75} aria-hidden="true" />
        <span>我的决策</span>
        {visible.length > 0 && (
          <button
            type="button"
            className="recent-archive-all"
            aria-label={`一键归档全部 ${visible.length} 项决策`}
            title="一键归档"
            onClick={() =>
              setAction({
                ids: visible.map((item) => item.id),
                operation: "archive",
              })
            }
          >
            <Archive size={14} aria-hidden="true" />
          </button>
        )}
      </h2>
      <div className="sidebar-section-list">
        {visible.slice(0, limit).map((item) => {
          const current = activeId === item.id;
          const thinking = turns[item.id]?.status === "pending";
          const timestamp = workspaceActivityTime(item);
          return (
            <div key={item.id} className={"workspace-row recent-row" + (current ? " is-current" : "")}>
              <button
                type="button"
                className="nav-item workspace-item"
                title={item.title}
                onClick={() => onOpen(item.id)}
                aria-current={current ? "page" : undefined}
              >
                <span>{item.title}</span>
              </button>
              {thinking && (
                <span className="recent-thinking" role="status" aria-label={item.title + " 正在思考"} title="正在思考">
                  <Loader size={14} aria-hidden="true" />
                </span>
              )}
              <div className="recent-trailing">
                {!thinking && timestamp != null && (
                  <time className="recent-time" dateTime={new Date(timestamp).toISOString()}>
                    {formatRecentTime(timestamp, now)}
                  </time>
                )}
                <div className="recent-actions">
                  <Tooltip delay={350}>
                    <Button
                      isIconOnly
                      variant="ghost"
                      className="recent-action"
                      aria-label={"重命名「" + item.title + "」"}
                      onPress={() => setAction({ id: item.id, title: item.title, operation: "rename" })}
                    >
                      <Pencil size={14} aria-hidden="true" />
                    </Button>
                    <Tooltip.Content placement="bottom">重命名</Tooltip.Content>
                  </Tooltip>
                  <Tooltip delay={350}>
                    <Button
                      isIconOnly
                      variant="ghost"
                      className="recent-action"
                      aria-label={"归档「" + item.title + "」"}
                      onPress={(event) =>
                        setAction({
                          id: item.id,
                          title: item.title,
                          operation: "archive",
                          anchor: event.target.closest(".recent-row"),
                        })
                      }
                    >
                      <Archive size={14} aria-hidden="true" />
                    </Button>
                    <Tooltip.Content placement="bottom">归档</Tooltip.Content>
                  </Tooltip>
                </div>
              </div>
            </div>
          );
        })}
        {(remaining > 0 || (limit > initialLimit && visible.length > initialLimit)) && (
          <div className="recent-pagination">
            {remaining > 0 && (
              <button type="button" className="recent-show-more" onClick={() => setLimit((previous) => previous + 20)}>
                查看更多 ({remaining})<ChevronsDown size={12} aria-hidden="true" />
              </button>
            )}
            {limit > initialLimit && visible.length > initialLimit && (
              <button type="button" onClick={() => setLimit(initialLimit)}>
                仅看最近 {initialLimit} 项
              </button>
            )}
          </div>
        )}
      </div>
      {action && (
        <WorkspaceActionDialog
          action={action}
          onCancel={() => setAction(null)}
          onConfirm={(value) => {
            onManage({ ids: action.ids ?? [action.id], operation: action.operation, value });
            setAction(null);
          }}
        />
      )}
    </section>
  );
}
