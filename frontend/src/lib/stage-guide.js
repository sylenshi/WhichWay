// Older snapshots and timeouts may have a usable card but no separate plan.
export function cardGuide(card, label) {
  if (!card) return null;
  const first = card.kind === "cloze-set" ? card.questions?.[0] : card;
  const action = card.kind === "choice" && card.purpose !== "fact";
  const focus = first?.focus === "decision-goal" ? "决策目标" : first?.focus;
  const topic = [card.title, focus, label].find(value =>
    typeof value === "string" && value.length > 1 && value.length <= 36 && !/^[a-z0-9_-]+$/i.test(value));
  if (!topic && !first?.question) return null;
  return {
    current: topic || (action ? "比较当前方案" : "核实关键条件"),
    next: action ? "对照已确认的条件，选出本阶段要采取的行动" :
      topic ? "补充「" + topic + "」的实际情况，标明仍不确定的部分" : "回答当前问题，标明仍不确定的部分",
  };
}
