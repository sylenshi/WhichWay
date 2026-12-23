import { useCallback, useEffect, useRef, useState } from "react";
import {
  adminFetch,
  auditActionLabels,
  formatTime,
} from "./shared.js";

const kinds = [
  ["", "全部"],
  ["auth", "账号"],
  ["use", "使用"],
  ["admin", "管理"],
];

const pageSizes = [20, 50, 100];

export function LogsSection({ say }) {
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(1);
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);

  const fetchLogs = useCallback(
    async (nextPage, nextSize) => {
      const id = ++requestId.current;
      setLoading(true);
      const params = new URLSearchParams({
        limit: String(nextSize),
        offset: String((nextPage - 1) * nextSize),
      });
      if (kind) params.set("kind", kind);
      if (appliedQuery) params.set("query", appliedQuery);
      try {
        const data = await adminFetch(`/logs?${params}`);
        if (id !== requestId.current) return;
        // 删除日志后当前页可能超出末页，回落到新的末页重取。
        const lastPage = Math.max(1, Math.ceil(data.total / nextSize));
        if (nextPage > lastPage) {
          setPage(lastPage);
          return;
        }
        setLogs(data.logs);
        setTotal(data.total);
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
    setTotal(0);
    void fetchLogs(page, pageSize);
    return () => {
      requestId.current += 1;
    };
  }, [fetchLogs, refreshKey, page, pageSize]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section className="admin-card" aria-labelledby="admin-logs">
      <div className="admin-card-heading">
        <div>
          <h2 id="admin-logs">操作日志</h2>
          <p>点击失败状态查看原因。未记录的状态或耗时显示为「—」。</p>
        </div>
      </div>
      <div className="admin-log-toolbar">
        <div className="admin-range" aria-label="日志类别">
          {kinds.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              onClick={() => {
                setKind(value);
                setPage(1);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          className="admin-search"
          onSubmit={(event) => {
            event.preventDefault();
            setAppliedQuery(query.trim());
            setPage(1);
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
              <th scope="col">操作</th>
              <th scope="col">状态</th>
              <th scope="col">耗时</th>
              <th scope="col">IP</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((row) => (
              <tr key={row.id}>
                <td className="admin-log-time">{formatTime(row.created_at)}</td>
                <td>{row.username || "—"}</td>
                <td>{auditActionLabels[row.action] || row.action}</td>
                <td>
                  {row.status === "failed" ? (
                    <details className="audit-failure">
                      <summary>失败</summary>
                      <p>{row.reason}</p>
                      {row.requestId && <small>请求 ID {row.requestId}</small>}
                    </details>
                  ) : row.status === "ok" ? <span className="audit-success">成功</span> : "—"}
                </td>
                <td>{row.durationMs == null ? "—" : row.durationMs < 1000 ? row.durationMs + " ms" : (row.durationMs / 1000).toFixed(1) + " s"}</td>
                <td className="admin-log-ip">{row.ip || "—"}</td>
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
        <span className="admin-log-count">
          共 {total} 条 · 第 {page} / {pageCount} 页
        </span>
        <div className="admin-log-controls">
          <label className="admin-log-size">
            每页
            <select
              value={pageSize}
              aria-label="每页条数"
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
            >
              {pageSizes.map((size) => (
                <option key={size} value={size}>
                  {size} 条
                </option>
              ))}
            </select>
          </label>
          <div className="admin-log-pager">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              上一页
            </button>
            <button
              type="button"
              disabled={loading || page >= pageCount}
              onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
            >
              下一页
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
