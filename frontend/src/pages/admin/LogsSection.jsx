import { useCallback, useEffect, useRef, useState } from "react";
import {
  adminFetch,
  auditActionLabels,
  auditKindLabels,
  formatAuditDetail,
  formatTime,
} from "./shared.js";

const kinds = [
  ["", "全部"],
  ["auth", "账号"],
  ["use", "使用"],
  ["admin", "管理"],
];

export function LogsSection({ say }) {
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [logs, setLogs] = useState([]);
  const [remaining, setRemaining] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);

  const fetchLogs = useCallback(
    async (nextOffset, append) => {
      const id = ++requestId.current;
      setLoading(true);
      const params = new URLSearchParams({ limit: "50", offset: String(nextOffset) });
      if (kind) params.set("kind", kind);
      if (appliedQuery) params.set("query", appliedQuery);
      try {
        const data = await adminFetch(`/logs?${params}`);
        if (id !== requestId.current) return;
        setLogs((current) => (append ? [...current, ...data.logs] : data.logs));
        setOffset(nextOffset + data.logs.length);
        setRemaining(data.remaining);
      } catch (error) {
        if (id === requestId.current) say(error.message);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [kind, appliedQuery, say],
  );

  useEffect(() => {
    setLogs([]);
    setOffset(0);
    setRemaining(0);
    void fetchLogs(0, false);
    return () => {
      requestId.current += 1;
    };
  }, [fetchLogs, refreshKey]);

  return (
    <section className="admin-card" aria-labelledby="admin-logs">
      <div className="admin-card-heading">
        <div>
          <h2 id="admin-logs">操作日志</h2>
          <p>记录账号、AI 使用与管理操作；IP 取代理头或直连地址，本期不解析属地。</p>
        </div>
      </div>
      <div className="admin-log-toolbar">
        <div className="admin-range" aria-label="日志类别">
          {kinds.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}>
              {label}
            </button>
          ))}
        </div>
        <form
          className="admin-search"
          onSubmit={(event) => {
            event.preventDefault();
            setAppliedQuery(query.trim());
            setRefreshKey((current) => current + 1);
          }}
        >
          <input
            value={query}
            placeholder="按用户名搜索"
            aria-label="搜索操作日志"
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="submit" disabled={loading}>
            搜索
          </button>
        </form>
      </div>

      <div className="admin-table-wrap">
        <table className="admin-log-table">
          <thead>
            <tr>
              <th scope="col">时间</th>
              <th scope="col">用户</th>
              <th scope="col">类别</th>
              <th scope="col">操作</th>
              <th scope="col">IP</th>
              <th scope="col">详情</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((row) => (
              <tr key={row.id}>
                <td className="admin-log-time">{formatTime(row.created_at)}</td>
                <td>{row.username || "—"}</td>
                <td>
                  <span className={`admin-log-kind kind-${row.kind}`}>
                    {auditKindLabels[row.kind] || row.kind}
                  </span>
                </td>
                <td>{auditActionLabels[row.action] || row.action}</td>
                <td className="admin-log-ip" title={row.user_agent || "无 User-Agent 记录"}>
                  {row.ip || "—"}
                </td>
                <td className="admin-log-detail" title={row.detail || ""}>
                  {formatAuditDetail(row.detail)}
                </td>
              </tr>
            ))}
            {!logs.length && (
              <tr>
                <td colSpan={6} className="admin-empty-cell">
                  {loading ? "正在加载…" : "暂无日志"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="admin-log-footer">
        <span>
          已显示 {logs.length} 条{remaining > 0 ? ` · 剩余 ${remaining} 条` : ""}
        </span>
        {remaining > 0 && (
          <button type="button" disabled={loading} onClick={() => void fetchLogs(offset, true)}>
            {loading ? "加载中…" : `加载更多（${remaining}）`}
          </button>
        )}
      </div>
    </section>
  );
}
