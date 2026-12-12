import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@heroui/react";
import { MessageCircle, Search, X } from "lucide-react";
import { CellDetails } from "./CellDetails.jsx";
import { cellPreviewPosition } from "./cell-overlay-position.js";
import { isLiveWorkspace } from "../state/index.js";

const PreviewContext = createContext(null);
const sameCell = (a, b) => a?.candidateId === b?.candidateId && a?.criterionId === b?.criterionId;

export function CellPreviewProvider({ workspace, readOnly, busy, send, onDiscuss, children }) {
  const [active, setActiveState] = useState(null);
  const [position, setPosition] = useState(null);
  const activeRef = useRef(null);
  const panel = useRef(null);
  const openingPoint = useRef(null);
  const openTimer = useRef(null);
  const closeTimer = useRef(null);
  const cancelTimers = () => {
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
  };
  const setActive = (next) => {
    activeRef.current = next;
    setActiveState(next);
  };
  const close = () => {
    cancelTimers();
    setActive(null);
    setPosition(null);
  };
  const closeAndFocus = () => {
    const trigger = activeRef.current?.trigger;
    close();
    trigger?.focus({ preventScroll: true });
  };
  const scheduleClose = () => {
    cancelTimers();
    if (!activeRef.current?.pinned) closeTimer.current = setTimeout(close, 180);
  };
  const openHover = (event, selection) => {
    if (event.pointerType === "touch" || activeRef.current?.pinned) return;
    cancelTimers();
    const trigger = event.currentTarget;
    openingPoint.current = { x: event.clientX, y: event.clientY };
    if (activeRef.current?.trigger === trigger && sameCell(activeRef.current.selection, selection)) return;
    openTimer.current = setTimeout(() => {
      setPosition(null);
      setActive({ selection, point: openingPoint.current, trigger, pinned: false });
    }, 240);
  };
  const openPinned = (event, selection) => {
    cancelTimers();
    const trigger = event.currentTarget;
    const rect = trigger.getBoundingClientRect();
    const previous = activeRef.current;
    const sameTrigger = previous?.trigger === trigger && sameCell(previous.selection, selection);
    const point = sameTrigger
      ? previous.point
      : event.detail === 0
        ? { x: rect.left + rect.width / 2, y: rect.bottom }
        : { x: event.clientX, y: event.clientY };
    if (!sameTrigger) setPosition(null);
    setActive({ selection, point, trigger, pinned: true, focusPanel: event.detail === 0 });
  };
  useEffect(() => () => cancelTimers(), []);
  useLayoutEffect(() => {
    if (!active || !panel.current) return;
    const surface = panel.current;
    const updatePosition = () => {
      const next = cellPreviewPosition(active.point, surface.getBoundingClientRect(), {
        width: window.innerWidth,
        height: window.innerHeight,
      });
      setPosition((previous) => (previous?.left === next.left && previous?.top === next.top ? previous : next));
    };
    updatePosition();
    if (active.focusPanel) surface.focus({ preventScroll: true });
    const observer = new ResizeObserver(updatePosition);
    observer.observe(surface);
    return () => observer.disconnect();
  }, [active?.point, active?.pinned]);
  useEffect(() => {
    if (!active) return;
    const onScroll = (event) => {
      if (!panel.current?.contains(event.target) && !activeRef.current?.pinned) close();
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeAndFocus();
      }
    };
    const onPointerDown = (event) => {
      if (!panel.current?.contains(event.target) && !activeRef.current?.trigger?.contains(event.target)) close();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [!!active]);

  return (
    <PreviewContext.Provider value={{ active, openHover, openPinned, scheduleClose, openingPoint }}>
      {children}
      {active &&
        createPortal(
          <section
            ref={panel}
            tabIndex={-1}
            className="cell-detail-surface cell-preview"
            role="dialog"
            aria-label="引用详情"
            style={{ ...position, visibility: position ? "visible" : "hidden" }}
            onPointerEnter={cancelTimers}
            onPointerLeave={scheduleClose}
            onFocus={cancelTimers}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) scheduleClose();
            }}
          >
            <div className="cell-preview-toolbar">
              <strong>引用详情</strong>
              <div className="cell-preview-tools">
                <Button isIconOnly size="sm" variant="ghost" aria-label="关闭引用详情" onPress={closeAndFocus}>
                  <X size={14} />
                </Button>
              </div>
            </div>
            <div className="cell-preview-body">
              <CellDetails
                key={`${active.selection.candidateId}:${active.selection.criterionId}`}
                workspace={workspace}
                selection={active.selection}
                readOnly
                send={send}
              />
            </div>
            {!readOnly && (
              <div className="cell-preview-footer">
                <button
                  type="button"
                  className="reference-action-button"
                  onClick={() => {
                    const selection = active.selection;
                    close();
                    onDiscuss(selection);
                  }}
                >
                  <MessageCircle size={15} aria-hidden="true" /> 与小径讨论
                </button>
                {isLiveWorkspace(workspace) && !workspace.closure && (
                  <button
                    type="button"
                    className="reference-action-button primary"
                    disabled={busy}
                    onClick={() => {
                      const selection = active.selection;
                      close();
                      send("REQUEST_RESEARCH", selection);
                    }}
                  >
                    <Search size={15} aria-hidden="true" /> 查公开依据
                  </button>
                )}
              </div>
            )}
          </section>,
          document.body,
        )}
    </PreviewContext.Provider>
  );
}

export function CellPreview({ selection, buttonProps, children }) {
  const trigger = useRef(null);
  const { active, openHover, openPinned, scheduleClose, openingPoint } = useContext(PreviewContext);
  const isActive = !!active && active.trigger === trigger.current && sameCell(active.selection, selection);
  return (
    <button
      {...buttonProps}
      ref={trigger}
      type="button"
      aria-haspopup="dialog"
      aria-expanded={isActive}
      className={`${buttonProps.className}${isActive ? " selected" : ""}`}
      onClick={(event) => openPinned(event, selection)}
      onPointerEnter={(event) => openHover(event, selection)}
      onPointerMove={(event) => {
        if (!isActive) openingPoint.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerLeave={scheduleClose}
    >
      {children}
    </button>
  );
}
