import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, LayoutDashboard, ListTree, ScrollText, Settings, Users } from "lucide-react";
import { LogsSection } from "./admin/LogsSection.jsx";
import { Timer } from "lucide-react";
import { RunSection } from "./admin/RunSection.jsx";
import { OverviewSection } from "./admin/OverviewSection.jsx";
import { SettingsSection } from "./admin/SettingsSection.jsx";
import { UsageSection } from "./admin/UsageSection.jsx";
import { UsersSection } from "./admin/UsersSection.jsx";
import { adminFetch } from "./admin/shared.js";
import "./admin.css";

const sections = [
  { id: "overview", label: "概览", icon: LayoutDashboard },
  { id: "users", label: "用户管理", icon: Users },
  { id: "usage", label: "调用详情", icon: ListTree },
  { id: "run", label: "跑测", icon: Timer },
  { id: "logs", label: "操作日志", icon: ScrollText },
  { id: "settings", label: "系统设置", icon: Settings },
];

export function AdminPage({ onExit, runProps }) {
  const [section, setSection] = useState("overview");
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
    <main className="admin-page">
      <aside className="admin-sidebar">
        <div className="admin-sidebar-top">
          <button type="button" className="admin-back" onClick={onExit}>
            <ArrowLeft size={16} aria-hidden="true" /> 返回问径
          </button>
          <div className="admin-brand">
            <span className="admin-brand-mark" aria-hidden="true">
              W
            </span>
            <div>
              <strong>问径管理后台</strong>
              <small>WhichWay Console</small>
            </div>
          </div>
        </div>
        <nav className="admin-nav" aria-label="管理后台分区">
          {sections.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={section === item.id ? "page" : undefined}
                onClick={() => setSection(item.id)}
              >
                <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <p className="admin-sidebar-footer">账号 · 用量 · 审计</p>
      </aside>

      <div className="admin-workspace">
        <header className="admin-header">
          <div>
            <p className="admin-eyebrow">管理后台</p>
            <h1>{active.label}</h1>
          </div>
          {notice && (
            <p className="admin-notice" role="status">
              {notice}
            </p>
          )}
        </header>

        {section === "overview" && <OverviewSection overview={overview} onRefresh={loadOverview} say={say} />}
        {section === "users" && (
          <UsersSection busy={busy} run={run} say={say} loadOverview={loadOverview} />
        )}
        {section === "usage" && <UsageSection />}
        {section === "run" && <RunSection {...runProps} />}
        {section === "logs" && <LogsSection say={say} />}
        {section === "settings" && (
          <SettingsSection settings={overview?.settings} onSaved={loadOverview} busy={busy} run={run} say={say} />
        )}
      </div>
    </main>
  );
}
