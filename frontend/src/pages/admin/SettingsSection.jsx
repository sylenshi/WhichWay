import { useEffect, useState } from "react";
import { AccountDetailsDialog } from "../../account/AccountDetailsDialog.jsx";
import { donutSegments } from "./charts.js";
import {
  adminDownload,
  adminFetch,
  formatBytes,
  priceKinds,
  settingsToForm,
  tierLabels,
  tierOrder,
} from "./shared.js";

const donutColors = ["navy", "amber", "ok", "risk", "blue", "muted"];
const tableLabels = {
  accounts: "用户账号",
  sessions: "登录会话",
  account_data: "工作区数据",
  credit_events: "积分流水",
  billing_settings: "计费设置",
  audit_logs: "操作日志",
};

export function SettingsSection({ settings, onSaved, busy, run, say }) {
  const [form, setForm] = useState(null);
  const [storage, setStorage] = useState(null);
  const [storageLoading, setStorageLoading] = useState(true);
  const [storageKey, setStorageKey] = useState(0);
  const [resetOpen, setResetOpen] = useState(false);

  useEffect(() => {
    if (settings) setForm(settingsToForm(settings));
  }, [settings]);

  useEffect(() => {
    let cancelled = false;
    setStorageLoading(true);
    adminFetch("/storage")
      .then((data) => {
        if (!cancelled) setStorage(data);
      })
      .catch((error) => {
        if (!cancelled) say(error.message);
      })
      .finally(() => {
        if (!cancelled) setStorageLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [storageKey, say]);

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
        body: {
          signupAllowed: form.signupAllowed,
          initialCredits,
          logRetentionDays: Number(form.logRetentionDays),
          prices,
        },
      });
      await onSaved();
    }, "设置已保存，立即生效。");
  };

  const confirmReset = () =>
    run(async () => {
      const { cleared } = await adminDownload("/usage/reset");
      setResetOpen(false);
      setStorageKey((current) => current + 1);
      say(`已导出留底包，并清空 ${cleared} 条模型消耗记录。`);
      void onSaved().catch((error) => say(error.message));
    });

  const donut = donutSegments(storage?.tables || []);

  return (
    <div className="admin-section-stack">
      <section className="admin-card" aria-labelledby="admin-settings">
        <div className="admin-card-heading">
          <div>
            <h2 id="admin-settings">系统设置</h2>
            <p>注册、积分价格与日志保留策略。</p>
          </div>
        </div>
        {form ? (
          <form onSubmit={saveSettings}>
            <label className="admin-toggle">
              <input
                type="checkbox"
                checked={form.signupAllowed}
                onChange={(event) => setForm({ ...form, signupAllowed: event.target.checked })}
              />
              <span>允许新用户注册</span>
            </label>
            <div className="admin-form-grid">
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
              <label className="admin-field">
                <span>操作日志保留天数</span>
                <input
                  type="number"
                  min="0"
                  max="3650"
                  step="1"
                  required
                  value={form.logRetentionDays}
                  onChange={(event) => setForm({ ...form, logRetentionDays: event.target.value })}
                />
                <small>0 表示永久保留；仅清理操作日志，积分流水不会自动删除。</small>
              </label>
            </div>
            <div className="admin-table-wrap">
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
            </div>
            <div className="admin-actions">
              <button type="submit" disabled={busy}>
                保存设置
              </button>
            </div>
          </form>
        ) : (
          <p className="admin-empty">正在加载设置…</p>
        )}
      </section>

      <section className="admin-card" aria-labelledby="admin-storage">
        <div className="admin-card-heading">
          <div>
            <h2 id="admin-storage">数据库占用</h2>
            <p>
              数据库文件 {formatBytes(storage?.totalBytes)} · WAL {formatBytes(storage?.walBytes)}
              {storage?.approximate ? " · 估算" : ""}
            </p>
          </div>
          <button type="button" disabled={storageLoading} onClick={() => setStorageKey((current) => current + 1)}>
            刷新
          </button>
        </div>
        {storageLoading && !storage ? (
          <p className="admin-empty">正在统计存储空间…</p>
        ) : (
          <div className="admin-storage-grid">
            <svg
              className="admin-donut"
              viewBox="0 0 140 140"
              role="img"
              aria-label="各表存储空间占比环形图"
            >
              <circle cx="70" cy="70" r="54" className="admin-donut-track" />
              {donut.segments.map((segment, index) => (
                <circle
                  key={segment.name}
                  cx="70"
                  cy="70"
                  r="54"
                  fill="none"
                  strokeWidth="18"
                  className={`admin-donut-color-${donutColors[index % donutColors.length]}`}
                  strokeDasharray={segment.dasharray}
                  strokeDashoffset={segment.dashoffset}
                  transform="rotate(-90 70 70)"
                >
                  <title>{`${tableLabels[segment.name] || segment.name}：${formatBytes(segment.bytes)}（${segment.percent.toFixed(1)}%）`}</title>
                </circle>
              ))}
              <text x="70" y="66" textAnchor="middle" className="admin-donut-total">
                {formatBytes(donut.total)}
              </text>
              <text x="70" y="84" textAnchor="middle" className="admin-donut-caption">
                表内数据
              </text>
            </svg>
            <div className="admin-table-wrap">
              <table className="admin-storage-table">
                <thead>
                  <tr>
                    <th scope="col">数据表</th>
                    <th scope="col">行数</th>
                    <th scope="col">大小</th>
                    <th scope="col">占比</th>
                  </tr>
                </thead>
                <tbody>
                  {(storage?.tables || []).map((table, index) => (
                    <tr key={table.name}>
                      <td>
                        <span className="admin-storage-name">
                          <i className={`admin-donut-color-${donutColors[index % donutColors.length]}`} aria-hidden="true" />
                          <span>
                            {tableLabels[table.name] || table.name}
                            <small>{table.name}</small>
                          </span>
                        </span>
                      </td>
                      <td>{table.rows.toLocaleString("zh-CN")}</td>
                      <td>{formatBytes(table.bytes)}</td>
                      <td>{donut.total ? ((table.bytes / donut.total) * 100).toFixed(1) : "0.0"}%</td>
                    </tr>
                  ))}
                  {!(storage?.tables || []).length && (
                    <tr>
                      <td colSpan={4} className="admin-empty-cell">
                        暂无数据表
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <section className="admin-card admin-danger-card" aria-labelledby="admin-usage-reset">
        <div>
          <h2 id="admin-usage-reset">导出并清空调用记录</h2>
          <p>
            下载全部积分流水（CSV + JSON）作为 ZIP 留底，然后仅清空模型消耗流水；注册赠送和管理员调整记录保留，已扣积分不会恢复。
          </p>
        </div>
        <button type="button" className="confirmation-danger" disabled={busy} onClick={() => setResetOpen(true)}>
          导出并清空
        </button>
      </section>

      {resetOpen && (
        <AccountDetailsDialog title="确认导出并清空调用记录？" onClose={() => setResetOpen(false)}>
          <div className="admin-confirm-copy">
            <p>将先下载一个 ZIP 留底包，包含全部积分流水（CSV + JSON）。</p>
            <p>下载完成后，仅清空模型消耗流水；注册赠送和管理员调整记录会保留，已扣积分不会恢复。清空不可撤销。</p>
          </div>
          <div className="admin-confirm-actions">
            <button type="button" onClick={() => setResetOpen(false)}>
              取消
            </button>
            <button type="button" className="confirmation-danger" disabled={busy} onClick={confirmReset}>
              {busy ? "正在导出…" : "确认导出并清空"}
            </button>
          </div>
        </AccountDetailsDialog>
      )}
    </div>
  );
}
