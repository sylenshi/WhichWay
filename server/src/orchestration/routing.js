import { modelFor } from "../model/env.js";
import { coldTurns } from "../../../shared/cold-start.mjs";

const evidenceNeed =
  /查证|核实|搜索|检索|最新|政策|截止|官网|要求|门槛|薪资|学费|排名|分数线|数据来源|招聘信息|查一下|帮我查|查查|搜一下|查一查|报名|录取|分数|多少钱|什么时候|待遇|就业率|查资料|联网|验证|口碑|申请条件/;
const complex = /综合分析|深入|权衡|取舍|冲突|利弊|推荐|比较|对比|怎么选|风险|总结|纪要|收尾/;

export function needsResearch({ trigger: t }) {
  if (t.type === "chat") {
    if (/不需要查|不用查|不要联网|无需搜索/.test(t.text)) return false;
    return !!t.context || evidenceNeed.test(t.text);
  }
  if (["choice-confirm", "guide-start", "resume"].includes(t.type)) return true;
  return (t.answers || [t]).some((a) => a.focus === "decision-goal" || evidenceNeed.test(a.value || ""));
}

export function routeModel(request, standard) {
  const { trigger: t, workspace: w } = request;
  if (["research", "summary"].includes(t.type) || (t.advice && w.card?.kind !== "cloze-set"))
    return modelFor(standard, "strong");
  if (!w.formed && !t.openPanel && coldTurns(w) < 2 && !w.attachments?.length) return modelFor(standard, "light");
  const text = [t.text, t.value, t.choiceLabel, ...(t.answers || []).map((a) => a.value)].join(" ");
  if (
    w.formed &&
    (complex.test(text) ||
      text.length > 600 ||
      w.attachments?.length ||
      t.type === "choice-confirm" ||
      (t.type === "chat" && needsResearch(request)) ||
      (w.candidates?.length >= 3 && w.criteria?.filter((c) => c.hardLine).length >= 2))
  )
    return modelFor(standard, "strong");
  if (!w.formed && !w.attachments?.length && text.length < 400 && standard.reasoningEffort !== "off")
    return { ...standard, reasoningEffort: "low" };
  return ["high", "xhigh", "max"].includes(standard.reasoningEffort)
    ? { ...standard, reasoningEffort: "medium" }
    : standard;
}
