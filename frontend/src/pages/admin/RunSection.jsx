import { scenarios } from "./scenarios.js";

const seconds = (ms) => (ms == null ? "—" : (ms / 1000).toFixed(1) + " 秒");

export function RunSection({ run, saved, workspaces, open }) {
  const batch = run.live || saved;
  const rows = batch?.rows || [];
  const done = rows.filter((row) => row.workspaceId);
  const cards = rows.filter((row) => row.first != null);
  const average = cards.length ? cards.reduce((sum, row) => sum + row.first, 0) / cards.length : null;
  return (
    <section className="admin-card">
      <div className="admin-card-heading">
        <div>
          <h2>多轮决策跑测</h2>
        </div>
        <button className="admin-primary" type="button" disabled={run.running} onClick={run.start}>
          {run.running ? "正在跑测…" : "开始跑测"}
        </button>
      </div>
      {run.error && <p role="alert">{run.error}</p>}
      {batch ? (
        <>
          <dl className="run-metrics" role="status">
            <div>
              <dt>状态</dt>
              <dd>{run.running ? "运行中" : done.length === rows.length ? "已结束" : "部分已保存"}</dd>
              <dd className="run-metric-sub">{new Date(batch.started).toLocaleString("zh-CN")}</dd>
            </div>
            <div>
              <dt>已保存</dt>
              <dd>
                {done.length}/{rows.length}
              </dd>
            </div>
            <div>
              <dt>完整跑完</dt>
              <dd>{done.filter((r) => !r.error).length}</dd>
            </div>
            <div>
              <dt>异常</dt>
              <dd className={done.some((r) => r.error) ? "run-metric-warn" : undefined}>
                {done.filter((r) => r.error).length}
              </dd>
            </div>
            <div>
              <dt>平均首卡</dt>
              <dd>{seconds(average)}</dd>
            </div>
            <div>
              <dt>累计用时</dt>
              <dd>{seconds(batch.elapsed)}</dd>
            </div>
          </dl>
          <div className="admin-table-wrap">
            <table className="admin-event-table">
              <thead>
                <tr>
                  {["场景", "状态", "首卡", "各轮耗时（秒）", "场景总耗时"].map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => {
                  const exists = row.workspaceId && workspaces.some((w) => w.id === row.workspaceId && !w.archived);
                  return (
                    <tr key={row.name}>
                      <td>
                        {exists ? (
                          <button className="run-link" onClick={() => open(row.workspaceId)}>
                            {row.name}
                          </button>
                        ) : (
                          row.name
                        )}
                      </td>
                      <td>
                        {row.error
                          ? "第 " + row.times.length + " 轮 · " + row.error
                          : row.workspaceId
                            ? "完成"
                            : run.running && i === done.length
                              ? "第 " + Math.min(row.count, row.times.length + 1) + " 轮"
                              : run.running
                                ? "等待"
                                : "—"}
                      </td>
                      <td>{seconds(row.first)}</td>
                      <td>{row.times.map((t) => (t / 1000).toFixed(1)).join(" / ") || "—"}</td>
                      <td>{seconds(row.ms)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <ol className="run-scenarios">
          {scenarios.map(({ name, turns }, index) => (
            <li key={name}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              {name}
              <small>{turns.length} 轮</small>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
