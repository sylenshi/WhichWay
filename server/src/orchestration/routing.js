import { modelFor } from "../model/env.js";
import { coldTurns } from "../../../shared/cold-start.mjs";

const evidenceNeed =
  /查证|核实|搜索|检索|最新|政策|截止|官网|要求|门槛|薪资|学费|排名|分数线|数据来源|招聘信息|查一下|帮我查|查查|搜一下|查一查|报名|录取|分数|多少钱|什么时候|待遇|就业率|查资料|联网|验证|口碑|申请条件/;
const implicitEvidence = /能否|是否|有没有|真的有|有无|能不能|可以|还在|听说|到底有|能直接|属实|是真的吗/;
const publicSubject =
  /开设|招生|招收|报考|直接报|报读|能报|可以报|全日制|非全|专业|项目|资格|适用|有效|条件限制|补贴|缴存|缴纳|公积金|社保|奖学金|学制|停招|免试/;

export function declinesResearch(text) {
  return /(?:不需要|不要|不用|无需|不必|禁止|别|不许|不准|不想|不)(?:再|去|帮我|进行|上网|公开|外部|额外|任何|在线|调用|做|先|用)*(?:联网|上网|查|搜|检索|核实|核验|验证)|只(?:按|根据|用|基于)(?:我给|我提供|现有|上述|以上|已知).{0,12}(?:算|分析|回答|比较)/.test(
    text,
  );
}

function asksForEvidence(text) {
  return (
    evidenceNeed.test(text) ||
    (implicitEvidence.test(text) && publicSubject.test(text)) ||
    /(?:能|可以)(?:直接)?报(?:吗|[？?])|还(?:开设|招收|招生|有效|适用)吗/.test(text)
  );
}

const complex = /综合分析|深入|权衡|取舍|冲突|利弊|推荐|比较|对比|怎么选|风险|总结|纪要|收尾/;

export function needsResearch({ trigger: t }) {
  if (t.type === "chat") {
    if (declinesResearch(t.text)) return false;
    return !!t.context || asksForEvidence(t.text);
  }
  if (["choice-confirm", "guide-start", "resume"].includes(t.type)) return true;
  const answers = t.answers || [t];
  return (
    !answers.some((a) => declinesResearch(a.value)) &&
    answers.some((a) => a.focus === "decision-goal" || asksForEvidence(a.value || ""))
  );
}

export function capEffort(env, ceiling) {
  const efforts = ["off", "low", "medium", "high", "xhigh", "max"];
  return efforts.indexOf(env.reasoningEffort) > efforts.indexOf(ceiling) ? { ...env, reasoningEffort: ceiling } : env;
}

export function routeModel(request, standard) {
  const { trigger: t, workspace: w } = request;
  if (t.type === "research" || (w.formed && t.type === "chat" && needsResearch(request) && !complex.test(t.text)))
    return capEffort(modelFor(standard, "strong"), "high");
  if (t.type === "summary" || (t.advice && w.card?.kind !== "cloze-set")) return modelFor(standard, "strong");
  if (!w.formed && !t.openPanel && coldTurns(w) < 2 && !w.attachments?.length) return modelFor(standard, "light");
  const text = [t.text, t.value, t.choiceLabel, ...(t.answers || []).map((a) => a.value)].join(" ");
  // 简短日程附带一句取舍说明时，仍按普通任务处理。其他复杂信号保留。
  const intent = t.type === "chat" && text.length < 120 && declinesResearch(text) && /日程|时间表|时间安排|小时|分钟/.test(text)
    ? text.replace(/(?:说明|解释|简述)(?:一下|其中的|你的)?取舍/g, "")
    : text;
  if (
    w.formed &&
    (complex.test(intent) ||
      text.length > 600 ||
      w.attachments?.length ||
      t.type === "choice-confirm" ||
      (w.candidates?.length >= 3 && w.criteria?.filter((c) => c.hardLine).length >= 2))
  )
    return modelFor(standard, "strong");
  if (!w.formed && !w.attachments?.length && text.length < 400 && standard.reasoningEffort !== "off")
    return { ...standard, reasoningEffort: "low" };
  return capEffort(standard, "medium");
}
