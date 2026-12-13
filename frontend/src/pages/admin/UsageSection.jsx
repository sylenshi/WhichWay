export function UsageSection() {
  return (
    <section className="admin-card admin-placeholder" aria-labelledby="admin-usage">
      <span className="admin-placeholder-badge">规划中</span>
      <h2 id="admin-usage">调用详情</h2>
      <p>
        这里将逐步提供跨用户的调用追踪。当前先保留入口，待决策流程完全定型后再设计记录结构，避免采集很快会变化的数据。
      </p>
      <div className="admin-placeholder-scope">
        <h3>预定追踪范围</h3>
        <ul>
          <li>每次编排的触发类型、输入摘要与最终结果</li>
          <li>每步模型调用的档位、模型、时延、tokens 与费用</li>
          <li>检索来源、引用与用户采纳情况</li>
          <li>校验失败、重试过程与最终合并结果</li>
        </ul>
      </div>
      <p className="admin-placeholder-note">本阶段不采集决策正文；操作日志和积分流水已可用于核对基础使用情况。</p>
    </section>
  );
}
