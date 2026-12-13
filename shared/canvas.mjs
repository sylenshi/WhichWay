export const templates = {
  matrix: "多维对比表",
  tradeoff: "得失分析图",
  fork: "条件分支图",
  timeline: "时间规划图",
  factors: "因素拆解图",
  risks: "风险与待核实清单",
};

export function availableTemplates(w) {
  const count = w.candidates?.length || 0;
  const dimensions = w.criteria?.length || 0;
  const context = JSON.stringify([
    w.title,
    w.goal,
    w.card,
    w.decisionStage?.answers,
    w.criteria,
    w.cells,
    w.background?.findings,
    w.candidates,
    w.chat?.slice(-4),
  ]);
  const time = /\d{4}[-年/.]|\d{1,2}月|截止|到期|之前|之后|先.{1,26}再|下周|本周|下个月|明年|今年|\d+[天周]/.test(
    context,
  );
  const conditional = /如果|若|否则|一旦|是否|失败|成功|前提|满足条件|取决于/.test(context);
  return Object.keys(templates).filter(
    (type) =>
      ({
        matrix: count >= 2 && dimensions > 0,
        tradeoff: count >= 2 || /取舍|代价|放弃|得失|冲突/.test(context),
        fork: conditional || count >= 2,
        timeline: time,
        factors: Boolean(w.goal || dimensions || w.card || count),
        risks: Boolean(count || dimensions || w.goal || w.card),
      })[type],
  );
}

export function matrixCanvas(title = templates.matrix) {
  return { version: 2, template: "matrix", title, items: [], consulted: [] };
}

// 只复用能在本次公开资料中找到原始 ID 的发现，不把整个检索池当作引用。
export function evidenceFallback(workspace, sources) {
  if (workspace.candidates?.length >= 2 && workspace.criteria?.length)
    return matrixCanvas(workspace.visualization?.title || templates.matrix);
  const ids = new Set(sources.map((source) => source.id));
  const items = (workspace.background?.findings || []).flatMap(({ text, sourceIds }, index) => {
    const refs = [...new Set((sourceIds || []).filter((id) => ids.has(id)))];
    return refs.length && text ? [{ label: "背景发现 " + (index + 1), text, basis: "inference", refs }] : [];
  });
  if (!items.length) {
    for (const s of sources) {
      const text = (s.excerpt || s.text || "").trim();
      if (!text) continue;
      items.push({ label: s.title, text: text.length > 200 ? text.slice(0, 200) + "…" : text, basis: "pending", refs: [s.id] });
      if (items.length === 3) break;
    }
  }
  if (!items.length) return null;
  return {
    version: 2, fallback: true, template: "factors",
    title: "已有公开资料", items,
    consulted: [...new Set(items.flatMap((item) => item.refs))],
  };
}
