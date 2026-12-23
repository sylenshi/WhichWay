import { Component, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { DecisionSheet } from "../../decision/DecisionSheet.jsx";
import { InlineCitations, ResearchSources } from "../../documents/SourceLibrary.jsx";
import { restoreDecision } from "../../state/persistence.js";
import { workspaceAtDecision } from "../../lib/decision-history.js";
import { reducer } from "../../state/index.js";
import { adminFetch, formatTime } from "./shared.js";

const statuses = ["前期梳理", "进行中", "已生成纪要", "已完成", "已归档", "用户已删除"];

class PreviewBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <p role="alert">该决策数据不完整，暂时无法展示。</p> : this.props.children;
  }
}

export function DecisionPreview({ workspace, username }) {
  const [current, setCurrent] = useState(() => restoreDecision(workspace));
  const [node, setNode] = useState(null);
  const shown = workspaceAtDecision(current, node);
  // 只允许在预览副本中切换暂存分支，不接入应用的保存队列或模型请求。
  function previewAction(type, payload) {
    if (type !== "ACTIVATE_BRANCH_DRAFT") return;
    setCurrent(w => reducer({
      activeWorkspaceId: w.id, workspaces: [{ ...w, archived: false }],
    }, { type, payload }).workspaces[0]);
  }
  return (
    <div className={current.formed ? "decision-preview" : "decision-preview chat-only"}>
      {current.formed && (
        <div className="preview-sheet decision-view">
          <DecisionSheet key={node || current.draftBaseId || "current"} workspace={shown}
            historyWorkspace={{ ...current, adminPreview: true }} selectedNodeId={node}
            onViewNode={setNode} readOnly send={previewAction} />
        </div>
      )}
      <aside className="preview-chat" aria-label="决策对话">
        <h2>{current.formed ? "决策对话" : current.title}</h2>
        {!shown.chat?.length && <p>该阶段暂无对话</p>}
        {shown.chat?.map((message, index) => (
          <article key={message.id || index}>
            <strong>{message.who === "you" ? username : "小径 AI"}</strong>
            <p>{message.text}</p>
            {message.attachment?.name && <small>附件 · {message.attachment.name}</small>}
            <InlineCitations workspace={shown} ids={message.citedIds} />
            <ResearchSources sources={message.sources} />
          </article>
        ))}
      </aside>
    </div>
  );
}

function Detail({ item, back }) {
  const [workspace, setWorkspace] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ accountId: item.accountId, id: item.id });
    if (item.retainedId) params.set("retainedId", item.retainedId);
    adminFetch("/decisions?" + params, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setWorkspace(data.workspace); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [item]);
  return (
    <section>
      <div className="preview-heading">
        <button onClick={back}><ArrowLeft size={15} />返回列表</button>
        <strong>{item.username}</strong>
        <span>{item.status} · 只读</span>
      </div>
      {workspace ? (
        <PreviewBoundary><DecisionPreview workspace={workspace} username={item.username} /></PreviewBoundary>
      ) : <p role="status">{error || "正在读取决策…"}</p>}
    </section>
  );
}

export function DecisionsSection() {
  const [input, setInput] = useState("");
  const [filters, setFilters] = useState({ query: "", status: "", page: 1 });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [item, setItem] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    adminFetch("/decisions?" + new URLSearchParams(filters), { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [filters]);

  if (item) return <Detail item={item} back={() => setItem(null)} />;
  const pages = Math.max(1, Math.ceil((data?.total || 0) / 20));
  return (
    <section className="admin-card">
      <div className="admin-log-toolbar">
        <label className="admin-log-size">决策状态
          <select value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value, page: 1 })}>
            <option value="">全部</option>
            {statuses.map(status => <option key={status}>{status}</option>)}
          </select>
        </label>
        <form className="admin-search" onSubmit={e => {
          e.preventDefault();
          setFilters({ ...filters, query: input.trim(), page: 1 });
        }}>
          <input type="search" value={input} onChange={e => setInput(e.target.value)}
            placeholder="用户名或决策名称" aria-label="用户名或决策名称" />
          <button>搜索</button>
        </form>
      </div>
      <div className="admin-table-wrap">
        <table className="admin-log-table">
          <thead><tr><th>用户</th><th>决策名称</th><th>状态</th><th>更新时间</th></tr></thead>
          <tbody>
            {data?.decisions.map(row => (
              <tr key={row.retainedId ? "deleted:" + row.retainedId : row.accountId + ":" + row.id}>
                <td>{row.username}</td>
                <td><button className="decision-link" onClick={() => setItem(row)}>{row.title}</button></td>
                <td>{row.status}</td>
                <td className="admin-log-time">{formatTime(row.updatedAt)}</td>
              </tr>
            ))}
            {!data?.decisions.length && <tr><td className="admin-empty-cell" colSpan={4}>
              {error || (data ? "暂无符合条件的决策" : "正在读取决策…")}
            </td></tr>}
          </tbody>
        </table>
      </div>
      {data && <div className="admin-log-footer">
        <span>共 {data.total} 项 · 第 {data.page} / {pages} 页</span>
        <div className="admin-log-pager">
          <button disabled={data.page <= 1} onClick={() => setFilters({ ...filters, page: data.page - 1 })}>上一页</button>
          <button disabled={data.page >= pages} onClick={() => setFilters({ ...filters, page: data.page + 1 })}>下一页</button>
        </div>
      </div>}
    </section>
  );
}
