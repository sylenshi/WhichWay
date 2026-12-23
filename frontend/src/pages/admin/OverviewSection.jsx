import { useEffect, useState } from "react";
import { Activity, ChartColumn, Coins, Users, Wallet } from "lucide-react";
import { adminFetch, formatCredits, formatTokens, tierLabels } from "./shared.js";
import { buildDailySeries, localDayLabel, tokenChart } from "./charts.js";

const ranges = [
  [7, "近 7 天"],
  [30, "近 30 天"],
  [90, "近 90 天"],
];
const tokenKinds = [
  ["input", "输入 tokens"],
  ["cached", "缓存 tokens"],
  ["output", "输出 tokens"],
];

export function OverviewSection({ overview, onRefresh, say }) {
  const [days, setDays] = useState(7);
  const [usage, setUsage] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void onRefresh?.().catch((error) => say(error.message));
  }, [onRefresh, say]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setUsage(null);
    const tz = -new Date().getTimezoneOffset() * 60_000;
    adminFetch(`/usage?days=${days}&tz=${tz}`)
      .then((data) => {
        if (!cancelled) setUsage(data);
      })
      .catch((error) => {
        if (!cancelled) say(error.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [days, say]);

  const totals = (usage?.days || []).reduce(
    (sum, row) => ({
      calls: sum.calls + row.calls,
      input: sum.input + row.input,
      cached: sum.cached + row.cached,
      output: sum.output + row.output,
      cost: sum.cost + row.cost,
    }),
    { calls: 0, input: 0, cached: 0, output: 0, cost: 0 },
  );
  const series = usage ? buildDailySeries(usage.days, usage.firstIndex, days) : [];
  const chart = usage ? tokenChart(series) : null;
  const hasUsage = totals.calls > 0 || totals.input + totals.output > 0;
  const labelEvery = Math.max(1, Math.ceil(series.length / 7));

  return (
    <div className="admin-section-stack">
      <section aria-label="站内情况概览">
        <dl className="admin-stats admin-site-stats">
          <div>
            <dt><Users aria-hidden="true" />用户数</dt>
            <dd>{overview?.users ?? "…"}</dd>
          </div>
          <div>
            <dt><Wallet aria-hidden="true" />用户总余额</dt>
            <dd>{overview ? formatCredits(overview.credits) : "…"} <small>积分</small></dd>
          </div>
          <div>
            <dt><Coins aria-hidden="true" />今日消耗</dt>
            <dd>{overview ? formatCredits(overview.todayCost) : "…"} <small>积分</small></dd>
          </div>
          <div>
            <dt><Activity aria-hidden="true" />今日调用</dt>
            <dd>{overview?.todayCalls ?? "…"} <small>次</small></dd>
          </div>
        </dl>
      </section>

      <section className="admin-card" aria-labelledby="admin-token-overview">
        <div className="admin-card-heading admin-token-heading">
          <div>
            <h2 id="admin-token-overview"><ChartColumn size={21} aria-hidden="true" />Token 概览</h2>
            <p>按本地日期统计每日用量</p>
          </div>
          <div className="admin-range" aria-label="统计时间范围">
            {ranges.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={days === value}
                onClick={() => setDays(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <dl className="admin-stats admin-token-stats">
          {tokenKinds.map(([key, label]) => (
            <div key={key}>
              <dt><i className={`admin-token-${key}`} aria-hidden="true" />{label}</dt>
              <dd>{loading ? "…" : formatTokens(totals[key])}</dd>
            </div>
          ))}
          <div>
            <dt>调用次数</dt>
            <dd>{loading ? "…" : `${totals.calls} 次`}</dd>
          </div>
        </dl>
        <p className="admin-chart-summary">
          {loading ? "正在读取用量…" : `所选时段共消耗 ${formatCredits(totals.cost)} 积分。`}
        </p>

        {loading ? (
          <p className="admin-empty">正在加载图表…</p>
        ) : hasUsage && chart ? (
          <div className="admin-chart-wrap">
            <svg
              className="admin-chart-svg"
              viewBox={`0 0 ${chart.width} ${chart.height}`}
              role="img"
              aria-label={`最近 ${days} 天每日 token 用量堆叠柱状图`}
            >
              {chart.ticks.map((tick) => (
                <g key={tick.value}>
                  <line
                    className="admin-chart-grid"
                    x1={chart.margin.left}
                    x2={chart.width - chart.margin.right}
                    y1={tick.y}
                    y2={tick.y}
                  />
                  <text x={chart.margin.left - 8} y={tick.y + 4} textAnchor="end">
                    {formatTokens(tick.value)}
                  </text>
                </g>
              ))}
              {chart.bars.map((bar, index) => {
                const date = localDayLabel(bar.dayIndex, usage.tzOffsetMs);
                return (
                  <g key={bar.dayIndex}>
                    <title>
                      {`${date}\n输入 ${formatTokens(bar.input)} · 缓存 ${formatTokens(bar.cached)} · 输出 ${formatTokens(bar.output)}\n调用 ${bar.calls} 次 · 消耗 ${formatCredits(bar.cost)} 积分`}
                    </title>
                    {bar.segments
                      .filter((segment) => segment.value > 0)
                      .map((segment) => (
                        <rect
                          key={segment.key}
                          className={`admin-token-${segment.key}`}
                          x={bar.x}
                          y={segment.y}
                          width={bar.width}
                          height={segment.height}
                          rx="1.5"
                        />
                      ))}
                    {index % labelEvery === 0 && (
                      <text x={bar.x + bar.width / 2} y={chart.height - 10} textAnchor="middle">
                        {date}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            <div className="admin-chart-legend" aria-label="图例">
              {tokenKinds.map(([key, label]) => (
                <span key={key}>
                  <i className={`admin-token-${key}`} aria-hidden="true" />
                  {label.replace(" tokens", "")}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <p className="admin-empty">所选时段暂无模型调用。</p>
        )}

        <div className="admin-table-wrap">
          <table className="admin-model-table">
            <caption>模型分布（所选时段）</caption>
            <thead>
              <tr>
                <th scope="col">档位</th>
                <th scope="col">模型</th>
                <th scope="col">次数</th>
                <th scope="col">输入</th>
                <th scope="col">缓存</th>
                <th scope="col">输出</th>
                <th scope="col">消耗积分</th>
              </tr>
            </thead>
            <tbody>
              {(usage?.models || []).map((row, index) => (
                <tr key={`${row.model || "unknown"}-${row.tier}-${index}`}>
                  <td>{tierLabels[row.tier] || row.tier || "—"}</td>
                  <td className="admin-model-name">{row.model || "未记录"}</td>
                  <td>{row.calls}</td>
                  <td>{formatTokens(row.input)}</td>
                  <td>{formatTokens(row.cached)}</td>
                  <td>{formatTokens(row.output)}</td>
                  <td>{formatCredits(row.cost)}</td>
                </tr>
              ))}
              {!loading && !(usage?.models || []).length && (
                <tr>
                  <td colSpan={7} className="admin-empty-cell">
                    暂无模型用量
                  </td>
                </tr>
              )}
              {loading && (
                <tr>
                  <td colSpan={7} className="admin-empty-cell">
                    正在加载…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
