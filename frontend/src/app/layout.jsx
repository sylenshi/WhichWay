import { Button, Tooltip } from "@heroui/react";
import {
  BookOpen, Brain, BriefcaseBusiness, ChevronsLeft, ChevronsRight, ClipboardList,
  GraduationCap, House, ShieldCheck,
} from "lucide-react";
import { RecentWorkspaces } from "../pages/RecentWorkspaces.jsx";
import { AccountAvatar } from "./dialogs.jsx";
import brandIcon from "../assets/whichway-symbol.png";
import brandLockup from "../assets/whichway-brand.webp";

export const paneKey = "whichway-pane-widths";
export const LEFT_PANE = { min: 168, max: 360, fallback: 180 };
export const LEFT_PANE_MAX_RATIO = 0.243;
export const RIGHT_PANE = { min: 280, max: 480, fallback: 320 };
export const SIDEBAR_OVERLAY_MAX_WIDTH = 800;

const sidebarDestinations = [
  { type: "home", label: "主页", Icon: House },
  { type: "memory", label: "记忆偏好", Icon: Brain },
];

export function SidebarTooltip({ label, enabled = true, placement = "right", children }) {
  return (
    <Tooltip isDisabled={!enabled} delay={250} closeDelay={100}>
      {children}
      <Tooltip.Content placement={placement} offset={12}>
        {label}
      </Tooltip.Content>
    </Tooltip>
  );
}

export function clampPane(value, { min, max, fallback }) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function loadPaneWidths() {
  try {
    const saved = JSON.parse(localStorage.getItem(paneKey) || "{}");
    return {
      left: clampPane(saved.left, LEFT_PANE),
      right: clampPane(saved.right, RIGHT_PANE),
    };
  } catch {
    return { left: LEFT_PANE.fallback, right: RIGHT_PANE.fallback };
  }
}

export function Sidebar({
  view,
  w,
  sidebarExpanded,
  showcasesHeadingId,
  recentHeadingId,
  sidebarOverlayOpen,
  closeSidebar,
  compactSidebar,
  leftPaneWidth,
  leftPaneBounds,
  beginPaneResize,
  nudgePane,
  openGlobal,
  sidebarToggleRef,
  openSidebar,
  openSidebarSection,
  state,
  openWorkspace,
  turns,
  manageWorkspaces,
  accountButtonRef,
  accountMenuOpen,
  setAccountMenuOpen,
  account,
  guest,
}) {
  const currentDecisionId = view.type === "workspace" && view.entry !== "create" ? w.id : null;
  const sidebarToggleLabel = sidebarExpanded ? "收起左侧栏" : "展开左侧栏";
  const SidebarToggleIcon = sidebarExpanded ? ChevronsLeft : ChevronsRight;
  const destinations = account?.role === "admin"
    ? [...sidebarDestinations, { type: "admin", label: "管理后台", Icon: ShieldCheck }]
    : sidebarDestinations;
  const sidebarSections = [
    { label: "决策示例", Icon: BookOpen, headingId: showcasesHeadingId, active: currentDecisionId && w.showcase },
    {
      label: "我的决策",
      Icon: ClipboardList,
      headingId: recentHeadingId,
      active: currentDecisionId && !w.showcase && !w.archived,
    },
  ];
  return (
    <>
      {sidebarOverlayOpen && <div className="sidebar-backdrop" aria-hidden="true" onClick={closeSidebar} />}
      <aside id="workspace-sidebar" className={`sidebar${sidebarExpanded ? "" : " is-collapsed"}`} aria-label="左侧栏">
        {sidebarExpanded && !compactSidebar && (
          <div
            className="pane-resize"
            role="separator"
            aria-orientation="vertical"
            aria-label="调整左侧栏宽度"
            aria-valuemin={LEFT_PANE.min}
            aria-valuemax={leftPaneBounds.max}
            aria-valuenow={leftPaneWidth}
            tabIndex={0}
            onPointerDown={beginPaneResize}
            onKeyDown={nudgePane}
          />
        )}
        <div className="sidebar-brand">
          <SidebarTooltip label="返回主页" enabled={!sidebarExpanded} placement="bottom">
            <Button
              variant="ghost"
              className="brand"
              aria-label="问径 WhichWay，返回主页"
              onPress={() => openGlobal("home")}
            >
              {sidebarExpanded ? (
                <img className="brand-lockup" src={brandLockup} width="1766" height="786" alt="" />
              ) : (
                <img className="brand-symbol" src={brandIcon} width="34" height="34" alt="" />
              )}
            </Button>
          </SidebarTooltip>
        </div>
        <div className="sidebar-navigation">
          <nav className="sidebar-actions" aria-label="主要功能">
            {destinations.map(({ type, label, Icon }) => (
              <SidebarTooltip key={type} label={label} enabled={!sidebarExpanded}>
                <Button
                  variant="ghost"
                  className={`nav-item${view.type === type ? " active" : ""}`}
                  aria-label={label}
                  aria-current={view.type === type ? "page" : undefined}
                  onPress={() => openGlobal(type)}
                >
                  <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                  <span hidden={!sidebarExpanded}>{label}</span>
                </Button>
              </SidebarTooltip>
            ))}
          </nav>
        </div>
        {!sidebarExpanded && (
          <nav className="sidebar-actions sidebar-compact-sections" aria-label="决策分组">
            {sidebarSections.map(({ label, Icon, headingId, active }) => (
              <SidebarTooltip key={headingId} label={label}>
                <Button
                  variant="ghost"
                  className={`nav-item${active ? " active" : ""}`}
                  aria-label={label}
                  aria-expanded={false}
                  aria-controls="sidebar-decisions"
                  onPress={() => openSidebarSection(headingId)}
                >
                  <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                </Button>
              </SidebarTooltip>
            ))}
          </nav>
        )}
        <div id="sidebar-decisions" className="sidebar-scroll" hidden={!sidebarExpanded}>
          <section className="sidebar-section" aria-labelledby={showcasesHeadingId}>
            <h2 id={showcasesHeadingId} className="sidebar-section-heading" tabIndex={-1}>
              <BookOpen size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>决策示例</span>
            </h2>
            <div className="sidebar-section-list sidebar-examples">
              {state.workspaces
                .filter((item) => item.showcase)
                .map((item) => (
                  <button
                    type="button"
                    className={`nav-item workspace-item ${view.type === "workspace" && item.id === w.id ? "active" : ""}`}
                    aria-current={view.type === "workspace" && item.id === w.id ? "page" : undefined}
                    key={item.id}
                    title={item.title}
                    onClick={() => openWorkspace(item.id)}
                  >
                    {item.showcase === "decision" ? <BriefcaseBusiness size={15} aria-hidden="true" /> : <GraduationCap size={16} aria-hidden="true" />}
                    <span>{item.title}</span>
                  </button>
                ))}
            </div>
          </section>
          <RecentWorkspaces
            headingId={recentHeadingId}
            workspaces={state.workspaces}
            activeId={currentDecisionId}
            turns={turns}
            onOpen={openWorkspace}
            onManage={manageWorkspaces}
          />
        </div>
        <div className="sidebar-bottom">
          <div className="account-footer">
            <SidebarTooltip label="账户菜单" enabled={!sidebarExpanded}>
              <Button
                variant="ghost"
                className="account-card"
                ref={accountButtonRef}
                aria-label="账户菜单"
                aria-expanded={accountMenuOpen}
                aria-controls={accountMenuOpen ? "account-popover" : undefined}
                onPress={() => setAccountMenuOpen((open) => !open)}
              >
                <AccountAvatar avatar={account?.avatar} />
                <span className="account-meta" hidden={!sidebarExpanded}>
                  <strong>{account?.username || (guest ? "游客" : "周予安")}</strong>
                </span>
              </Button>
            </SidebarTooltip>
            <SidebarTooltip label={sidebarToggleLabel}>
              <Button
                isIconOnly
                variant="ghost"
                className="sidebar-collapse"
                aria-label={sidebarToggleLabel}
                aria-controls="workspace-sidebar"
                aria-expanded={sidebarExpanded}
                ref={sidebarToggleRef}
                onPress={sidebarExpanded ? closeSidebar : openSidebar}
              >
                <SidebarToggleIcon size={18} aria-hidden="true" />
              </Button>
            </SidebarTooltip>
          </div>
        </div>
      </aside>
    </>
  );
}
