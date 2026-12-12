import { Button } from "@heroui/react";
import { Sparkles } from "lucide-react";

export function InsightCard({ insight, onAccept, onDismiss }) {
  if (!insight || insight.status === "已忽略") return null;
  const done = insight.status === "已记下";
  const stale = insight.status === "已失效";
  if (insight.crystallize) {
    return (
      <div className="draft-artifact">
        <div className="draft-head">
          <span className="draft-badge">
            <Sparkles size={12} /> {insight.crystallize === "foundation" ? "可以开启这场决策" : "长程陪跑路线图"}
          </span>
        </div>
        <strong className="draft-q">{insight.question}</strong>
        {Array.isArray(insight.pivots) && insight.pivots.length > 0 && (
          <div className="draft-pivots">
            {insight.pivots.map((item, idx) => (
              <div className="draft-pivot" key={idx}>
                <span>{item.label}</span>
                <p>{item.text}</p>
              </div>
            ))}
          </div>
        )}
        {done ? (
          <span className="insight-done">已开启决策面板</span>
        ) : (
          <div className="insight-actions">
            <Button size="sm" onPress={onAccept}>
              开启长程陪跑
            </Button>
            {onDismiss && (
              <Button size="sm" variant="tertiary" onPress={onDismiss}>
                继续聊聊
              </Button>
            )}
          </div>
        )}
      </div>
    );
  }
  const line = insight.reason || insight.apply?.cellSummary || insight.apply?.cellText || "将这条新信息记录到面板中。";
  const writeStatus = insight.apply?.cellStatus;
  const writeSummary = insight.apply?.cellSummary || insight.apply?.cellText || "";
  const title = insight.apply?.addCandidate
    ? `新增方案 · ${insight.apply.addCandidate.name}`
    : insight.apply?.addCriterion
      ? `新增维度 · ${insight.apply.addCriterion.name}`
      : insight.apply?.candidateName && insight.apply?.criterionName
        ? `${insight.apply.candidateName} · ${insight.apply.criterionName}`
        : "更新到面板？";
  return (
    <div className="insight-card">
      <strong>{title}</strong>
      <p>{line}</p>
      {writeStatus ? (
        <p>
          确认后写入：{writeSummary ? `${writeSummary} · ` : ""}
          {writeStatus}
        </p>
      ) : null}
      {stale ? (
        <span className="insight-done">此格点已有新修改</span>
      ) : done ? (
        <span className="insight-done">{insight.sources?.length ? "已收录依据" : "已同步到面板"}</span>
      ) : (
        <div className="insight-actions">
          <Button size="sm" onPress={onAccept}>
            {insight.sources?.length ? "收录依据" : "同步更新"}
          </Button>
          <Button size="sm" variant="tertiary" onPress={onDismiss}>
            暂不更新
          </Button>
        </div>
      )}
    </div>
  );
}
