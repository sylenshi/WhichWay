import { useEffect, useState } from "react";
import { adminFetch, auditActionLabels, formatTime } from "./shared.js";

const labels = {
  start: "请求开始", finish: "请求结束", "agent-generation": "Agent 生成", "model-call": "模型请求",
  "research-policy": "检索策略", "research-decision": "检索执行", "research-skip": "跳过检索",
  research: "检索", "draft-search": "草案资料", "cold-agent-fallback": "Agent 回退",
  "cold-fallback": "开场兜底", "draft-retry": "重试草案", "opening-research-fallback": "资料整理回退",
};
const reasons = {
  offline: "用户要求不联网", unconfigured: "未配置检索", evidence: "查证需求", exploration: "早期探索",
  "agent-choice": "模型自主判断", "prior-sources": "已有资料，模型自主判断", "empty-query": "工具未提供关键词",
  "no-call": "模型未调用工具", "no-result": "未取得工具结果", called: "已调用", disabled: "工具关闭",
  reuse: "复用本轮资料", supplement: "补查资料", "no-intent": "未命中查证意图", attachment: "带附件", guidance: "引导流程",
};
const seconds = (ms) => ms == null ? "—" : (ms / 1000).toFixed(2) + " 秒";
const abnormal = (e) => /fallback|retry/.test(e.event) || e.syntax ||
  (e.outcome && !["ok", "empty", "skipped"].includes(e.outcome));

function Trace({ trace: { id, events } }) {
  const start = events[0];
  const finish = events.find((e) => e.event === "finish");
  const round = events.find((e) => e.round)?.round;
  const searched = events.some((e) => e.event === "research");
  const status = events.some(abnormal) ? "异常或重试" : finish ? "完成" : "未见结束";
  return (
    <details className="admin-trace">
      <summary>
        <span>{formatTime(Date.parse(start.time))}</span>
        <strong>{round ? "开场第 " + round + " 轮" : auditActionLabels[start.trigger] || start.trigger || "编排"}</strong>
        <span>{searched ? "已检索" : "无检索记录"} · 引用 {finish?.citedCount ?? "—"} / {finish?.sourceCount ?? "—"}</span>
        <span>{seconds(finish?.durationMs)}</span>
        <b className={events.some(abnormal) ? "trace-alert" : ""}>{status}</b>
      </summary>
      <small>请求 ID {id}</small>
      <ol>
        {events.map(({ time, event, durationMs, reason, trigger, revision, formed, ...data }, index) => (
          <li key={index}>
            <strong>{new Date(time).toLocaleTimeString("zh-CN", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3 })} · {labels[event] || event}</strong>
            <span>{reason && (reasons[reason] || reason)} {durationMs != null && seconds(durationMs)}</span>
            <code>{Object.entries({ ...data, ...(event === "start" && { trigger, revision, formed }) })
              .filter(([, value]) => value != null).map(([key, value]) => key + "=" + value).join("  ")}</code>
          </li>
        ))}
      </ol>
    </details>
  );
}

export function UsageSection() {
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState("全部");
  const [traces, setTraces] = useState([]);
  const [message, setMessage] = useState("正在读取调用记录…");
  useEffect(() => {
    const controller = new AbortController();
    setMessage("正在读取调用记录…");
    adminFetch("/traces", { signal: controller.signal }).then(({ traces }) => {
      if (controller.signal.aborted) return;
      setTraces(traces);
      setMessage("");
    }).catch(() => {
      if (!controller.signal.aborted) setMessage("读取失败，请刷新重试。");
    });
    return () => controller.abort();
  }, [refresh]);
  const rows = traces.filter(({ events }) => filter === "全部" ||
    (filter === "异常或重试" ? events.some(abnormal) : events.some((e) => e.event === "research-policy") &&
      !events.some((e) => e.event === "research")));
  return (
    <section className="admin-card" aria-labelledby="admin-usage">
      <div className="admin-card-heading">
        <div>
          <h2 id="admin-usage">调用详情</h2>
          <p>最近 100 次编排请求，展开查看各阶段。引用数按本轮不同来源统计，分母为返回的资料数。</p>
        </div>
        <button onClick={() => setRefresh((n) => n + 1)}>刷新</button>
      </div>
      <div className="admin-range">
        {["全部", "异常或重试", "无检索记录"].map((key) => (
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{key}</button>
        ))}
      </div>
      {message || !rows.length ? <p role="status">{message || "暂无符合条件的请求"}</p> :
        rows.map((trace) => <Trace key={trace.id} trace={trace} />)}
    </section>
  );
}
