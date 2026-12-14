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
          <p>
            依次执行 {scenarios.length} 个场景，共 {scenarios.reduce((sum, s) => sum + s.turns.length, 0)}{" "}
            轮。每个场景结束后保存到「我的决策」。
          </p>
          <p>会调用真实模型和检索服务，可能产生费用。运行期间请保持此标签页打开，勿刷新。</p>
        </div>
        <button type="button" disabled={run.running} onClick={run.start}>
          {run.running ? "正在跑测…" : "开始跑测"}
        </button>
      </div>
      {run.error && <p role="alert">{run.error}</p>}
      {batch ? (
        <>
          <p role="status" className="run-summary">
            {new Date(batch.started).toLocaleString("zh-CN")} ·{" "}
            {run.running ? "运行中" : done.length === rows.length ? "已结束" : "部分已保存"}
            {" · "}已保存 {done.length}/{rows.length} · 完整跑完 {done.filter((r) => !r.error).length} · 异常{" "}
            {done.filter((r) => r.error).length} · 平均首卡 {seconds(average)} · 累计用时 {seconds(batch.elapsed)}
          </p>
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
          <p className="run-summary">
            点击场景查看决策。首卡计时到首张卡片生成，首轮耗时还包含后续补查。这里只保留最近一批时延。
          </p>
        </>
      ) : (
        <p className="run-summary">{scenarios.map((s) => s.name).join(" · ")}</p>
      )}
    </section>
  );
}
