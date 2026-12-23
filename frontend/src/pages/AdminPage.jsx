import { useCallback, useEffect, useRef, useState } from "react";
import { LayoutDashboard, ListTree, ScrollText, Settings, ShieldCheck, Timer, Users } from "lucide-react";
import { LogsSection } from "./admin/LogsSection.jsx";
import { RunSection } from "./admin/RunSection.jsx";
import { OverviewSection } from "./admin/OverviewSection.jsx";
import { SettingsSection } from "./admin/SettingsSection.jsx";
import { DecisionsSection } from "./admin/DecisionsSection.jsx";
import { UsersSection } from "./admin/UsersSection.jsx";
import { adminFetch } from "./admin/shared.js";
import "./admin.css";

const sections = [
  { id: "overview", label: "概览", icon: LayoutDashboard },
  { id: "users", label: "用户管理", icon: Users },
  { id: "decisions", label: "决策记录", icon: ListTree },
  { id: "run", label: "批量跑测", icon: Timer },
  { id: "logs", label: "操作日志", icon: ScrollText },
  { id: "settings", label: "系统设置", icon: Settings },
];

// 分区由二级子路由驱动：点击标签页走 navigate，浏览器前进后退可切换分区。
export function AdminPage({ section = "overview", onSectionChange, runProps }) {
  const [overview, setOverview] = useState(null);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef(null);
  const [busy, setBusy] = useState(false);

  const say = useCallback((message) => {
    setNotice(message);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 4000);
  }, []);

  const loadOverview = useCallback(async () => {
    const data = await adminFetch("/overview");
    setOverview(data);
  }, []);

  const run = async (work, done) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      if (done) say(done);
    } catch (error) {
      say(error.message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void loadOverview().catch((error) => say(error.message));
    return () => clearTimeout(noticeTimer.current);
  }, []);

  const active = sections.find((item) => item.id === section) || sections[0];

  return (
    <div className="admin-page">
      <header className="admin-header">
        <h1>
          <ShieldCheck size={27} aria-hidden="true" />
          管理后台
          <span>{active.label}</span>
        </h1>
        {notice && (
          <p className="admin-notice" role="status">
            {notice}
          </p>
        )}
      </header>
      <nav className="admin-tabs" aria-label="管理后台分区">
        {sections.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className="admin-tab"
              aria-current={section === item.id ? "page" : undefined}
              onClick={() => onSectionChange?.(item.id)}
            >
              <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="admin-workspace">
        {section === "overview" && <OverviewSection overview={overview} onRefresh={loadOverview} say={say} />}
        {section === "users" && (
          <UsersSection busy={busy} run={run} say={say} loadOverview={loadOverview} />
        )}
        {section === "decisions" && <DecisionsSection />}
        {section === "run" && <RunSection {...runProps} />}
        {section === "logs" && <LogsSection say={say} />}
        {section === "settings" && (
          <SettingsSection settings={overview?.settings} onSaved={loadOverview} busy={busy} run={run} say={say} />
        )}
      </div>
    </div>
  );
}
