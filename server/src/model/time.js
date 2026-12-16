import { AsyncLocalStorage } from "node:async_hooks";

const relative =
  /(?:去年|今年|明年|后年)(?:[ ]{0,2}(?:1[0-2]|0?[1-9]|十一|十二|[一二三四五六七八九十])月)?|上个月|这个月|下个月|今天|明天|后天|昨天/g;

function timeExpressions(text) {
  return String(text || "").match(relative) || [];
}

const clock = new AsyncLocalStorage();
const day = 86400000;
const zone = "Asia/Shanghai";
const formatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: zone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function local(instant) {
  return formatter.format(instant);
}
function dateOf(instant) {
  return local(instant).slice(0, 10);
}

// 只转换到原话给出的精度，月份不能补成某一天的截止日期。
function resolve(expression, date) {
  const [year, month] = date.split("-").map(Number);
  const months = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];
  const offset = { 去年: -1, 今年: 0, 明年: 1, 后年: 2 }[expression.slice(0, 2)];
  if (offset !== undefined) {
    const m = expression.slice(2, -1).trim();
    return String(year + offset) + (m ? "-" + String(Number(m) || months.indexOf(m) + 1).padStart(2, "0") : "");
  }
  const delta = { 上个月: -1, 这个月: 0, 下个月: 1 }[expression];
  if (delta !== undefined) return new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 7);
  return new Date(Date.parse(date) + day * { 昨天: -1, 今天: 0, 明天: 1, 后天: 2 }[expression])
    .toISOString()
    .slice(0, 10);
}

export function buildTimeContext({ workspace = {}, trigger = {} }, now = new Date()) {
  const today = dateOf(now);
  const valid = (value) =>
    typeof value === "string" &&
    Number.isFinite(Date.parse(value)) &&
    Date.parse(value) <= now.getTime() + 60000 &&
    dateOf(Date.parse(value)) <= today;
  const ago = (date) => (Date.parse(today) - Date.parse(date)) / day;
  const chat = workspace.chat || [];
  const nodes = workspace.nodes || [];
  const currentChat =
    trigger.type === "chat" && !trigger.openPanel && chat.at(-1)?.who === "you" && chat.at(-1).text === trigger.text;
  // 跨日重试时，已提交的答案仍然算上次推进。
  const lastConfirmed = nodes.at(-1)?.confirmedAt;
  const currentNode =
    ["choice-confirm", "choice-answer", "cloze-answer", "fact-batch"].includes(trigger.type) &&
    valid(lastConfirmed) &&
    dateOf(Date.parse(lastConfirmed)) === today;
  const stageAnswers = workspace.decisionStage?.answers || [];
  const submitted =
    trigger.type === "fact-batch"
      ? trigger.answers?.length
      : ["choice-answer", "cloze-answer"].includes(trigger.type)
        ? 1
        : 0;
  const priorTimes = [
    ...chat
      .slice(0, currentChat ? -1 : undefined)
      .filter((m) => m.who === "you")
      .map((m) => m.sentAt),
    ...nodes.slice(0, currentNode ? -1 : undefined).map((n) => n.confirmedAt),
    ...stageAnswers.slice(0, submitted ? -submitted : undefined).map((a) => a.answeredAt),
  ].filter(valid);
  const created = valid(workspace.createdAt) ? dateOf(Date.parse(workspace.createdAt)) : null;
  const previous = priorTimes.length ? dateOf(Math.max(...priorTimes.map((value) => Date.parse(value)))) : null;
  const references = new Set();
  function add(text, at) {
    if (!valid(at)) return;
    const date = dateOf(Date.parse(at));
    for (const expression of timeExpressions(text))
      references.add(date + " " + expression + "=" + resolve(expression, date));
  }
  for (const item of workspace.timeMentions || []) add(item.expression, item.sentAt);
  for (const node of nodes) {
    add(node.rationale, node.confirmedAt);
    add(node.choice, node.confirmedAt);
    for (const answer of node.answers || []) add(answer.value, answer.answeredAt || node.confirmedAt);
  }
  for (const answer of stageAnswers) add(answer.value, answer.answeredAt);
  for (const msg of chat) if (msg.who === "you") add(msg.text, msg.sentAt);
  return {
    timeZone: zone,
    now: local(now),
    today,
    ...(created && { created, elapsedDays: ago(created) }),
    ...(previous && { previousActivity: previous, daysSincePrevious: ago(previous) }),
    ...(nodes.length && {
      nodeDates: nodes.map((n) => (valid(n.confirmedAt) ? local(Date.parse(n.confirmedAt)) : null)),
    }),
    ...(references.size && { relativeDates: [...references].slice(-16) }),
  };
}

// 一轮内所有并行任务和重试共享服务器时钟。系统消息只接收格式化日期和白名单时间词。
export function withDecisionTime(request, run, now = new Date()) {
  return clock.run(buildTimeContext(request, now), run);
}

export function timeInstructions() {
  const context = clock.getStore() || buildTimeContext({});
  return [
    "时间上下文（北京时间，自然日差，nodeDates 按当前分支节点顺序）" + JSON.stringify(context),
    "相对时间按原消息 sentAt、回答 answeredAt 或节点 confirmedAt 解读，历史目标不得随今天漂移。当前新输入才使用今天，旧记录缺日期且影响判断时先核实。用明确年月保存目标和计划，不虚构具体日期，区分准备、投递、面试、入职。",
    "跨日续聊时按剩余时间调整优先级，仅核实可能已变化的重要条件。检索和引用要核对目标年份、批次、截止日与政策有效期，retrievedAt 只是查阅时间，过期资料不能证明当前要求。仅在与任务有关时提及时间。",
  ].join("\n");
}
