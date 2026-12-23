import { useCallback, useEffect, useState } from "react";
import { MessageSquareText } from "lucide-react";
import { AccountDetailsDialog } from "../../account/AccountDetailsDialog.jsx";
import { FeedbackList } from "./FeedbackList.jsx";
import {
  adminFetch,
  eventKindLabels,
  formatCredits,
  formatTime,
  tierLabels,
} from "./shared.js";

export function UsersSection({ busy, run, say, loadOverview }) {
  const [users, setUsers] = useState(null);
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState(null);
  const [showFeedback, setShowFeedback] = useState(false);

  const loadUsers = useCallback(async (search) => {
    const suffix = search ? `?query=${encodeURIComponent(search)}` : "";
    setUsers((await adminFetch(`/users${suffix}`)).users);
  }, []);

  useEffect(() => {
    void loadUsers("").catch((error) => say(error.message));
  }, [loadUsers, say]);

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

  if (showFeedback) return <FeedbackList onBack={() => setShowFeedback(false)} />;

  return (
    <section className="admin-card" aria-labelledby="admin-users">
      <div className="admin-card-heading">
        <div>
          <h2 id="admin-users">用户管理</h2>
          <p>搜索账号，调整积分、角色或封禁状态。</p>
        </div>
        <button type="button" className="admin-feedback-link" onClick={() => setShowFeedback(true)}>
          <MessageSquareText size={16} aria-hidden="true" />用户反馈
        </button>
      </div>
      <form
        className="admin-search"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => loadUsers(query));
        }}
      >
        <input
          value={query}
          placeholder="按用户名搜索"
          aria-label="搜索用户"
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="submit" disabled={busy}>
          搜索
        </button>
      </form>
      <div className="admin-table-wrap">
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
            {!users?.length && (
              <tr>
                <td colSpan={6} className="admin-empty-cell">
                  {users ? "没有匹配的用户" : "正在加载…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {dialog?.type === "credits" && (
        <AccountDetailsDialog title={`调整积分：${dialog.user.username}`} onClose={() => setDialog(null)}>
          <form className="admin-credits-form" onSubmit={submitCredits}>
            <p>当前余额 {formatCredits(dialog.user.credits)} 积分。正数充值，负数扣减。</p>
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
        <AccountDetailsDialog
          title={`积分记录：${dialog.user.username}`}
          className="feedback-dialog admin-event-dialog"
          onClose={() => setDialog(null)}
        >
          <div className="admin-table-wrap admin-dialog-table-wrap">
            <table className="admin-event-table">
              <thead>
                <tr>
                  <th scope="col">时间</th>
                  <th scope="col">类型</th>
                  <th scope="col">模型</th>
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
                    <td>{item.model || tierLabels[item.tier] || item.tier || "—"}</td>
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
          </div>
        </AccountDetailsDialog>
      )}
    </section>
  );
}
