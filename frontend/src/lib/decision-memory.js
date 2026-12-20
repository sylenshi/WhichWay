import { contextLimit, entryLimit, memoryLimit } from "./memory-config.js";

// The only persisted decision settings are user choices, never a copy of the matched profile.
export function memorySettings(value = {}) {
  const ids = (list) =>
    Array.isArray(list)
      ? [...new Set(list.filter((id) => typeof id === "string" && id.length <= 80))].slice(0, memoryLimit)
      : [];
  return {
    disabled: value?.disabled === true,
    excluded: ids(value?.excluded),
    included: ids(value?.included),
    corrections: Object.fromEntries(
      Object.entries(value?.corrections || {})
        .filter(([id, text]) => id.length <= 80 && typeof text === "string" && text.trim() && text.length <= entryLimit)
        .slice(0, memoryLimit),
    ),
  };
}

const domains = [
  /求职|工作|实习|面试|校招|转行|投递|岗位|就业|跳槽|招聘|offer|薪资|职业|通勤|加班|双休|入职|上班/i,
  /升学|考研|本科|硕士|研究生|博士|院校|大学|留学|专业|学历|报考|读研|择校|高考|绩点|保研|申请|学费|上学/,
  /搬家|租房|买房|住处|房租|居住|房贷/,
];
const constraints =
  /通勤|只考虑|仅考虑|优先|必须|预算|上限|底线|不接受|不能|最多|至少|不超过|加班|薪资|城市|所在地|工时|学费|每周|照顾家人/;
const slots = [
  ["通勤", /通勤/],
  ["留学预算", /(?:留学|学费).*预算/],
  ["住房预算", /(?:租房|房租|住房).*预算/],
  ["预算", /预算/],
  ["工时", /加班|工时/],
  ["薪资", /薪资|年薪|月薪/],
  ["城市", /意向城市|求职城市|工作地点|(?:只在|留在|想在|希望在).{2,8}(?:工作|求职|发展|就业)/],
  ["限定范围", /只考虑|仅考虑/],
];
export function conditionSlot(text) {
  return slots.find(([, re]) => re.test(text))?.[0];
}
function terms(text) {
  const words = text.toLowerCase().match(/[a-z0-9]+|[\u3400-\u9fff]+/g) || [];
  const result = new Set();
  for (const word of words) {
    if (/^[a-z0-9]/.test(word)) result.add(word);
    else for (let i = 1; i < word.length; i++) result.add(word.slice(i - 1, i + 1));
  }
  return result;
}

export function selectMemory(profile, workspace = {}, message = "") {
  const settings = memorySettings(workspace.memorySettings);
  if (
    !profile?.entries?.length ||
    workspace.demoScenario ||
    workspace.showcase || workspace.sampleRun ||
    workspace.archived ||
    settings.disabled
  )
    return [];
  const topic = [
    message,
    workspace.title,
    workspace.goal,
    workspace.question,
    workspace.activeCard?.question,
    ...(workspace.pendingQuestions || []).map((q) => q.question),
    ...(workspace.criteria || []).map((c) => c.name),
    ...(workspace.candidates || []).map((c) => c.name),
    ...(workspace.decisionStage?.answers || []).slice(-4).map((a) => a.value),
    ...(workspace.chat || [])
      .filter((m) => m.who === "you")
      .slice(-4)
      .map((m) => m.text),
  ]
    .filter(Boolean)
    .join(" ");
  const tokens = terms(topic);
  const active = domains.map((re) => re.test(topic));
  const rows = [];
  for (const item of profile.entries) {
    const { id, section, date } = item;
    if (settings.excluded.includes(id)) continue;
    const corrected = Object.hasOwn(settings.corrections, id);
    const text = corrected ? settings.corrections[id] : item.text;
    const pinned = settings.included.includes(id) || corrected;
    const related = domains.some((re, i) => active[i] && re.test(text));
    const otherDomain = !related && domains.some((re) => re.test(text));
    const matches = [...terms(text)].filter(
      (word) =>
        tokens.has(word) &&
        !/^(?:希望|考虑|想要|怎么|选择|自己|是否|可以|我的|需要|现在|正在|觉得|如果|比较|还是|这个|什么|决策|计划|目标|\d+)$/.test(
          word,
        ),
    ).length;
    const job = active[0] && (section === "职业" || (section === "项目" && /简历|面试|项目|技能/.test(topic)));
    const education = (active[1] || active[0]) && section === "身份" && domains[1].test(text);
    const rule = section === "指令";
    const limit = constraints.test(text) && (!otherDomain || matches > 1 || /通勤/.test(text));
    const shared =
      section === "偏好" &&
      !otherDomain &&
      active.some(Boolean) &&
      /稳定|风险|成本|成长|离家|地点|环境|时间|压力|平衡|收入|团队|远程|发展|家人|城市|生活|优先/.test(text);
    if (!(pinned || rule || related || matches || job || education || (limit && active.some(Boolean)) || shared))
      continue;
    const score =
      (pinned ? 1000 : 0) +
      (limit ? 100 : 0) +
      (rule ? 60 : 0) +
      Math.min(40, matches * 8) +
      (related ? 25 : 0) +
      (education ? 20 : 0) +
      (shared ? 10 : 0);
    rows.push({ id, section, text, date, corrected, score, slot: conditionSlot(text) });
  }
  rows.sort((a, b) => b.score - a.score || (b.date || "").localeCompare(a.date || ""));
  // A dated, newer condition supersedes an older one. Unresolved conflicts remain provisional.
  const latest = new Map();
  for (const row of rows) {
    if (row.slot && row.date && row.date > (latest.get(row.slot) || "")) latest.set(row.slot, row.date);
  }
  const current = rows.filter((r) => r.score >= 1000 || !r.date || !r.slot || latest.get(r.slot) === r.date);
  let left = contextLimit - 1;
  const selected = [];
  for (const row of current) {
    const { id, section, text, date, corrected, slot } = row;
    const conflict = !corrected && slot && current.some((other) => other.slot === slot && other.text !== text);
    const stale = !corrected && date && slot && Date.parse(date) < Date.now() - 366 * 86400000;
    const entry = {
      section,
      text,
      ...(date && !corrected && { date }),
      ...(corrected && { corrected: true }),
      ...((conflict || stale) && { check: true }),
    };
    const cost = JSON.stringify(entry).length + 1;
    if (cost > left) continue;
    left -= cost;
    selected.push({ id, ...entry });
  }
  return selected;
}

export function withDecisionMemory({ memoryContext: _previous, ...workspace }, profile, message) {
  const rows = selectMemory(profile, workspace, message);
  if (!rows.length) return workspace;
  return {
    ...workspace,
    memoryContext: {
      revision: profile.revision || 0,
      entries: rows.map(({ id: _id, ...entry }) => entry),
    },
  };
}
