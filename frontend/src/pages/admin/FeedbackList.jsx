import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { adminFetch, formatTime } from "./shared.js";

export function FeedbackList({ onBack }) {
  const [input, setInput] = useState("");
  const [filters, setFilters] = useState({ query: "", page: 1 });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setData(null);
    setError("");
    adminFetch("/feedback?" + new URLSearchParams(filters), { signal })
      .then(result => { if (!signal.aborted) setData(result); })
      .catch(err => { if (!signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [filters]);

  return (
    <section className="admin-card" aria-labelledby="admin-feedback-title">
      <div className="admin-card-heading">
        <h2 id="admin-feedback-title">用户反馈</h2>
        <button type="button" className="admin-feedback-link" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden="true" />返回用户列表
        </button>
      </div>
      <form className="admin-search" onSubmit={event => {
        event.preventDefault();
        setFilters({ query: input.trim(), page: 1 });
      }}>
        <input type="search" value={input} onChange={event => setInput(event.target.value)}
          placeholder="用户名或反馈内容" aria-label="用户名或反馈内容" />
        <button type="submit">搜索</button>
      </form>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data?.feedback.length ? (
        <p className="admin-empty-cell" role="status">
          {!data ? "正在读取反馈…" : filters.query ? "没有匹配的反馈" : "暂无用户反馈"}
        </p>
      ) : (
        <>
          {data.feedback.map(item => (
            <article key={item.id} className="admin-feedback-item">
              <header><strong>{item.username}</strong><time>{formatTime(item.createdAt)}</time></header>
              <p>{item.message}</p>
            </article>
          ))}
          <div className="admin-log-footer">
            <span>共 {data.total} 条 · 第 {data.page} / {data.pages} 页</span>
            <div className="admin-log-pager">
              <button disabled={data.page <= 1} onClick={() => setFilters({ ...filters, page: data.page - 1 })}>上一页</button>
              <button disabled={data.page >= data.pages} onClick={() => setFilters({ ...filters, page: data.page + 1 })}>下一页</button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
