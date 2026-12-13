import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { AccountDetailsDialog } from "../account/AccountDetailsDialog.jsx";
import { authenticatedFetch } from "../lib/authenticated-fetch.js";
import { formatCredits } from "../lib/credits.js";
import "./admin.css";

const tierOrder = ["light", "standard", "strong"];
const tierLabels = { light: "轻量档", standard: "标准档", strong: "强力档" };
const priceKinds = [
  ["input", "输入"],
  ["cached", "缓存"],
  ["output", "输出"],
];
const eventKindLabels = { usage: "模型消耗", register: "注册赠送", "admin-adjust": "管理员调整" };

async function adminFetch(path, options = {}) {
  const { body, ...rest } = options;
  const init =
    body === undefined
      ? rest
      : {
          ...rest,
          body: typeof body === "string" ? body : JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
        };
  const response = await authenticatedFetch(`/orchestrate/admin${path}`, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error || "管理接口暂时不可用。"), { status: response.status });
  }
  return data;
}

function formatTime(ms) {
  return typeof ms === "number" && ms > 0 ? new Date(ms).toLocaleString() : "—";
}

function settingsToForm(settings) {
  const prices = {};
  for (const tier of tierOrder) {
    prices[tier] = {};
    for (const [kind] of priceKinds) prices[tier][kind] = String(settings?.prices?.[tier]?.[kind] ?? 0);
  }
  return {
    signupAllowed: Boolean(settings?.signupAllowed),
    initialCredits: String(settings?.initialCredits ?? 0),
    prices,
  };
}

export function AdminPage({ onExit }) {
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState(null);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState("");
  const [noticeTimer, setNoticeTimer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(null);

  const say = useCallback((message) => {
    setNotice(message);
    clearTimeout(noticeTimer);
    setNoticeTimer(setTimeout(() => setNotice(""), 4000));
  }, [noticeTimer]);

  const loadOverview = useCallback(async () => {
    const data = await adminFetch("/overview");
    setOverview(data);
    setForm((current) => current ?? settingsToForm(data.settings));
  }, []);

  const loadUsers = useCallback(async (search) => {
    const suffix = search ? `?query=${encodeURIComponent(search)}` : "";
    setUsers((await adminFetch(`/users${suffix}`)).users);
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
    void loadUsers("").catch((error) => say(error.message));
    return () => clearTimeout(noticeTimer);
  }, []);

  const saveSettings = (event) => {
    event.preventDefault();
    void run(async () => {
      const initialCredits = Number(form.initialCredits);
      const prices = {};
      for (const tier of tierOrder) {
        prices[tier] = Object.fromEntries(
          priceKinds.map(([kind]) => [kind, Number(form.prices[tier][kind])]),
        );
      }
      await adminFetch("/settings", {
        method: "POST",
        body: JSON.stringify({ signupAllowed: form.signupAllowed, initialCredits, prices }),
      });
      await loadOverview();
    }, "设置已保存，立即生效。");
  };

  const toggleBan = (user) =>
    run(async () => {
      await adminFetch(`/users/${user.id}/${user.banned ? "unban" : "ban"}`, { method: "POST", body: {} });
      await loadUsers(query);
    }, user.banned ? `已解封 ${user.username}。` : `已封禁 ${user.username}，其登录已全部失效。`);

  const toggleRole = (user) =>
    run(async () => {
      await adminFetch(`/users/${user.id}/role`, {
        method: "POST",
        body: { role: user.role === "admin" ? "user" : "admin" },
      });
      await loadUsers(query);
    }, `已把 ${user.username} 设为${user.role === "admin" ? "普通用户" : "管理员"}。`);

  const submitCredits = (event) => {
    event.preventDefault();
    const delta = Number(dialog.delta);
    void run(async () => {
      await adminFetch(`/users/${dialog.user.id}/credits`, {
        method: "POST",
        body: { deltaCredits: delta, note: dialog.note },
      });
      await loadUsers(query);
      await loadOverview();
      setDialog(null);
    }, `已调整 ${dialog.user.username} 的积分。`);
  };

  const openEvents = (user) =>
    void run(async () => {
      const data = await adminFetch(`/users/${user.id}/events`);
      setDialog({ type: "events", user, events: data.events });
    });

  return (
    <main className="admin-page">
      <header className="admin-header">
        <button type="button" className="admin-back" onClick={onExit}>
          <ArrowLeft size={16} aria-hidden="true" /> 返回问径
        </button>
        <h1>管理后台</h1>
        {notice && (
          <p className="admin-notice" role="status">
            {notice}
          </p>
        )}
      </header>

      <section className="admin-card" aria-labelledby="admin-overview">
        <h2 id="admin-overview">概览</h2>
        <dl className="admin-stats">
          <div>
            <dt>用户数</dt>
            <dd>{overview?.users ?? "…"}</dd>
          </div>
          <div>
            <dt>用户总余额</dt>
            <dd>{overview ? `${formatCredits(overview.credits)} 积分` : "…"}</dd>
          </div>
          <div>
            <dt>今日消耗</dt>
            <dd>{overview ? `${formatCredits(overview.todayCost)} 积分` : "…"}</dd>
          </div>
        </dl>
      </section>

      {form && (
        <section className="admin-card" aria-labelledby="admin-settings">
          <h2 id="admin-settings">系统设置</h2>
          <form onSubmit={saveSettings}>
            <label className="admin-toggle">
              <input
                type="checkbox"
                checked={form.signupAllowed}
                onChange={(event) => setForm({ ...form, signupAllowed: event.target.checked })}
              />
              <span>允许新用户注册</span>
            </label>
            <label className="admin-field">
              <span>新用户初始积分（1 元 = 10 积分）</span>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={form.initialCredits}
                onChange={(event) => setForm({ ...form, initialCredits: event.target.value })}
              />
            </label>
            <table className="admin-price-table">
              <caption>模型单价（积分 / 百万 tokens，改动后立即对全部用户生效）</caption>
              <thead>
                <tr>
                  <th scope="col">档位</th>
                  {priceKinds.map(([, label]) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tierOrder.map((tier) => (
                  <tr key={tier}>
                    <th scope="row">{tierLabels[tier]}</th>
                    {priceKinds.map(([kind, label]) => (
                      <td key={kind}>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          required
                          aria-label={`${tierLabels[tier]} ${label}单价`}
                          value={form.prices[tier][kind]}
                          onChange={(event) =>
                            setForm({
                              ...form,
                              prices: { ...form.prices, [tier]: { ...form.prices[tier], [kind]: event.target.value } },
                            })
                          }
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="admin-actions">
              <button type="submit" disabled={busy}>
                保存设置
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="admin-card" aria-labelledby="admin-users">
        <h2 id="admin-users">用户管理</h2>
        <form
          className="admin-search"
          onSubmit={(event) => {
            event.preventDefault();
            void loadUsers(query).catch((error) => say(error.message));
          }}
        >
          <input
            value={query}
            placeholder="按用户名搜索"
            aria-label="搜索用户"
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="submit">搜索</button>
        </form>
        <table className="admin-user-table">
          <thead>
            <tr>
              <th scope="col">用户名</th>
              <th scope="col">角色</th>
              <th scope="col">余额（积分）</th>
              <th scope="col">状态</th>
              <th scope="col">注册时间</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            {(users || []).map((user) => (
              <tr key={user.id}>
                <td>{user.username}</td>
                <td>{user.role === "admin" ? "管理员" : "用户"}</td>
                <td>{formatCredits(user.credits)}</td>
                <td>{user.banned ? "已封禁" : "正常"}</td>
                <td>{formatTime(user.created_at)}</td>
                <td className="admin-user-actions">
                  <button type="button" disabled={busy || user.protected} onClick={() => void toggleBan(user)}>
                    {user.banned ? "解封" : "封禁"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setDialog({ type: "credits", user, delta: "", note: "" })}
                  >
                    调整积分
                  </button>
                  <button type="button" disabled={busy || user.protected} onClick={() => void toggleRole(user)}>
                    {user.role === "admin" ? "设为用户" : "设为管理员"}
                  </button>
                  <button type="button" disabled={busy} onClick={() => void openEvents(user)}>
                    记录
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {dialog?.type === "credits" && (
        <AccountDetailsDialog title={`调整积分：${dialog.user.username}`} onClose={() => setDialog(null)}>
          <form className="admin-credits-form" onSubmit={submitCredits}>
            <p>当前余额 {formatCredits(dialog.user.credits)} 积分。正数充值，负数扣减。</p>
            {dialog.user.role === "admin" && (
              <p className="admin-credits-hint">管理员账号不计积分：这个余额只作记录，AI 使用不会扣减，也不会被余额门槛拦截。</p>
            )}
            <label>
              <span>调整值（积分，可带小数）</span>
              <input
                type="number"
                step="any"
                required
                autoFocus
                value={dialog.delta}
                onChange={(event) => setDialog({ ...dialog, delta: event.target.value })}
              />
            </label>
            <label>
              <span>备注（可选）</span>
              <input
                value={dialog.note}
                maxLength={200}
                onChange={(event) => setDialog({ ...dialog, note: event.target.value })}
              />
            </label>
            <div className="admin-actions">
              <button type="submit" disabled={busy || Number.isNaN(Number(dialog.delta))}>
                确认调整
              </button>
            </div>
          </form>
        </AccountDetailsDialog>
      )}

      {dialog?.type === "events" && (
        <AccountDetailsDialog title={`积分记录：${dialog.user.username}`} onClose={() => setDialog(null)}>
          <table className="admin-event-table">
            <thead>
              <tr>
                <th scope="col">时间</th>
                <th scope="col">类型</th>
                <th scope="col">档位</th>
                <th scope="col">tokens（输入/缓存/输出）</th>
                <th scope="col">变动</th>
                <th scope="col">余额</th>
                <th scope="col">备注</th>
              </tr>
            </thead>
            <tbody>
              {(dialog.events || []).map((item) => (
                <tr key={item.id}>
                  <td>{formatTime(item.created_at)}</td>
                  <td>{eventKindLabels[item.kind] || item.kind}</td>
                  <td>{item.tier || "—"}</td>
                  <td>
                    {item.input_tokens}/{item.cached_tokens}/{item.output_tokens}
                  </td>
                  <td>{formatCredits(item.delta_micro)}</td>
                  <td>{formatCredits(item.balance_after_micro)}</td>
                  <td>{item.note || "—"}</td>
                </tr>
              ))}
              {!(dialog.events || []).length && (
                <tr>
                  <td colSpan={7}>暂无记录</td>
                </tr>
              )}
            </tbody>
          </table>
        </AccountDetailsDialog>
      )}
    </main>
  );
}
