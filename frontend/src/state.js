import { applyMemoryEdits, emptyMemoryProfile, mergeMemoryEntries, normalizeMemoryProfile } from "./memory-profile.js";
import { decisionSnapshot, ensureDecisionHistory } from "./decision-history.js";
import { automaticWrapUpDue, confirmedOnBranch, currentDecisionStage, decisionRoundCount, limitStageCard, questionBatchTitle, questionLimit } from "./decision-stage.js";
import { coldDemo, coldReply, formColdDemo, nextColdStage } from "./demo-cold.js";
import { conversationShowcase } from "./showcases.js";
import {
  thesisDemo,
  thesisReply,
  nextThesisQuestion,
  branchThesisAfterRevision,
} from "./demo-thesis.js";
import {
  internDemo,
  internReply,
  branchInternAfterRevision,
} from "./demo-intern.js";

export const storageKey = "whichway-workspace-v11";

const makeId = (prefix) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const date = () => new Date().toLocaleDateString("zh-CN");
const clone = (value) => JSON.parse(JSON.stringify(value));
const autoSummary = (text) => {
  if (!text) return "";
  const clean = String(text).replace(/[，。；：！？,.!?].*$/, "").trim();
  return clean.length > 14 ? clean.slice(0, 14) + "…" : clean;
};
const extractMonthPrefix = (...candidates) => {
  for (const str of candidates) {
    const m = String(str || "").match(/^\d+月/);
    if (m) return m[0];
  }
  return "";
};
const compactChoiceTitle = (name) => {
  const raw = String(name || "").trim();
  const primary = raw.includes(" · ")
    ? raw.split(" · ")[0].trim()
    : raw.replace(/（[^）]*）/g, "").trim();
  return primary.length > 9 ? primary.slice(0, 9) + "…" : primary;
};

function stashActiveDraft(w) {
  const map = clone(w.branchDrafts || {});
  if (!w.decision && (!w.closure || w.closure.status === "draft") && w.formed &&
    ((w.candidates || []).length > 0 || (w.pendingQuestions || []).length > 0 || w.awaitingNextCard)) {
    const key = w.draftBaseId || w.headDecisionId || "__root__";
    map[key] = decisionSnapshot(w);
  }
  return map;
}

function findBranchTipNode(nodes, startId) {
  let cur = (nodes || []).find((n) => n.id === startId);
  if (!cur) return null;
  let guard = 0;
  while (guard++ < 100) {
    const kids = (nodes || []).filter((n) => n.parentId === cur.id);
    if (!kids.length) break;
    const activeKids = kids.filter((n) => !n.muted);
    cur = activeKids.length ? activeKids[activeKids.length - 1] : kids[kids.length - 1];
  }
  return cur;
}

function activateBranchFromNode(w, startNodeId) {
  const tip = findBranchTipNode(w.decisionNodes, startNodeId);
  if (!tip) return w;
  const nextDrafts = stashActiveDraft(w);
  const stashed = nextDrafts[tip.id];
  if (stashed) {
    delete nextDrafts[tip.id];
    return {
      ...w,
      ...clone(stashed),
      awaitingNextCard: Boolean(stashed.awaitingNextCard),
      pendingNodeTitle: false,
      batchReplay: stashed.batchReplay ?? null,
      closure: stashed.closure ?? null,
      decisionRounds: stashed.decisionRounds,
      background: stashed.background ?? null,
      visualization: stashed.visualization ?? null,
      id: w.id,
      decision: null,
      cardSnapshot: undefined,
      decisionNodes: w.decisionNodes,
      headDecisionId: tip.id,
      draftBaseId: tip.id,
      branchDrafts: nextDrafts,
    };
  }
  return {
    ...w,
    ...clone(tip.snapshot),
    awaitingNextCard: Boolean(tip.snapshot?.awaitingNextCard),
    pendingNodeTitle: Boolean(tip.snapshot?.pendingNodeTitle),
    batchReplay: null,
    closure: tip.snapshot?.closure ?? null,
    decisionRounds: tip.snapshot?.decisionRounds,
    background: tip.snapshot?.background ?? null,
    visualization: tip.snapshot?.visualization ?? null,
    id: w.id,
    decisionNodes: w.decisionNodes,
    headDecisionId: tip.id,
    draftBaseId: tip.id,
    branchDrafts: nextDrafts,
  };
}

/* ------------------------------------------------------------------ */
/* Legacy baseline fixtures kept for snapshot/branch engine tests     */
/* ------------------------------------------------------------------ */
const hk = {
  id: "ws-hk",
  title: "要不要申请港硕",
  goal: "",
  framework: "leap",
  stage: "framing",
  formed: false,
  relation: "",
  question: "",
  hypotheses: [],
  milestones: [],
  leap: { runway: "", downside: "", reversible: "" },
  pathSteps: [],
  decision: null,
  previousDecision: null,
  branches: [],
  candidates: [],
  criteria: [],
  cells: {},
  sources: [],
  proposals: [],
  tasks: [],
  actions: [],
  history: [],
  suggestions: [],
  tabs: [{ id: "comparison", type: "comparison", title: "决策单" }],
  activeTab: "comparison",
  selectedCell: null,
  chat: [
    {
      id: "hk-chat-3",
      who: "ai",
      steps: [],
      text: "可以先收成一页草稿。",
      insight: {
        id: "insight-hk",
        status: "待确认",
        crystallize: "hk",
        title: "要不要申请港硕",
        question: "今年就申请港硕，还是先把毕业和实习稳住？",
        pivots: [],
      },
    },
  ],
};

const thesis = {
  id: "ws-thesis",
  title: "毕业论文做什么方向",
  goal: "选一个半年内能做完的方向。",
  framework: "selection",
  stage: "evidence",
  tableKind: "comparison",
  formed: true,
  relation: "",
  question: "哪个方向数据最稳、反馈最实？",
  hypotheses: [],
  milestones: [],
  leap: { runway: "", downside: "", reversible: "" },
  pathSteps: [],
  decision: null,
  previousDecision: null,
  branches: [
    { id: "tb-1", lane: 0, kind: "commit", date: "11.12", title: "立下数据底线", detail: "先保数据和导师反馈" },
  ],
  arenaIds: ["dir-llm", "dir-rec"],
  candidates: [
    { id: "dir-llm", name: "大模型评测", role: "导师组主线", status: "重点推进" },
    { id: "dir-rec", name: "推荐可解释性", role: "企业合作", status: "继续了解" },
    { id: "dir-agent", name: "智能体工作流", role: "新热点", status: "继续了解" },
    { id: "dir-kg", name: "知识图谱问答", role: "保底", status: "保底" },
  ],
  criteria: [
    { id: "data", name: "数据与实验条件", priority: "必须满足", description: "半年内能拿到数据和算力" },
    { id: "mentor", name: "导师反馈密度", priority: "优先考虑", description: "导师能给具体反馈" },
    { id: "output", name: "产出确定性", priority: "优先考虑", description: "能稳过毕业论文" },
    { id: "interest", name: "兴趣与积累", priority: "一般考虑", description: "做半年不厌倦" },
    { id: "workload", name: "工作量可控", priority: "一般考虑", description: "不撞实习" },
  ],
  cells: {
    "dir-llm": {
      data: { summary: "现成评测集", text: "组内有现成评测集和算力", status: "满足", sourceIds: ["src-thesis-meeting"] },
      mentor: { summary: "两周一对一", text: "导师每两周一对一", status: "满足", sourceIds: ["src-thesis-meeting"] },
      output: { summary: "需错开切口", text: "组里已有相似评测", status: "待核实", sourceIds: [] },
      interest: { summary: "对口AI方向", text: "对口后续方向", status: "满足", sourceIds: [] },
      workload: { summary: "整体可控", text: "等待时间可控", status: "部分满足", sourceIds: [] },
    },
    "dir-rec": {
      data: { summary: "等企业法务", text: "法务签字还没下来", status: "待核实", sourceIds: ["src-thesis-enterprise"] },
      mentor: { summary: "企业答疑", text: "企业工程师答业务", status: "部分满足", sourceIds: [] },
      output: { summary: "结构完整", text: "数据到位则结构稳", status: "部分满足", sourceIds: [] },
      interest: { summary: "有底子", text: "大创做过推荐", status: "部分满足", sourceIds: [] },
      workload: { summary: "配合月报", text: "配合企业月报", status: "部分满足", sourceIds: [] },
    },
    "dir-agent": {
      data: { summary: "自搭环境", text: "前期造数据", status: "部分满足", sourceIds: [] },
      mentor: { summary: "靠摸索", text: "导师只给大方向", status: "部分满足", sourceIds: [] },
      output: { summary: "风险高", text: "半年出结果风险高", status: "待核实", sourceIds: [] },
      interest: { summary: "最感兴趣", text: "平时在玩框架", status: "满足", sourceIds: [] },
      workload: { summary: "易撞实习", text: "吃时间", status: "待核实", sourceIds: [] },
    },
    "dir-kg": {
      data: { summary: "旧公开集", text: "实体标注缺失", status: "不满足", sourceIds: [] },
      mentor: { summary: "无人跟进", text: "师姐已毕业", status: "不满足", sourceIds: [] },
      output: { summary: "仅够保底", text: "创新点弱", status: "部分满足", sourceIds: [] },
      interest: { summary: "偏陈旧", text: "关联弱", status: "不满足", sourceIds: [] },
      workload: { summary: "工作量小", text: "代码现成", status: "满足", sourceIds: [] },
    },
  },
  sources: [
    { id: "src-thesis-meeting", title: "导师组会记录", kind: "组会记录", date: "11月19日", candidateId: "dir-llm", text: "算力和现成评测集都 ready。" },
    { id: "src-thesis-enterprise", title: "合作说明", kind: "项目资料", date: "11月15日", candidateId: "dir-rec", text: "需走法务审批。" },
  ],
  proposals: [],
  tasks: [],
  actions: [
    { id: "act-thesis-2", title: "催确认数据脱敏进度", candidateId: "dir-rec", criterionId: "data", due: "本周内", status: "待完成", detail: "" },
  ],
  history: [],
  tabs: [{ id: "comparison", type: "comparison", title: "决策单" }],
  activeTab: "comparison",
  selectedCell: null,
  chat: [],
};

const intern = {
  id: "ws-intern",
  title: "日常实习offer选择",
  goal: "优先留用与完整项目。",
  framework: "selection",
  stage: "tradeoff",
  tableKind: "comparison",
  formed: true,
  relation: "",
  question: "选哪家实习？",
  hypotheses: [],
  milestones: [],
  leap: { runway: "", downside: "", reversible: "" },
  pathSteps: [],
  decision: null,
  previousDecision: null,
  branches: [],
  arenaIds: ["offer-b", "offer-a"],
  candidates: [
    { id: "offer-b", name: "青禾健康", role: "数据产品实习", status: "当前主线" },
    { id: "offer-a", name: "星野互动", role: "产品实习", status: "备选" },
  ],
  criteria: [
    { id: "convert", name: "留用机会", priority: "必须满足", description: "有明确HC" },
    { id: "mentor", name: "带教与反馈", priority: "优先考虑", description: "固定mentor" },
    { id: "content", name: "工作含金量", priority: "优先考虑", description: "完整项目" },
    { id: "commute", name: "通勤", priority: "一般考虑", description: "1小时内" },
    { id: "pay", name: "日薪", priority: "一般考虑", description: "覆盖日常" },
  ],
  cells: {
    "offer-b": {
      convert: { summary: "待查HC", text: "口头说有机会", status: "待核实", sourceIds: [] },
      mentor: { summary: "负责人亲带", text: "每周复盘", status: "满足", sourceIds: [] },
      content: { summary: "完整项目", text: "全流程参与", status: "满足", sourceIds: [] },
      commute: { summary: "70分钟", text: "地铁换乘", status: "部分满足", sourceIds: [] },
      pay: { summary: "220元/天", text: "含晚餐", status: "满足", sourceIds: [] },
    },
    "offer-a": {
      convert: { summary: "看缺口", text: "不承诺留用", status: "待核实", sourceIds: [] },
      mentor: { summary: "带教未定", text: "学姐离职", status: "不满足", sourceIds: [] },
      content: { summary: "可能缩水", text: "交接中", status: "待核实", sourceIds: [] },
      commute: { summary: "45分钟", text: "地铁直达", status: "满足", sourceIds: [] },
      pay: { summary: "180元/天", text: "餐补另算", status: "部分满足", sourceIds: [] },
    },
  },
  sources: [],
  proposals: [],
  tasks: [],
  actions: [],
  history: [],
  tabs: [{ id: "comparison", type: "comparison", title: "决策单" }],
  activeTab: "comparison",
  selectedCell: null,
  chat: [],
};

const defaultMemory = [
  {
    id: "mem-stage",
    title: "个人背景与阶段",
    summary: "信管专业本科，GPA 3.5，同步推进互联网 AI 产品求职与港新一年硕规划。",
    text: "信息管理与信息系统本科，GPA 3.5。大创带队做过知识库问答应用，有一段智能客服 Agent 产品实习经历。毕业去向围绕「互联网 AI 产品经理校招」与「港新一年制技术/信管硕士」两条长线推进。",
  },
  {
    id: "mem-values",
    title: "长期看重的事",
    summary: "看重真实落地业务与带教成长，拒绝高价水硕和边缘打杂岗。",
    text: "无论是选学校课程还是选第一份工作，最怕花钱买空名头或进组打杂写周报。优先看业务是不是核心主线、有没有资深导师带、能不能沉淀出过硬的履历。",
  },
  {
    id: "mem-limits",
    title: "家庭预算与薪资边界",
    summary: "留学总预算 ≤ 35 万人民币；应届秋招税前总包底线 32 万/年。",
    text: "留学如果去读，学费加一年生活费硬上限控制在 35 万人民币以内，不给家里造成额外负担；如果直接就业，首年税前总包底线为 32 万人民币，同时警惕长期透支身体的极端作息。",
  },
  {
    id: "mem-style",
    title: "长程决策习惯",
    summary: "按月拆解节点，情况变了允许分叉调整，但每次拍板都留存当时依据。",
    text: "重大决定往往跨度大半年，不追求第一天就看清终局。先把当前一两个月最紧迫的信息差补齐、做成阶段卡片存档；遇到缩编、撞期等变故时基于原节点开新分支，方便随时复盘。",
  },
];

const driveTree = [
  {
    id: "drive-cold",
    projectId: "ws-cold",
    name: "大三下：读研还是直接秋招",
    kind: "project",
    children: [
      {
        id: "dir-cold-inbox",
        name: "前期梳理记录",
        kind: "folder",
        children: [
          {
            id: "file-cold-1",
            name: "大三下个人底牌与顾虑.md",
            kind: "file",
            ext: "md",
            date: "3月10日",
            size: "1 KB",
            text: "GPA 3.5，做过一段小产品实习。纠结直接冲暑期实习走秋招，还是准备雅思申港新一年硕。",
          },
        ],
      },
    ],
  },
  {
    id: "drive-grad",
    projectId: "ws-grad",
    name: "26Fall 港新硕士申请陪跑",
    kind: "project",
    children: [
      {
        id: "dir-grad-offers",
        name: "录取通知与预算核算",
        kind: "folder",
        children: [
          {
            id: "file-grad-budget",
            name: "5月留学总预算核算单.md",
            kind: "file",
            ext: "md",
            date: "5月22日",
            size: "2 KB",
            text: "学费 + 香港一年租房生活费总计控制在 35 万人民币以内；只投递信管、信息工程与数据科学。",
          },
          {
            id: "file-grad-cityu",
            name: "港城大DataScience录取通知.pdf",
            kind: "file",
            ext: "pdf",
            date: "11月16日",
            size: "42 KB",
            text: "香港城市大学 MSc Data Science 推研通知：学费 24.6 万港币，需按期缴纳 50,000 港币留位费，逾期不退。",
          },
          {
            id: "file-grad-cuhk",
            name: "港中文面试复盘记录.md",
            kind: "file",
            ext: "md",
            date: "11月12日",
            size: "2 KB",
            text: "第一志愿港中文面试顺利，预计面后 2–4 周发第一批推研结果，总花费约 31 万人民币。",
          },
        ],
      },
    ],
  },
  {
    id: "drive-job",
    projectId: "ws-job",
    name: "AI 产品岗春招到秋招陪跑",
    kind: "project",
    children: [
      {
        id: "dir-job-offers",
        name: "秋招决赛圈 Offer 邮件",
        kind: "folder",
        children: [
          {
            id: "file-job-byte",
            name: "字节星海·商业化AI产品Offer.pdf",
            kind: "file",
            ext: "pdf",
            date: "11月23日",
            size: "38 KB",
            text: "26k × 16 薪 + 1 万签字费，首年税前约 42.6 万；负责商业化广告智能创意产品，常态晚 10:00–10:30 下班。",
          },
          {
            id: "file-job-weilan",
            name: "蔚蓝智能·大模型平台产品Offer.pdf",
            kind: "file",
            ext: "pdf",
            date: "11月24日",
            size: "35 KB",
            text: "22k × 16 薪（双边 12% 全额公积金），首年税前约 35.2 万；早 10 晚 7:30 双休，产品总监一对一担任导师。",
          },
        ],
      },
    ],
  },
];

export const initialState = {
  version: 8,
  activeWorkspaceId: "ws-hk",
  workspaces: [hk, thesis, intern],
  memory: defaultMemory,
  drive: driveTree,
};

export function freshDemoState() {
  const workspaces = [coldDemo, thesisDemo, internDemo].map((w) =>
    ensureDecisionHistory(clone(w)),
  );
  return {
    version: 11,
    demoVersion: 3,
    activeWorkspaceId: "ws-grad",
    workspaces,
    memory: clone(defaultMemory),
    drive: clone(driveTree),
  };
}

const defaultArenaIds = (candidates) => {
  const list = Array.isArray(candidates) ? candidates : [];
  const prioritized = [
    ...list.filter((c) => !c.blocked && (c.status === "当前主线" || c.status === "重点推进")),
    ...list.filter((c) => !c.blocked && c.status !== "当前主线" && c.status !== "重点推进"),
    ...list.filter((c) => c.blocked),
  ];
  return prioritized.slice(0, Math.min(2, prioritized.length)).map((c) => c.id);
};

const normalizeWorkspace = ({ expertId: _legacyExpertId, ...w }) => {
  const candidates = Array.isArray(w.candidates) ? w.candidates : [];
  const validArena = Array.isArray(w.arenaIds)
    ? w.arenaIds.filter((id) => candidates.some((c) => c.id === id)).slice(0, 3)
    : [];
  return {
    framework: "selection",
    stage: "evidence",
    relation: "",
    question: "",
    pendingQuestions: [],
    hypotheses: [],
    milestones: [],
    leap: { runway: "", downside: "", reversible: "" },
    pathSteps: [],
    decision: null,
    previousDecision: null,
    branches: Array.isArray(w.branches) ? w.branches : [],
    suggestions: Array.isArray(w.suggestions) ? w.suggestions : [],
    formed: candidates.length > 0,
    ...w,
    arenaIds: validArena.length ? validArena : defaultArenaIds(candidates),
    formed: w.formed ?? candidates.length > 0,
  };
};

// 只更新内置场景的固定界面文案，保留用户输入、判断依据和分支数据。
const demoInterfaceCopy = new Map([
  ["对比表已自动展开。两家均已跨过 32 万底线，核心是「多 7 万现金+大厂光环」与「双休作息+总监亲带」的取舍。", internDemo.questionHint],
  ["原 AI 产品主线仍保留在上方演进树，可随时点回对比。", "重点比较业务方向、带教安排与转正机会。"],
  ["7月暑期盘点 · 填空", "7月暑期盘点"],
  ["填入暑期真实进展后，系统会自动生成 9 月分流方案对比。", "结合实习经历和语言成绩，重新判断秋招与申请的优先次序。"],
  ["对比表已汇总两条路径的成本与回报，选定后进入秋季执行。", "结合两条路径的成本与回报，确定秋季主攻方向。"],
  ["3 月的春季主线已存档到上方「决策演进」。现在快进到 7 月底暑期中段盘点：填一下你的暑期收获，我们就能看清 9 月该主攻秋招还是主申港硕了。", "春季主线已记录。暑期盘点时，需要确认实习进展和雅思成绩，再决定 9 月主攻秋招还是申请港硕。"],
  ["5月18日（8月底因缩编未留用）", "5月18日"],
  ["独立跟完智能客服 Agent 上线（注：8月底部门 HC 缩编未能留用）", "独立跟完智能客服 Agent 上线，争取暑期转正"],
  ["例如：5月中旬可全职实习，7月周末首考雅思…", "填写最早到岗时间与雅思考试安排…"],
  ["时间来到 9 月分流口：结合暑期战果，秋招与港硕网申怎么分配精力？", "结合暑期进展，秋招与港硕网申怎么分配精力？"],
  ["时间来到 7 月底：你的暑期实习进展如何？第一次雅思摸底考了多少分？", "暑期实习进展如何？第一次雅思摸底考了多少分？"],
  ["先签澜舟保底（后续违约）", "先签澜舟保底"],
  ["避开了星野缩编风波拿到了稳妥转正，但起薪与 AI 业务含金量偏低。", "银行留用提供了较稳定的去向，需要权衡起薪与 AI 业务经验。"],
  ["已记下你的最新情况。你可以先完成左侧当前这一步卡片，我们按时间节点一步步往下推。", "已记下这条信息。它主要改变了你的时间安排、预算，还是对求职与升学的偏好？"],
  ["记下了。你可以直接在左侧卡片完成当前步骤，或者点上方「决策演进」回看 3 月、5 月和 9 月定下的原则。", "这条消息会影响截止时间、总预算，还是你对学校的偏好？可以补充具体变化。"],
  ["明白你的顾虑。两家事实都已经摆在左侧表格里，无论选哪家都不违背你前面定下的底线，顺着你未来两年最想要的生活状态拍板就行。", "你更在意薪资、工作节奏，还是岗位成长？说说你目前最拿不准的一点。"],
]);
const refreshDemoInterfaceCopy = (workspace) => {
  if (!["cold", "thesis", "intern"].includes(workspace.demoScenario)) return workspace;
  const refresh = (snapshot) => {
    if (!snapshot) return snapshot;
    const next = { ...snapshot };
    for (const field of ["questionHint", "stepLabel", "hint", "date", "role", "question", "placeholder", "name"]) {
      if (demoInterfaceCopy.has(next[field])) {
        next[field] = demoInterfaceCopy.get(next[field]);
      }
    }
    if (next.pendingQuestions) next.pendingQuestions = next.pendingQuestions.map(refresh);
    if (next.cardSnapshot) next.cardSnapshot = refresh(next.cardSnapshot);
    if (next.candidates) next.candidates = next.candidates.map(refresh);
    if (next.chat) next.chat = next.chat.map((message) =>
      message.who === "ai" && demoInterfaceCopy.has(message.text)
        ? { ...message, text: demoInterfaceCopy.get(message.text) }
        : message,
    );
    return next;
  };
  return {
    ...refresh(workspace),
    decisionNodes: (workspace.decisionNodes || []).map((node) => ({
      ...node,
      snapshot: refresh(node.snapshot),
    })),
    branchDrafts: Object.fromEntries(
      Object.entries(workspace.branchDrafts || {}).map(([id, snapshot]) => [id, refresh(snapshot)]),
    ),
  };
};

const builtinIds = new Set(["ws-cold", "ws-grad", "ws-job", "ws-hk"]);

export function productState() {
  const live = blankWorkspace("ws-live");
  const decision = {
    ...ensureDecisionHistory(clone(internDemo)),
    showcase: "decision",
    title: "求职规划",
    visualization: {
      module: "chart",
      mode: "interactive",
      title: "Offer 取舍对比",
      reason: "先核对薪资底线，再切换到作息、业务或带教，看各家的取舍。",
      criterionIds: ["comp", "hours", "brand", "mentor"],
    },
  };
  return {
    version: 12,
    demoVersion: 4,
    activeWorkspaceId: live.id,
    workspaces: [
      normalizeWorkspace(conversationShowcase),
      decision,
      live,
    ],
    memory: clone(defaultMemory),
    drive: clone(driveTree),
  };
}

export function assembleProduct(saved) {
  const product = productState();
  const showcases = product.workspaces.filter((workspace) => workspace.showcase);
  const own = (saved?.workspaces || [])
    .filter((workspace) => !workspace.showcase && !builtinIds.has(workspace.id) && !workspace.demoScenario)
    .map((workspace) => {
      // 旧版把检索来源挂在单条消息上；现在统一收进参考源，升级后不丢。
      const normalized = mergeSources(
        ensureDecisionHistory(normalizeWorkspace(workspace)),
        (workspace.chat || []).flatMap(({ sources }) => sources || []),
      );
      return normalized.title === "新的长程决策"
        ? { ...normalized, title: "新决策" }
        : normalized;
    });
  const workspaces = [
    ...showcases,
    ...(own.length ? own : product.workspaces.filter((workspace) => !workspace.showcase)),
  ];
  const activeStillThere = workspaces.some((workspace) => workspace.id === saved?.activeWorkspaceId);
  let activeWorkspaceId =
    activeStillThere && !builtinIds.has(saved.activeWorkspaceId)
      ? saved.activeWorkspaceId
      : product.activeWorkspaceId;
  const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
  if (active?.archived) {
    const open = [...workspaces].reverse().find((workspace) => !workspace.showcase && !workspace.archived);
    if (open) activeWorkspaceId = open.id;
    else {
      const fresh = blankWorkspace(makeId("workspace"));
      workspaces.push(fresh);
      activeWorkspaceId = fresh.id;
    }
  }
  return {
    ...product,
    activeWorkspaceId,
    workspaces,
    workspaceGroups: [...new Set([...(Array.isArray(saved?.workspaceGroups) ? saved.workspaceGroups : []), ...workspaces.map((item) => item.group).filter(Boolean)])],
    workspaceGroupSort: saved?.workspaceGroupSort === "manual" ? "manual" : "updated",
    workspaceGroupTimes: saved?.workspaceGroupTimes || {},
    memory: saved?.memory?.length ? saved.memory : product.memory,
    memoryProfile: normalizeMemoryProfile(saved?.memoryProfile),
    drive: saved?.drive?.length ? saved.drive : product.drive,
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const value = JSON.parse(raw);
      if ((value?.version === 11 || value?.version === 12) && Array.isArray(value.workspaces) && value.workspaces.length) {
        return assembleProduct(value);
      }
      if (value?.version === 8 && Array.isArray(value.workspaces) && value.workspaces.length) {
        const fresh = freshDemoState();
        const saved = value.workspaces.map((w) => ensureDecisionHistory(normalizeWorkspace(refreshDemoInterfaceCopy(w))));
        const additions = fresh.workspaces.filter((w) => !saved.some((old) => old.id === w.id));
        return {
          ...value,
          version: 11,
          activeWorkspaceId: additions.length ? fresh.activeWorkspaceId : value.activeWorkspaceId,
          workspaces: [...additions, ...saved],
          memory: value.memory?.length ? value.memory : clone(defaultMemory),
          drive: value.drive?.length ? value.drive : clone(driveTree),
        };
      }
    }
  } catch {
    /* ignore storage parse error */
  }
  return productState();
}

const updateWorkspace = (state, fn, workspaceId = state.activeWorkspaceId) => ({
  ...state,
  workspaces: state.workspaces.map((w) => {
    if (w.id !== workspaceId) return w;
    const next = fn(w);
    return next === w ? w : { ...next, updatedAt: new Date().toISOString() };
  }),
});
const event = (title, detail, kind = "记录") => ({
  id: makeId("history"),
  date: date(),
  kind,
  title,
  detail,
});
const tabOf = (type, refId, title) => ({ id: `${type}-${refId}`, type, refId, title });

const defaultTitlePattern = /^新决策( \d+)?$/;

// 新建空间按序号排下去，侧栏里不出现两个同名空间。
export function nextDefaultTitle(workspaces) {
  const taken = new Set((workspaces || []).map(({ title }) => title));
  if (!taken.has("新决策")) return "新决策";
  let index = 2;
  while (taken.has(`新决策 ${index}`)) index += 1;
  return `新决策 ${index}`;
}

// 还没成形的空间拿第一句话的前 12 个字当标题，比「新决策」好认。
const topicTitle = (text) =>
  String(text || "").split(/[。！？!?\n]/)[0].replace(/\s+/g, "").slice(0, 12);

// 开场草案的「样子」：标题、第一阶段、第一题。用来认出刚被收起的那一份。
const draftWords = (value) => String(value || "").replace(/[\s\p{P}\p{S}]/gu, "");
export function draftSignature(foundation) {
  const first = foundation?.card?.kind === "choice"
    ? foundation.card.question
    : foundation?.card?.questions?.[0]?.question || "";
  return {
    title: draftWords(foundation?.title),
    stage: draftWords(foundation?.nodeTitle),
    question: draftWords(first),
  };
}
// 有一项没变就算同一份：宁可少弹一次卡，想看的用户可以点提示打开。
export function isSameDraft(dismissed, signature) {
  return Boolean(dismissed) &&
    ["title", "stage", "question"].some((key) => signature[key] && signature[key] === dismissed[key]);
}

const blankWorkspace = (id) => ({
  id,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  title: "新决策",
  goal: "",
  framework: "selection",
  stage: "framing",
  relation: "",
  question: "",
  formed: false,
  revision: 0,
  pendingQuestions: [],
  hypotheses: [],
  milestones: [],
  leap: { runway: "", downside: "", reversible: "" },
  pathSteps: [],
  decision: null,
  previousDecision: null,
  branches: [],
  suggestions: ["我想梳理未来半年的求职或升学路线"],
  candidates: [],
  criteria: [],
  cells: {},
  sources: [],
  proposals: [],
  tasks: [],
  actions: [],
  history: [],
  tabs: [{ id: "comparison", type: "comparison", title: "决策单" }],
  activeTab: "comparison",
  selectedCell: null,
  chat: [
    {
      id: makeId("chat"),
      who: "ai",
      steps: [],
      text: "说说你接下来几个月面临的分岔口。你现在在比较哪几条路，哪一件最让你拿不准？",
    },
  ],
});

export function createConversationDraft(group = "") {
  return { ...blankWorkspace(makeId("conversation-draft")), title: "新建决策", group };
}

export function interpretMessage(workspace, text) {
  if (workspace.demoScenario === "cold") return coldReply(workspace, text);
  if (workspace.demoScenario === "thesis") return thesisReply(workspace, text);
  if (workspace.demoScenario === "intern") return internReply(workspace, text);
  const topic = text.trim();
  if (!workspace.formed) {
    return {
      steps: [],
      text: "明白，我们可以先把这件事建成长程决策空间，先从眼下第一步最关键的问题开始推进。",
      insight: {
        crystallize: "selection",
        title: topic.slice(0, 16) || "新决策",
        question: topic,
        pivots: [],
      },
    };
  }
  return {
    steps: [],
    text: "已记下这条补充。需要更新某个具体选项的判断时，可以直接告诉我涉及哪个方案。",
  };
}

function applyInsight(w, apply, sourceText) {
  const source = {
    id: makeId("source"),
    title: apply.sourceTitle || "补充记录",
    kind: "对话更新",
    date: date(),
    text: sourceText || apply.cellText || "",
    candidateId: "",
  };
  if (apply.sourceOnly) {
    return { ...w, sources: [...w.sources, source] };
  }
  const candidate = w.candidates.find(
    (c) => c.name === apply.candidateName || c.id === apply.candidateId,
  );
  const criterion = w.criteria.find(
    (c) => c.name === apply.criterionName || c.id === apply.criterionId,
  );
  if (!candidate || !criterion) {
    return { ...w, sources: [...w.sources, source] };
  }
  source.candidateId = candidate.id;
  const prev = w.cells?.[candidate.id]?.[criterion.id] || {
    summary: "",
    text: "",
    status: "待核实",
    sourceIds: [],
  };
  const nextText = apply.cellText || prev.text;
  const cell = {
    ...prev,
    summary: apply.cellSummary || autoSummary(nextText) || prev.summary,
    text: nextText,
    status: apply.cellStatus || "待核实",
    ...(apply.nextCheck !== undefined && { nextCheck: apply.nextCheck }),
    sourceIds: [...new Set([...(prev.sourceIds || []), source.id])],
  };
  return {
    ...w,
    sources: [...w.sources, source],
    cells: {
      ...w.cells,
      [candidate.id]: {
        ...(w.cells[candidate.id] || {}),
        [criterion.id]: cell,
      },
    },
  };
}

// 检索到的资料一到就进参考源，按 id 去重。能对上格点的依据同时挂上，不再等侧栏确认。
function mergeSources(workspace, incoming) {
  const known = new Set((workspace.sources || []).map(({ id }) => id));
  const added = [];
  for (const source of incoming || []) {
    if (!source?.id || known.has(source.id)) continue;
    known.add(source.id);
    added.push(source);
  }
  return added.length
    ? { ...workspace, sources: [...(workspace.sources || []), ...added] }
    : workspace;
}

function applyResearchEvidence(workspace, insight) {
  const { candidateId, criterionId, cellSummary } = insight.apply;
  if (!workspace.candidates.some(({ id }) => id === candidateId) ||
    !workspace.criteria.some(({ id }) => id === criterionId)) return workspace;
  const row = workspace.cells?.[candidateId] || {};
  const previous = row[criterionId] || {};
  const existing = workspace.sources || [];
  const knownIds = new Set(existing.map(({ id }) => id));
  const consulted = insight.consultedSources || [];
  const sources = [...insight.sources, ...consulted].filter(({ id }) => !knownIds.has(id));
  const status = previous.status || "待核实";
  const text = [...new Set([previous.text || previous.summary, cellSummary].filter(Boolean))].join("\n\n");
  const summary = workspace.guided ? cellSummary : autoSummary(cellSummary);
  const cell = {
    ...previous,
    summary: status === "待核实" ? summary : previous.summary || summary,
    text,
    status,
    ...(insight.apply.nextCheck !== undefined && { nextCheck: insight.apply.nextCheck }),
    sourceIds: [...new Set([...(previous.sourceIds || []), ...insight.sources.map(({ id }) => id)])],
    consultedSourceIds: [...new Set([...(previous.consultedSourceIds || []), ...consulted.map(({ id }) => id)])],
  };
  return {
    ...workspace,
    sources: [...existing, ...sources],
    cells: { ...workspace.cells, [candidateId]: { ...row, [criterionId]: cell } },
  };
}

const scriptedWorkspaceIds = new Set(["ws-hk", "ws-thesis", "ws-grad", "ws-job", "ws-cold"]);

function isLiveWorkspace(workspace) {
  if (!workspace || workspace.showcase || workspace.demoScenario) return false;
  return !scriptedWorkspaceIds.has(workspace.id);
}

export function canStartDecisionGuidance(workspace) {
  if (!isLiveWorkspace(workspace) || !workspace.formed || workspace.archived || workspace.closure ||
    automaticWrapUpDue(workspace)) return false;
  if (workspace.guidancePending) return true;
  if (workspace.decision || workspace.decisionNodes?.length || currentDecisionStage(workspace).answers.length) return false;
  if (workspace.guided) return workspace.background?.status === "ready" && !workspace.background.version;
  return workspace.activeCard?.kind === "choice" && workspace.activeCard.purpose !== "fact";
}

function chatLine(who, text, insight) {
  return {
    id: makeId("chat"),
    who,
    steps: [],
    text,
    ...(insight ? { insight } : {}),
  };
}

function cardFields(card) {
  if (!card) return { activeCard: null, awaitingNextCard: false };
  if (card.kind === "cloze-set") {
    const questions = (card.questions || []).map((item) => ({
      id: item.id,
      question: item.question,
      hint: item.explanation || item.hint || "",
      placeholder: item.placeholder || "",
      focus: item.focus,
      options: item.options,
      custom: item.custom,
    }));
    return {
      activeCard: card,
      clozeRound: { questions, answers: {} },
      pendingQuestions: questions,
      awaitingNextCard: false,
      question: questions[0]?.question || "",
      questionHint: questions[0]?.hint || "",
      questionKind: "action",
    };
  }
  return {
    activeCard: card,
    clozeRound: null,
    pendingQuestions: [],
    awaitingNextCard: false,
    question: card.question,
    questionHint: card.explanation || "",
    questionId: `${card.question}:${(card.options || []).map((item) => item.id).join(",")}`,
    choiceLabel: "确认选择",
    questionKind: "preference",
  };
}

const blankCell = () => ({
  summary: "",
  text: "",
  status: "待核实",
  sourceIds: [],
});

function nestedCells(cells, candidates = [], criteria = []) {
  const next = {};
  for (const candidate of candidates) {
    next[candidate.id] = next[candidate.id] || {};
    for (const criterion of criteria) {
      next[candidate.id][criterion.id] = blankCell();
    }
  }
  for (const cell of cells || []) {
    if (!cell?.candidateId || !cell?.criterionId) continue;
    next[cell.candidateId] = next[cell.candidateId] || {};
    next[cell.candidateId][cell.criterionId] = {
      summary: cell.summary || "",
      text: cell.summary || "",
      status: cell.status || "待核实",
      sourceIds: [],
    };
  }
  return next;
}

export function formFoundation(workspace, foundation) {
  const candidates = (foundation.table?.candidates || []).map((item) => ({
    id: item.id,
    name: item.label,
    role: item.explanation || "",
    status: "继续了解",
  }));
  const criteria = (foundation.table?.criteria || []).map((item) => ({
    id: item.id,
    name: item.label,
    priority: item.hardLine ? "必须满足" : "优先考虑",
    description: "",
  }));
  const next = {
    ...workspace,
    formed: true,
    ...(foundation.guided && { guided: true, guidancePending: Boolean(foundation.goal) }),
    decisionStage: { id: makeId("stage"), answers: [] },
    framework: "selection",
    tableKind: "comparison",
    title: foundation.title || workspace.title,
    goal: foundation.goal || "",
    activeStepLabel: foundation.nodeTitle || "",
    candidates,
    criteria,
    arenaIds: candidates.slice(0, 3).map((item) => item.id),
    cells: nestedCells(foundation.table?.cells, candidates, criteria),
    decision: null,
    cardSnapshot: undefined,
    stage: "framing",
  };
  if (next.guidancePending) return { ...next, activeCard: null, pendingQuestions: [], awaitingNextCard: true };
  return { ...next, ...cardFields(limitStageCard(next, foundation.card)) };
}

function proposalInsight(workspace, proposal) {
  const reason = proposal.reason || "确认后写入对照表。";
  if (proposal.addCandidate) {
    return {
      id: makeId("insight"),
      status: "待确认",
      sourceText: reason,
      reason,
      apply: {
        addCandidate: {
          id: proposal.addCandidate.id,
          name: proposal.addCandidate.label,
          role: proposal.addCandidate.explanation || "",
        },
        sourceTitle: "新增方案",
      },
    };
  }
  if (proposal.addCriterion) {
    return {
      id: makeId("insight"),
      status: "待确认",
      sourceText: reason,
      reason,
      apply: {
        addCriterion: {
          id: proposal.addCriterion.id,
          name: proposal.addCriterion.label,
          priority: proposal.addCriterion.hardLine ? "必须满足" : "优先考虑",
        },
        sourceTitle: "新增维度",
      },
    };
  }
  const candidate = (workspace.candidates || []).find((item) => item.id === proposal.candidateId);
  const criterion = (workspace.criteria || []).find((item) => item.id === proposal.criterionId);
  if (!candidate || !criterion) return null;
  return {
    id: makeId("insight"),
    status: "待确认",
    sourceText: reason,
    reason,
    baseline: clone(workspace.cells?.[candidate.id]?.[criterion.id] || {}),
    apply: {
      candidateId: candidate.id,
      candidateName: candidate.name,
      criterionId: criterion.id,
      criterionName: criterion.name,
      cellText: proposal.summary || "",
      cellSummary: proposal.summary || "",
      cellStatus: proposal.status || "待核实",
      nextCheck: proposal.nextCheck,
      sourceTitle: "编排提议",
    },
  };
}

function normalizeBoard(board) {
  if (!board || typeof board !== "object") return null;
  const document = String(board.document || "").trim();
  const title = String(board.title || "").trim().slice(0, 32);
  if (!title || document.length < 8 || document.length > 80_000) return null;
  if (!/<\w+/.test(document)) return null;
  return { title, document };
}

function addProposedCandidate(workspace, item) {
  if (!item || workspace.candidates.some((candidate) => candidate.id === item.id)) return workspace;
  const candidate = {
    id: item.id || makeId("candidate"),
    name: item.name,
    role: item.role || "",
    status: "继续了解",
  };
  const arena = workspace.arenaIds || [];
  // 新方案先铺满待核实的格子，之后针对它的改格提议才有地方落。
  const row = Object.fromEntries((workspace.criteria || []).map(({ id }) => [id, blankCell()]));
  return {
    ...workspace,
    candidates: [...workspace.candidates, candidate],
    arenaIds: arena.length < 3 ? [...arena, candidate.id] : arena,
    cells: { ...(workspace.cells || {}), [candidate.id]: row },
    history: [event("添加方案", candidate.name), ...(workspace.history || [])],
  };
}

function addProposedCriterion(workspace, item) {
  if (!item || workspace.criteria.some((criterion) => criterion.id === item.id)) return workspace;
  const { id } = item;
  return {
    ...workspace,
    criteria: [
      ...workspace.criteria,
      {
        id: id || makeId("criterion"),
        name: item.name,
        priority: item.priority || "优先考虑",
        description: "",
      },
    ],
    cells: Object.fromEntries(Object.entries(workspace.cells || {}).map(([candidateId, row]) =>
      [candidateId, { ...row, [id]: blankCell() }])),
    history: [event("添加维度", item.name), ...(workspace.history || [])],
  };
}

function applyTableProposals(workspace, proposals) {
  return (proposals || []).reduce((next, proposal) => {
    const insight = proposalInsight(next, proposal);
    if (!insight?.apply) return next;
    if (insight.apply.addCandidate) return addProposedCandidate(next, insight.apply.addCandidate);
    if (insight.apply.addCriterion) return addProposedCriterion(next, insight.apply.addCriterion);
    if (proposal.sourceIds?.length) {
      const ids = new Set(proposal.sourceIds);
      const sources = (next.sources || []).filter(({ id }) => ids.has(id));
      if (sources.length) return applyResearchEvidence(next, { ...insight, sources });
    }
    return applyInsight(next, insight.apply, insight.sourceText);
  }, workspace);
}

function mergeBackground(previous, incoming) {
  if (!incoming) return previous;
  const seen = new Set();
  const previousFindings = incoming.version && incoming.version !== previous?.version ? [] : previous?.findings || [];
  const findings = [...(incoming.findings || []), ...previousFindings].filter(({ text }) => {
    if (seen.has(text)) return false;
    seen.add(text);
    return true;
  });
  return {
    status: incoming.status || previous?.status,
    version: incoming.version ?? previous?.version,
    queries: [...new Set([...(previous?.queries || []), ...(incoming.queries || [])])].slice(-24),
    findings: findings.slice(0, 4),
  };
}

function appendOrchestration(workspace, { text, sources, citedIds, consultations, evidenceProposal, proposals, foundation, speak, visualization }) {
  const collected = mergeSources(workspace, sources);
  let next = collected.formed ? applyTableProposals(collected, proposals) : collected;
  const messages = [];
  if (!workspace.formed && foundation) {
    const first =
      foundation.card?.kind === "choice"
        ? foundation.card.question
        : foundation.card?.questions?.[0]?.question || "";
    // 刚收起过一份基本相同的草案：这一份不整卡弹出，只在输入框上方留一条可点开的提示。
    const quiet = isSameDraft(workspace.foundationDismissed, draftSignature(foundation)) &&
      (workspace.coldStartTurns || 0) < 6;
    messages.push(
      chatLine("ai", text, {
        id: makeId("insight"),
        status: "待确认",
        crystallize: "foundation",
        foundation,
        ...(quiet && { quiet: true }),
        revision: String(workspace.revision || 0),
        visualization,
        title: foundation.title,
        question: foundation.title,
        sourceText: foundation.goal || text,
        pivots: [
          { label: "第一阶段", text: foundation.nodeTitle || "" },
          { label: "第一题", text: first },
        ],
      }),
    );
  } else if (speak && text) {
    const selectedIds = new Set(evidenceProposal?.sourceIds || []);
    const evidence = (sources || []).filter(({ id }) => selectedIds.has(id));
    // 能对上已有格点的依据直接挂上。侧栏只留对话，不再弹出收录确认。
    if (next.formed && evidence.length) {
      const pending = proposalInsight(next, evidenceProposal);
      if (pending) {
        pending.reason = evidenceProposal.summary;
        delete pending.apply.cellStatus;
        pending.sources = evidence;
        pending.consultedSources = (sources || []).filter(({ id }) =>
          (evidenceProposal.consultedSourceIds || []).includes(id) && !selectedIds.has(id));
        next = applyResearchEvidence(next, pending);
      }
    }
    messages.push({
      ...chatLine("ai", text),
      ...(citedIds?.length && { citedIds }),
      ...(consultations?.length && { consultations }),
    });
  }
  if (!messages.length) return next;
  return { ...next, chat: [...(next.chat || []), ...messages] };
}

function retitleHead(workspace, title) {
  if (!title || !workspace.headDecisionId) return workspace;
  return {
    ...workspace,
    decisionNodes: (workspace.decisionNodes || []).map((node) =>
      node.id === workspace.headDecisionId && !node.questionBatch ? { ...node, title } : node,
    ),
  };
}

function appendQuestionNode(workspace, batch) {
  const parentId = workspace.draftBaseId || workspace.headDecisionId || null;
  const next = { ...workspace, batchReplay: null, decisionRounds: decisionRoundCount(workspace) + 1 };
  const node = {
    id: makeId("decision"), parentId, date: date(), origin: "confirmed",
    title: questionBatchTitle(batch.card, workspace.activeStepLabel || "当前推进"),
    questionBatch: batch,
    snapshot: decisionSnapshot(next),
  };
  return { ...next, decisionNodes: [...(workspace.decisionNodes || []), node],
    headDecisionId: node.id, draftBaseId: node.id };
}

function saveWrapUp(workspace, closure) {
  const next = { ...workspace, closure, decisionRounds: decisionRoundCount(workspace),
    awaitingNextCard: false };
  const node = {
    id: makeId("decision"), parentId: workspace.draftBaseId || workspace.headDecisionId || null,
    title: closure.status === "waiting" ? "待回看 · 纪要" : closure.final ? "最终决策纪要" : "决策纪要",
    date: closure.date, origin: "confirmed", snapshot: decisionSnapshot(next),
  };
  return { ...next, decisionNodes: [...(workspace.decisionNodes || []), node],
    headDecisionId: node.id, draftBaseId: node.id };
}

function replayQuestionNode(workspace, node) {
  const { card, priorStage, sourceIds = [], priorOptions } = node.questionBatch;
  const snap = clone(node.snapshot);
  const sources = new Set(sourceIds);
  return {
    ...workspace, ...snap, ...cardFields(card),
    decisionRounds: snap.decisionRounds == null ? undefined : Math.max(0, snap.decisionRounds - 1),
    closure: null, decision: null, cardSnapshot: undefined, pendingNodeTitle: false,
    choiceAdvice: null, clozeAdvice: null, guidancePending: false, visualization: snap.visualization ?? null,
    background: snap.background ?? null, stage: "evidence",
    activeStepLabel: node.title,
    sources: (snap.sources || []).filter(({ id }) => !sources.has(id)),
    ...priorOptions,
    decisionStage: priorStage,
    batchReplay: { nodeId: node.id, answers: node.questionBatch.answers },
    headDecisionId: node.parentId || null, draftBaseId: node.parentId || null,
    branchDrafts: stashActiveDraft(workspace),
    revision: (workspace.revision || 0) + 1,
  };
}

function commitLiveChoice(workspace, { choiceId, choiceName, rationale, question, scope }) {
  const decidedAt = date();
  const decision = {
    choiceId,
    choiceName,
    rationale: rationale || "",
    fallback: "",
    reviewAt: "",
    decidedAt,
    ...(scope && { scope }),
  };
  return {
    ...workspace,
    decisionStage: currentDecisionStage(workspace),
    revision: (workspace.revision || 0) + 1,
    pendingQuestions: [],
    activeCard: null,
    decision,
    previousDecision: null,
    stage: "commit",
    pendingNodeTitle: true,
    cardSnapshot: {
      kind: "choice",
      date: decidedAt,
      question: question || workspace.question || "",
      chosenTitle: choiceName,
      choiceId,
      rationale: rationale || "",
      ...(scope === "checkpoint" && { options: workspace.activeCard.options.filter(({ id }) => id !== "__custom__") }),
    },
    history: [
      event(`确认决策：${choiceName}`, rationale || choiceName, "拐点"),
      ...(workspace.history || []),
    ],
  };
}

function answerLiveCloze(workspace, payload) {
  const queue = workspace.pendingQuestions || [];
  const step = queue[0];
  const cleanVal = String(payload?.value || "").trim();
  if (!step || step.id !== payload?.stepId || !cleanVal || workspace.closure) return workspace;
  const roundQuestions = workspace.clozeRound?.questions?.length
    ? workspace.clozeRound.questions
    : queue;
  const answers = { ...(workspace.clozeRound?.answers || {}), [step.id]: cleanVal };
  const stage = currentDecisionStage(workspace);
  const remaining = currentDecisionStage(workspace).answers.length >= questionLimit - 2
    ? [] : queue.slice(1);
  const source = {
    id: makeId("source"),
    title: step.question || "阶段补充",
    kind: "个人核实",
    date: date(),
    text: cleanVal,
    candidateId: "",
  };
  const sourceIds = [...(workspace.clozeRound?.sourceIds || []), source.id];
  const recorded = {
    ...recordStageAnswer(workspace, step.question, cleanVal, source, { focus: step.focus }),
    pendingQuestions: remaining,
    clozeRound: { questions: roundQuestions, answers, sourceIds },
    history: [event(source.title, cleanVal), ...(workspace.history || [])],
  };
  if (remaining.length > 0) return recorded;
  return appendQuestionNode({
    ...recorded,
    awaitingNextCard: true,
    activeCard: null,
    question: "",
    questionHint: "",
  }, {
    card: workspace.activeCard || { kind: "cloze-set", questions: roundQuestions },
    answers: roundQuestions.filter(({ id }) => answers[id]).map(({ id, question, focus }) => ({
      stepId: id, question, value: answers[id], ...(focus && { focus }),
    })),
    priorStage: { ...stage, answers: stage.answers.slice(0, Math.max(0, stage.answers.length - (sourceIds.length - 1))) },
    sourceIds,
  });
}

function answerLiveBatch(workspace, payload) {
  const questions = workspace.pendingQuestions || [];
  const stage = currentDecisionStage(workspace);
  if (workspace.closure || !questions.length || questions.length > questionLimit - 1 - stage.answers.length ||
    !Array.isArray(payload?.answers) || payload.answers.length !== questions.length) return workspace;
  const submitted = new Map(payload.answers.map(({ stepId, value, choiceId }) =>
    [stepId, { value: String(value || "").trim().slice(0, 1000), choiceId }]));
  if (questions.some(({ id }) => !submitted.get(id)?.value)) return workspace;

  const entries = questions.map(({ id, question, focus }) => {
    const { value } = submitted.get(id);
    return { question, value, ...(focus && { focus }) };
  });
  const sources = entries.map(({ question, value }) => ({
    id: makeId("source"), title: question, kind: "个人核实", date: date(), text: value,
  }));
  return appendQuestionNode({
    ...workspace,
    revision: (workspace.revision || 0) + 1,
    decisionStage: { ...stage, answers: [...stage.answers, ...entries], factBatchSubmitted: true },
    sources: [...(workspace.sources || []), ...sources],
    history: [...sources.map(({ title, text }) => event(title, text)), ...(workspace.history || [])],
    clozeRound: { questions: workspace.clozeRound?.questions || questions,
      answers: { ...workspace.clozeRound?.answers,
        ...Object.fromEntries(questions.map(({ id }, index) => [id, entries[index].value])) } },
    pendingQuestions: [],
    awaitingNextCard: true,
    activeCard: null,
    question: "",
    questionHint: "",
  }, {
    card: workspace.activeCard || { kind: "cloze-set", questions },
    answers: questions.map(({ id }, index) => ({ stepId: id, ...entries[index], choiceId: submitted.get(id).choiceId })),
    priorStage: stage,
    sourceIds: sources.map(({ id }) => id),
  });
}

function recordStageAnswer(workspace, question, value, source, details = {}) {
  const stage = currentDecisionStage(workspace);
  return {
    ...workspace,
    revision: (workspace.revision || 0) + 1,
    decisionStage: { ...stage, ...details.stage,
      answers: [...stage.answers, { question, value, ...(details.focus && { focus: details.focus }) }].slice(0, questionLimit) },
    sources: [...(workspace.sources || []), source],
  };
}

function answerLiveChoice(workspace, payload) {
  const card = workspace.activeCard;
  if (workspace.closure || card?.kind !== "choice" || card.purpose !== "fact") return workspace;
  const choice = card.options.find(({ id }) => id === payload?.choiceId);
  const value = choice?.label || (card.custom && payload?.choiceId === "__custom__" ? payload.customValue?.trim() : "");
  if (!value) return workspace;
  const source = { id: makeId("source"), title: card.question, kind: "个人核实", date: date(), text: value };
  return appendQuestionNode({
    ...recordStageAnswer(workspace, card.question, value, source, { focus: card.focus, stage: { factBatchSubmitted: true } }),
    ...cardFields(null),
    question: "",
    awaitingNextCard: true,
  }, {
    card,
    answers: [{ question: card.question, value, choiceId: payload.choiceId, ...(card.focus && { focus: card.focus }) }],
    priorStage: currentDecisionStage(workspace), sourceIds: [source.id],
  });
}

function confirmLiveChoice(workspace, payload) {
  if (workspace.decision || workspace.closure || workspace.pendingQuestions?.length ||
    workspace.activeCard?.purpose === "fact") return workspace;
  const picked = payload?.choiceId;
  const option =
    workspace.activeCard?.kind === "choice"
      ? (workspace.activeCard.options || []).find((item) => item.id === picked)
      : null;
  const custom = workspace.activeCard?.custom && picked === "__custom__" && payload.customValue?.trim();
  const placeholder = typeof picked === "string" && picked.startsWith("__");
  // 进入下一层有两种情况：用户点了「继续下一层」，或者又选到这条分支上已经确认过的选择。都不再建节点。
  const moveOn = option && !custom && (picked === "__continue__" ||
    (!placeholder && confirmedOnBranch(workspace, picked)));
  if (moveOn) {
    return {
      ...workspace,
      revision: (workspace.revision || 0) + 1,
      decisionRounds: decisionRoundCount(workspace) + 1,
      pendingQuestions: [],
      activeCard: null,
      awaitingNextCard: true,
      question: "",
      questionHint: "",
      decisionStage: { id: makeId("stage"), answers: [] },
    };
  }
  // 选中的是确认卡上的选项而不是对照表里的方案：先把它加成方案，表才跟得上这一层的选择。
  const known = (workspace.candidates || []).some((item) => item.id === picked);
  const scope = workspace.activeCard?.scope;
  const base = !known && option && !custom && !placeholder && scope !== "checkpoint"
    ? addProposedCandidate(workspace, { id: option.id, name: option.label, role: option.explanation || "" })
    : workspace;
  const candidate = (base.candidates || []).find((item) => item.id === picked);
  if (!candidate && !option && !custom) return workspace;
  if (candidate?.blocked) return workspace;
  const failedRedline =
    candidate &&
    (base.criteria || []).some(
      (item) =>
        item.priority === "必须满足" &&
        base.cells?.[candidate.id]?.[item.id]?.status === "不满足",
    );
  if (failedRedline) return workspace;
  const choiceName = candidate?.name || option?.label || custom;
  const question = workspace.activeCard?.question || workspace.question || "这一步你决定怎么选？";
  const next = commitLiveChoice(base, {
    choiceId: custom ? makeId("custom-choice") : picked,
    choiceName,
    rationale: payload.rationale?.trim() || "",
    scope,
    question,
  });
  const updated = candidate ? {
    ...next,
    candidates: next.candidates.map((item) => ({
      ...item,
      status:
        item.id === candidate.id
          ? "当前主线"
          : ["当前主线", "重点推进"].includes(item.status)
            ? "继续了解"
            : item.status,
    })),
    arenaIds: [candidate.id, ...(next.arenaIds || []).filter((id) => id !== candidate.id)].slice(0, 3),
  } : next;
  return appendQuestionNode(updated, {
    card: workspace.activeCard || {
      kind: "choice", question, explanation: workspace.questionHint,
      options: workspace.candidates.map(({ id, name, role }) => ({ id, label: name, explanation: role })),
    },
    answers: [{ question, value: choiceName, choiceId: picked }],
    priorStage: currentDecisionStage(workspace),
    ...(candidate && { priorOptions: { candidates: workspace.candidates, arenaIds: workspace.arenaIds,
      ...(base !== workspace && { cells: workspace.cells }) } }),
  });
}

function crystallize(w, insight) {
  if (insight.crystallize === "foundation" && insight.foundation) {
    return { ...formFoundation(w, insight.foundation), visualization: insight.visualization ?? null };
  }
  if (insight.crystallize === "cold-explore") return formColdDemo(w, insight);
  if (w.formed && w.candidates.length) return w;
  const question = insight.question || w.question || w.goal || "第一步怎么选？";
  return {
    ...w,
    formed: true,
    framework: "selection",
    tableKind: "comparison",
    title: insight.title || w.title,
    question,
    goal: w.goal || question,
    pendingQuestions: [],
    arenaIds: ["cand-1", "cand-2"],
    candidates: [
      { id: "cand-1", name: "方案 A（积极推进）", role: "主动投入时间争取更高上限", status: "当前主线" },
      { id: "cand-2", name: "方案 B（稳妥保底）", role: "控制成本，优先稳住现有节奏", status: "备选" },
    ],
    criteria: [
      { id: "floor", name: "硬性底线", priority: "必须满足", description: "不可突破的时间或预算上限" },
      { id: "gain", name: "核心收益", priority: "优先考虑", description: "最看重的长期回报" },
    ],
    cells: {
      "cand-1": {
        floor: { summary: "待核实边界", text: "尚未补充具体约束", status: "待核实", sourceIds: [] },
        gain: { summary: "上限更高", text: "长期成长空间更大", status: "满足", sourceIds: [] },
      },
      "cand-2": {
        floor: { summary: "风险可控", text: "完全在现有承受范围内", status: "满足", sourceIds: [] },
        gain: { summary: "稳健保守", text: "短期最省精力", status: "部分满足", sourceIds: [] },
      },
    },
    branches: [],
    history: [event("开启决策面板", question, "拐点"), ...w.history],
  };
}

export function reducer(state, action) {
  const p = action.payload;
  if (action.type === "UPDATE_MEMORY_PROFILE") {
    const current = state.memoryProfile || emptyMemoryProfile;
    if (p.revision !== current.revision) return state;
    const entries = p.operation === "reset" ? []
      : p.operation === "import" ? mergeMemoryEntries(current.entries, p.entries)
      : p.operation === "edit" ? applyMemoryEdits(current.entries, p.edits) : current.entries;
    if (entries.length === current.entries.length && entries.every((entry, index) => entry === current.entries[index])) return state;
    return { ...state, memoryProfile: { ...current, entries, revision: current.revision + 1 } };
  }
  if (action.type === "START_CONVERSATION") {
    const text = String(p?.text || "").trim();
    if (!text || typeof p?.draftId !== "string" || !p.draftId || state.workspaces.some((item) => item.conversationDraftId === p.draftId)) return state;
    const group = String(p.group || "").trim().slice(0, 40);
    const groups = new Set([...(state.workspaceGroups || []), ...state.workspaces.map((item) => item.group).filter(Boolean)]);
    if (group && !groups.has(group)) return state;
    const workspaceId = p.draftId.replace(/^conversation-draft-/, "workspace-");
    const created = reducer(state, { type: "NEW_WORKSPACE", payload: { group, workspaceId } });
    const next = reducer(created, { type: "SEND_CHAT", payload: { text, attachment: p.attachment } });
    const workspace = next.workspaces.find((item) => item.id === next.activeWorkspaceId);
    const title = topicTitle(text) || text.slice(0, 12);
    return {
      ...next,
      workspaces: next.workspaces.map((item) => item.id === workspace.id ? { ...item, title, conversationDraftId: p.draftId } : item),
      drive: next.drive.map((project) => project.projectId === workspace.id ? { ...project, name: title } : project),
    };
  }
  if (action.type === "MANAGE_WORKSPACE_GROUP") {
    const groups = [...new Set([...(state.workspaceGroups || []), ...state.workspaces.filter((item) => !item.showcase).map((item) => item.group).filter(Boolean)])];
    const name = String(p?.name || "").trim().slice(0, 40);
    const nextName = String(p?.value || "").trim().slice(0, 40);
    if (["sort", "reorder"].includes(p?.operation)) {
      const order = Array.isArray(p.groups) ? p.groups : groups;
      if (order.length !== groups.length || new Set(order).size !== groups.length || order.some((group) => !groups.includes(group))) return state;
      return { ...state, workspaceGroupSort: p.operation === "reorder" || p.value === "manual" ? "manual" : "updated", workspaceGroups: order };
    }
    if (p?.operation === "create") return name && !groups.includes(name) ? { ...state, workspaceGroups: [...groups, name], workspaceGroupTimes: { ...state.workspaceGroupTimes, [name]: Date.now() } } : state;
    if (!groups.includes(name) || !["rename", "delete"].includes(p?.operation)) return state;
    if (p.operation === "rename" && (!nextName || (nextName !== name && groups.includes(nextName)))) return state;
    return {
      ...state,
      workspaceGroups: p.operation === "delete" ? groups.filter((group) => group !== name) : groups.map((group) => group === name ? nextName : group),
      workspaceGroupTimes: { ...Object.fromEntries(Object.entries(state.workspaceGroupTimes || {}).filter(([group]) => group !== name)), ...(p.operation === "rename" ? { [nextName]: Date.now() } : {}) },
      workspaces: state.workspaces.map((item) => !item.showcase && item.group === name ? { ...item, group: p.operation === "delete" ? "" : nextName } : item),
    };
  }
  if (action.type === "MANAGE_WORKSPACES") {
    const ids = new Set(p?.ids || []);
    const targets = state.workspaces.filter((item) => ids.has(item.id) && !item.showcase);
    if (!targets.length) return state;
    const allowed = new Set(targets.map((item) => item.id));
    const operations = ["pin", "rename", "group", "archive", "delete"];
    if (!operations.includes(p.operation)) return state;
    if (p.operation === "rename" && !String(p.value || "").trim()) return state;
    const workspaces = state.workspaces.flatMap((item) => {
      if (!allowed.has(item.id)) return [item];
      if (p.operation === "delete") return [];
      if (p.operation === "pin") return [{ ...item, pinned: Boolean(p.value) }];
      if (p.operation === "rename") return [{ ...item, title: String(p.value).trim().slice(0, 80) }];
      if (p.operation === "group") return [{ ...item, group: String(p.value || "").trim().slice(0, 40) }];
      return [{ ...item, archived: true, archivedAt: new Date().toISOString() }];
    });
    const active = workspaces.find((item) => item.id === state.activeWorkspaceId && !item.archived);
    const fallback = workspaces.find((item) => !item.showcase && !item.archived) || workspaces.find((item) => !item.archived);
    return {
      ...state,
      activeWorkspaceId: active?.id || fallback?.id || workspaces[0]?.id,
      workspaces,
      workspaceGroups: [...new Set([...(state.workspaceGroups || []), ...state.workspaces.filter((item) => !item.showcase).map((item) => item.group).filter(Boolean), ...(p.operation === "group" && String(p.value || "").trim() ? [String(p.value).trim().slice(0, 40)] : [])])],
      workspaceGroupTimes: p.operation === "group" && String(p.value || "").trim() ? { ...state.workspaceGroupTimes, [String(p.value).trim().slice(0, 40)]: Date.now() } : state.workspaceGroupTimes,
      drive: (state.drive || []).flatMap((project) => {
        if (!allowed.has(project.projectId)) return [project];
        if (p.operation === "delete") return [];
        return [p.operation === "rename" ? { ...project, name: String(p.value).trim().slice(0, 80) } : project];
      }),
    };
  }
  if (action.type === "RESET") return freshDemoState();
  if (action.type === "SWITCH_WORKSPACE") {
    return state.workspaces.some((w) => w.id === p)
      ? { ...state, activeWorkspaceId: p }
      : state;
  }
  if (action.type === "ARCHIVE_WORKSPACE") {
    const id = typeof p === "string" ? p : p?.id;
    const target = state.workspaces.find((workspace) => workspace.id === id);
    if (!target || target.showcase || target.archived) return state;
    const workspaces = state.workspaces.map((workspace) =>
      workspace.id === id
        ? { ...workspace, archived: true, archivedAt: new Date().toISOString() }
        : workspace,
    );
    const nextActive =
      state.activeWorkspaceId === id
        ? workspaces.find((workspace) => !workspace.showcase && !workspace.archived) ||
          workspaces.find((workspace) => workspace.showcase)
        : null;
    return {
      ...state,
      activeWorkspaceId: nextActive?.id || state.activeWorkspaceId,
      workspaces,
    };
  }
  if (action.type === "RESTORE_WORKSPACE") {
    const id = typeof p === "string" ? p : p?.id;
    const target = state.workspaces.find((workspace) => workspace.id === id);
    if (!target?.archived || target.showcase) return state;
    return {
      ...state,
      activeWorkspaceId: id,
      workspaces: state.workspaces.map((workspace) =>
        workspace.id === id ? { ...workspace, archived: false } : workspace,
      ),
    };
  }
  if (action.type === "NEW_WORKSPACE") {
    const group = String(p?.group || "").trim().slice(0, 40);
    const workspaceId = p?.workspaceId || makeId("workspace");
    if (state.workspaces.some((item) => item.id === workspaceId)) return state;
    const w = { ...blankWorkspace(workspaceId), title: nextDefaultTitle(state.workspaces), ...(group ? { group } : {}) };
    const project = {
      id: makeId("drive"),
      projectId: w.id,
      name: w.title,
      kind: "project",
      children: [{ id: makeId("dir"), name: "收件箱", kind: "folder", children: [] }],
    };
    return {
      ...state,
      activeWorkspaceId: w.id,
      workspaces: [...state.workspaces, w],
      workspaceGroups: group ? [...new Set([...(state.workspaceGroups || []), group])] : state.workspaceGroups,
      workspaceGroupTimes: group ? { ...state.workspaceGroupTimes, [group]: Date.now() } : state.workspaceGroupTimes,
      drive: [...(state.drive || []), project],
    };
  }
  if (action.type === "ADD_DRIVE_FILE") {
    const projectId = p?.projectId;
    const file = p?.file;
    if (!projectId || !file?.name) return state;
    const appendToFolder = (nodes, folderId) => nodes.map((node) => {
      if (node.kind !== "folder") return node;
      if (node.id === folderId) return { ...node, children: [...(node.children || []), file] };
      if (!node.children?.length) return node;
      const children = appendToFolder(node.children, folderId);
      return children.some((child, index) => child !== node.children[index]) ? { ...node, children } : node;
    });
    const drive = (state.drive || []).map((project) => {
      if (project.projectId !== projectId && project.id !== projectId) return project;
      const children = project.children || [];
      if (p.folderId) {
        const next = appendToFolder(children, p.folderId);
        if (next.some((child, index) => child !== children[index])) return { ...project, children: next };
      }
      const inbox = children.find((item) => item.kind === "folder");
      if (!inbox) {
        return {
          ...project,
          children: [{ id: makeId("dir"), name: "资料夹", kind: "folder", children: [file] }],
        };
      }
      return {
        ...project,
        children: children.map((item) =>
          item.id === inbox.id ? { ...item, children: [...(item.children || []), file] } : item,
        ),
      };
    });
    return { ...state, drive };
  }

  return updateWorkspace(state, (originalWorkspace) => {
    if (originalWorkspace.showcase || originalWorkspace.archived) return originalWorkspace;
    const w = ensureDecisionHistory(originalWorkspace);
    const draftActions = [
      "SET_FRAMEWORK",
      "PUBLISH_JOB_FIT",
      "TOGGLE_ARENA_CANDIDATE",
      "SET_PRIMARY_CANDIDATE",
      "EDIT_CELL_NOTE",
      "UPDATE_CELL_STATUS",
      "SAVE_CELL_ASSESSMENT",
      "ADD_CANDIDATE",
      "ADD_CRITERION",
      "ADD_SOURCE",
      "ADD_ACTION",
      "COMPLETE_ACTION",
      "NOTE_RESULT",
      "ACCEPT_INSIGHT",
      "ANSWER_CLOZE_STEP",
      "ANSWER_QUESTION_BATCH",
      "SKIP_CLOZE_STEP",
    ];
    if ((w.decision || (w.closure && w.closure.status !== "draft")) && draftActions.includes(action.type)) return w;

    if (isLiveWorkspace(w) && automaticWrapUpDue(w) &&
      (["ANSWER_CLOZE_STEP", "ANSWER_QUESTION_BATCH", "ANSWER_CHOICE", "MAKE_DECISION"].includes(action.type) ||
        (action.type === "SEND_CHAT" && !p?.advice))) return w;

    switch (action.type) {
      case "SET_FRAMEWORK":
        return { ...w, framework: p };
      case "TOGGLE_ARENA_CANDIDATE": {
        if (!w.candidates.some((c) => c.id === p) || w.decision?.choiceId === p) return w;
        const current =
          Array.isArray(w.arenaIds) && w.arenaIds.length
            ? w.arenaIds
            : defaultArenaIds(w.candidates);
        if (current.includes(p)) {
          if (current.length <= 1) return w;
          return { ...w, arenaIds: current.filter((id) => id !== p) };
        }
        if (current.length < 3) return { ...w, arenaIds: [...current, p] };
        return w;
      }
      case "SET_PRIMARY_CANDIDATE": {
        const target = w.candidates.find((c) => c.id === p);
        if (!target || w.decision || ["当前主线", "重点推进"].includes(target.status)) return w;
        const nextCandidates = (w.candidates || []).map((c) => {
          if (c.id === p) return { ...c, status: "当前主线" };
          if (c.status === "当前主线" || c.status === "重点推进") return { ...c, status: "继续了解" };
          return c;
        });
        const currentArena =
          Array.isArray(w.arenaIds) && w.arenaIds.length
            ? w.arenaIds
            : defaultArenaIds(nextCandidates);
        const arenaIds = [p, ...currentArena.filter((id) => id !== p)].slice(0, 3);
        return {
          ...w,
          candidates: nextCandidates,
          arenaIds,
          history: [event("调整当前主线", target.name, "拐点"), ...w.history],
        };
      }
      case "SAVE_CELL_ASSESSMENT": {
        const { candidateId, criterionId, text, status } = p || {};
        if (!w.candidates.some((c) => c.id === candidateId) ||
          !w.criteria.some((k) => k.id === criterionId) ||
          !["满足", "部分满足", "不满足", "待核实", "个人取舍"].includes(status)) return w;
        const prev = w.cells?.[candidateId]?.[criterionId] || { sourceIds: [] };
        const clean = String(text || "").trim();
        return { ...w, cells: { ...w.cells, [candidateId]: { ...w.cells?.[candidateId],
          [criterionId]: { ...prev, status, text: clean, summary: autoSummary(clean) || "" },
        } } };
      }
      case "EDIT_CELL_NOTE": {
        const { candidateId, criterionId, text } = p || {};
        if (
          !text?.trim() ||
          !w.candidates.some((c) => c.id === candidateId) ||
          !w.criteria.some((k) => k.id === criterionId)
        ) {
          return w;
        }
        const prev = w.cells?.[candidateId]?.[criterionId] || {
          status: "待核实",
          sourceIds: [],
        };
        if (prev.text === text.trim()) return w;
        return {
          ...w,
          cells: {
            ...w.cells,
            [candidateId]: {
              ...w.cells[candidateId],
              [criterionId]: {
                ...prev,
                text: text.trim(),
                summary: autoSummary(text.trim()),
              },
            },
          },
        };
      }
      case "UPDATE_CELL_STATUS": {
        const { candidateId, criterionId, status } = p || {};
        if (
          !w.candidates.some((c) => c.id === candidateId) ||
          !w.criteria.some((k) => k.id === criterionId) ||
          !["满足", "部分满足", "不满足", "待核实"].includes(status)
        ) {
          return w;
        }
        const prev = w.cells?.[candidateId]?.[criterionId] || {
          summary: "",
          text: "",
          status: "待核实",
          sourceIds: [],
        };
        if (prev.status === status) return w;
        return {
          ...w,
          cells: {
            ...w.cells,
            [candidateId]: {
              ...(w.cells[candidateId] || {}),
              [criterionId]: { ...prev, status },
            },
          },
        };
      }
      case "ADD_CANDIDATE": {
        const candidate = {
          id: makeId("candidate"),
          name: p.name,
          role: p.role || "补充备选",
          status: p.status || "继续了解",
        };
        const currentArena =
          Array.isArray(w.arenaIds) && w.arenaIds.length
            ? w.arenaIds
            : defaultArenaIds(w.candidates);
        const arenaIds =
          currentArena.length < 3 ? [...currentArena, candidate.id] : currentArena;
        return {
          ...w,
          candidates: [...w.candidates, candidate],
          arenaIds,
          cells: { ...w.cells, [candidate.id]: {} },
          history: [event("添加机会", candidate.name), ...w.history],
        };
      }
      case "ADD_CRITERION": {
        const item = {
          id: makeId("criterion"),
          name: p.name,
          priority: p.priority || "一般考虑",
          description: p.description || "",
        };
        return { ...w, criteria: [...w.criteria, item] };
      }
      case "ADD_SOURCE": {
        const source = {
          id: makeId("source"),
          title: p.title || "未命名资料",
          kind: p.kind || "个人记录",
          date: date(),
          text: p.text || "",
          url: p.url || "",
          candidateId: p.candidateId || "",
        };
        return { ...w, sources: [...w.sources, source] };
      }
      case "ADD_ACTION": {
        const item = {
          id: makeId("action"),
          title: p.title || "待核实事项",
          candidateId: p.candidateId || "",
          criterionId: p.criterionId || "",
          due: p.due || "",
          detail: p.detail || "",
          status: "待完成",
        };
        return { ...w, actions: [...w.actions, item] };
      }
      case "COMPLETE_ACTION":
        return {
          ...w,
          actions: w.actions.map((a) => (a.id === p ? { ...a, status: "已完成" } : a)),
        };

      case "ANSWER_CLOZE_STEP": {
        if (isLiveWorkspace(w)) return answerLiveCloze(w, p);
        const queue = w.pendingQuestions || [];
        const step = queue.find((q) => q.id === p?.stepId) || queue[0];
        if (!step || !p?.value?.trim()) return w;
        const cleanVal = p.value.trim();
        const normalizedValue = cleanVal.replace(/\s+/g, "");
        const matched = p.preset || (step.presets || []).find(
          (sample) => sample.value.replace(/\s+/g, "") === normalizedValue,
        );
        const patch = matched?.cellPatch || null;
        const rulePatch = matched?.rulePatch ||
          (w.demoScenario === "cold" && step.id === "cold-cloze-1" ? { timeBoundary: cleanVal } : null);
        const target = patch || step.targetCell || null;

        const src = {
          id: makeId("source"),
          title: patch?.sourceTitle || target?.sourceTitle || step.stepLabel || "阶段补充记录",
          kind: patch?.sourceKind || target?.sourceKind || "个人核实",
          date: date(),
          text: cleanVal,
          candidateId: target?.candidateId || "",
        };

        let nextCells = clone(w.cells || {});
        if (target?.candidateId && target?.criterionId) {
          const prevCell = nextCells?.[target.candidateId]?.[target.criterionId] || {
            sourceIds: [],
          };
          nextCells = {
            ...nextCells,
            [target.candidateId]: {
              ...(nextCells[target.candidateId] || {}),
              [target.criterionId]: {
                ...prevCell,
                summary: patch?.summary || autoSummary(cleanVal),
                text: patch?.text || cleanVal,
                status: patch?.status || "待核实",
                sourceIds: [...new Set([...(prevCell.sourceIds || []), src.id])],
              },
            },
          };
        }

        const remaining = queue.filter((q) => q.id !== step.id);
        return {
          ...w,
          rules: rulePatch ? { ...(w.rules || {}), ...rulePatch } : w.rules,
          cells: nextCells,
          sources: [...(w.sources || []), src],
          pendingQuestions: remaining,
          history: [event(src.title, cleanVal), ...(w.history || [])],
        };
      }

      case "SKIP_CLOZE_STEP": {
        const queue = w.pendingQuestions || [];
        if (!queue.length) return w;
        const remaining = p ? queue.filter((q) => q.id !== p) : queue.slice(1);
        return { ...w, pendingQuestions: remaining };
      }

      case "ACTIVATE_BRANCH_DRAFT": {
        const baseNodeId = p?.baseNodeId;
        if (!baseNodeId || !w.branchDrafts?.[baseNodeId]) return w;
        const nextDrafts = stashActiveDraft(w);
        const snap = w.branchDrafts[baseNodeId];
        delete nextDrafts[baseNodeId];
        const parentId = baseNodeId === "__root__" ? null : baseNodeId;
        return {
          ...w,
          ...clone(snap),
          closure: snap.closure ?? null,
          decisionRounds: snap.decisionRounds,
          awaitingNextCard: Boolean(snap.awaitingNextCard),
          pendingNodeTitle: false,
          batchReplay: snap.batchReplay ?? null,
          visualization: snap.visualization ?? null,
          background: snap.background ?? null,
          id: w.id,
          decision: null,
          cardSnapshot: undefined,
          decisionNodes: w.decisionNodes,
          headDecisionId: parentId,
          draftBaseId: parentId,
          branchDrafts: nextDrafts,
        };
      }

      case "SWITCH_TO_NODE_BRANCH": {
        if (!p?.nodeId) return w;
        return activateBranchFromNode(w, p.nodeId);
      }

      case "REVISE_NODE_CHOICE": {
        const targetNode = (w.decisionNodes || []).find((n) => n.id === p?.nodeId);
        if (!targetNode || !p?.choiceId) return w;

        // If a sibling branch at this exact stage already made this choice, switch to it cleanly without duplicating!
        const existingSibling = (w.decisionNodes || []).find(
          (n) =>
            (n.parentId || null) === (targetNode.parentId || null) &&
            n.snapshot?.question === targetNode.snapshot?.question &&
            (n.snapshot?.decision?.choiceId === p.choiceId ||
              n.snapshot?.cardSnapshot?.choiceId === p.choiceId),
        );
        if (existingSibling) {
          return activateBranchFromNode(w, existingSibling.id);
        }

        const base = clone(targetNode.snapshot);
        const scope = base.decision?.scope;
        const choices = scope === "checkpoint" ? (base.cardSnapshot?.options || []).map(({ id, label }) => ({ id, name: label }))
          : base.candidates || [];
        const choice = choices.find((c) => c.id === p.choiceId);
        if (!choice || choice.blocked) return w;
        const failedRedline = (base.criteria || []).some(
          (k) =>
            k.priority === "必须满足" &&
            base.cells?.[choice.id]?.[k.id]?.status === "不满足",
        );
        if (failedRedline) return w;

        const nextDrafts = stashActiveDraft(w);
        const monthPrefix = extractMonthPrefix(
          base.activeStepLabel,
          targetNode.title,
          targetNode.date,
        );
        const decidedAt = monthPrefix || targetNode.date || date();
        const rationale = p.rationale?.trim() || "";
        const decision = {
          choiceId: choice.id,
          choiceName: choice.name,
          rationale,
          fallback: "",
          reviewAt: "",
          decidedAt,
          ...(scope && { scope }),
        };
        const shortChoice = compactChoiceTitle(choice.name);
        const nodeTitle = monthPrefix
          ? `${monthPrefix} · ${shortChoice}`
          : `选择${shortChoice}`;

        const nextState = {
          ...w,
          ...base,
          visualization: base.visualization ?? null,
          background: base.background ?? null,
          id: w.id,
          pendingQuestions: [],
          decision,
          previousDecision: null,
          stage: "commit",
          cardSnapshot: {
            ...base.cardSnapshot,
            kind: "choice",
            date: decidedAt,
            question: base.question,
            chosenTitle: choice.name,
            choiceId: choice.id,
            rationale,
          },
          ...(scope !== "checkpoint" && {
            candidates: (base.candidates || []).map((c) => ({
              ...c,
              status: c.id === choice.id ? "当前主线" : "备选",
            })),
            arenaIds: [
              choice.id,
              ...(base.arenaIds || []).filter((id) => id !== choice.id),
            ].slice(0, 3),
          }),
        };

        const newNode = {
          id: makeId("decision"),
          parentId: targetNode.parentId || null,
          date: decidedAt,
          title: nodeTitle,
          origin: "confirmed",
          snapshot: decisionSnapshot(nextState),
        };

        let saved = {
          ...nextState,
          decisionNodes: [...w.decisionNodes, newNode],
          headDecisionId: newNode.id,
          draftBaseId: newNode.id,
          branchDrafts: nextDrafts,
          history: [
            event(`改选分支：${choice.name}`, rationale || `基于「${targetNode.title}」同阶段改选`, "拐点"),
            ...(w.history || []),
          ],
        };

        if (base.demoScenario === "thesis") {
          saved = branchThesisAfterRevision(saved, base.demoStage, { choiceId: choice.id });
        } else if (base.demoScenario === "intern") {
          saved = branchInternAfterRevision(saved, base.demoStage, { choiceId: choice.id });
        } else if (base.demoScenario === "cold" && base.demoStage === "cold-spring") {
          saved = nextColdStage({ ...saved, cardSnapshot: undefined }, choice.id);
        }

        // Remove any stale draft entry for newNode.id if downstream opened a fresh draft
        if (!saved.decision && saved.branchDrafts) {
          const cleaned = { ...saved.branchDrafts };
          delete cleaned[newNode.id];
          saved = { ...saved, branchDrafts: cleaned };
        }
        return saved;
      }

      case "REVISE_NODE_CLOZE": {
        const targetNode = (w.decisionNodes || []).find((n) => n.id === p?.nodeId);
        const cleanVal = String(p?.value || "").trim();
        if (!targetNode || !cleanVal) return w;

        const base = clone(targetNode.snapshot);
        const nextDrafts = stashActiveDraft(w);
        const monthPrefix = extractMonthPrefix(
          base.activeStepLabel,
          targetNode.title,
          targetNode.date,
        );
        const decidedAt = monthPrefix || targetNode.date || date();
        const shortLabel = p.preset?.shortLabel || autoSummary(cleanVal);
        const nodeTitle = monthPrefix
          ? `${monthPrefix} · ${shortLabel}`
          : shortLabel;

        const nextState = {
          ...w,
          ...base,
          visualization: base.visualization ?? null,
          id: w.id,
          pendingQuestions: [],
          stage: "commit",
          decision: {
            choiceId: base.decision?.choiceId || "cloze-revised",
            choiceName: shortLabel,
            rationale: cleanVal,
            decidedAt,
          },
          cardSnapshot: {
            ...(base.cardSnapshot || {}),
            kind: "cloze",
            date: decidedAt,
            question: base.cardSnapshot?.question || base.question,
            filledAnswer: cleanVal,
            rationale: cleanVal,
          },
        };

        const newNode = {
          id: makeId("decision"),
          parentId: targetNode.parentId || null,
          date: decidedAt,
          title: nodeTitle,
          origin: "confirmed",
          snapshot: decisionSnapshot(nextState),
        };

        let saved = {
          ...nextState,
          decisionNodes: [...w.decisionNodes, newNode],
          headDecisionId: newNode.id,
          draftBaseId: newNode.id,
          branchDrafts: nextDrafts,
          history: [
            event(`调整条件分支：${shortLabel}`, cleanVal, "拐点"),
            ...(w.history || []),
          ],
        };

        if (base.demoScenario === "thesis") {
          saved = branchThesisAfterRevision(saved, base.demoStage, {
            value: cleanVal,
            preset: p.preset,
          });
        } else if (base.demoScenario === "intern") {
          saved = branchInternAfterRevision(saved, base.demoStage, {
            value: cleanVal,
            preset: p.preset,
          });
        }
        return saved;
      }

      case "BEGIN_DECISION_DRAFT": {
        const node = w.decisionNodes.find((n) => n.id === p?.nodeId);
        if (p?.nodeId && !node) return w;
        if (isLiveWorkspace(w) && node?.questionBatch) return replayQuestionNode(w, node);
        const inherited = node ? clone(node.snapshot) : decisionSnapshot(w);
        return {
          ...w,
          ...inherited,
          background: inherited.background ?? null,
          batchReplay: null,
          ...(isLiveWorkspace(w) && { closure: null, revision: (w.revision || 0) + 1,
            decisionRounds: inherited.decisionRounds, decisionStage: { id: makeId("stage"), answers: [] } }),
          visualization: inherited.visualization ?? null,
          id: w.id,
          cardSnapshot: undefined,
          pendingQuestions: [],
          decision: null,
          previousDecision: w.decision || w.previousDecision,
          draftBaseId: node?.id || w.headDecisionId || null,
          stage: "evidence",
          chat: inherited.chat || w.chat || [],
          history: [
            event("从节点重新调整", node ? `基于「${node.title}」` : "继续当前资料"),
            ...w.history,
          ],
        };
      }

      case "MAKE_DECISION": {
        if (isLiveWorkspace(w)) return confirmLiveChoice(w, p);
        const choice = w.candidates.find((c) => c.id === p?.choiceId);
        if (!choice || w.decision || choice.blocked) return w;
        const failedRedline = (w.criteria || []).some(
          (k) =>
            k.priority === "必须满足" &&
            w.cells?.[choice.id]?.[k.id]?.status === "不满足",
        );
        if (failedRedline) return w;

        const monthPrefix = extractMonthPrefix(w.activeStepLabel);
        const decidedAt = monthPrefix || date();
        const decision = {
          choiceId: choice.id,
          choiceName: choice.name,
          rationale: p.rationale?.trim() || "",
          fallback: p.fallback?.trim() || "",
          reviewAt: p.reviewAt || "",
          decidedAt,
        };
        const shortChoice = compactChoiceTitle(choice.name);
        const nodeTitle = monthPrefix
          ? `${monthPrefix} · ${shortChoice}`
          : `选择${shortChoice}`;

        const next = {
          ...w,
          pendingQuestions: [],
          decision,
          previousDecision: null,
          stage: "commit",
          cardSnapshot: {
            kind: "choice",
            date: decidedAt,
            question: w.question,
            chosenTitle: choice.name,
            choiceId: choice.id,
            rationale: decision.rationale,
          },
          candidates: w.candidates.map((c) => ({
            ...c,
            status:
              c.id === choice.id
                ? "当前主线"
                : ["当前主线", "重点推进"].includes(c.status)
                  ? "继续了解"
                  : c.status,
          })),
          arenaIds: [
            choice.id,
            ...(w.arenaIds || []).filter((id) => id !== choice.id),
          ].slice(0, 3),
        };
        const parentKey = w.draftBaseId || w.headDecisionId || null;
        const node = {
          id: makeId("decision"),
          parentId: parentKey,
          date: decision.decidedAt,
          title: nodeTitle,
          origin: "confirmed",
          snapshot: decisionSnapshot(next),
        };
        let nextDrafts = w.branchDrafts;
        if (nextDrafts && parentKey && nextDrafts[parentKey]) {
          nextDrafts = { ...nextDrafts };
          delete nextDrafts[parentKey];
        }
        const saved = {
          ...next,
          ...(nextDrafts ? { branchDrafts: nextDrafts } : {}),
          decisionNodes: [...w.decisionNodes, node],
          headDecisionId: node.id,
          draftBaseId: node.id,
          history: [
            event("确认决策：" + choice.name, decision.rationale, "拐点"),
            ...w.history,
          ],
        };
        if (w.demoScenario === "cold" && w.demoStage === "cold-spring") {
          return nextColdStage({ ...saved, cardSnapshot: undefined }, choice.id);
        }
        if (w.demoScenario === "thesis") {
          return nextThesisQuestion(saved, choice.id);
        }
        return saved;
      }

      case "REVERT_DECISION": {
        if (!w.decision) return w;
        const previous = w.decision;
        return {
          ...w,
          decision: null,
          cardSnapshot: undefined,
          stage: "evidence",
          draftBaseId: w.headDecisionId,
          previousDecision: {
            ...previous,
            supersededBy: p?.reason || "重新考虑",
          },
          candidates: w.candidates.map((c) =>
            ["当前主线", "重点推进"].includes(c.status)
              ? { ...c, status: "继续了解" }
              : c,
          ),
          history: [
            event("重新考虑：" + previous.choiceName, p?.reason || "开始新的草稿"),
            ...w.history,
          ],
        };
      }

      case "SEND_CHAT": {
        const text = typeof p === "string" ? p : p.text;
        if (!text?.trim()) return w;
        if (isLiveWorkspace(w)) {
          if (w.closure && w.closure.status !== "draft") return w;
          const coldStartTurns = w.coldStartTurns ?? (w.chat || []).filter(({ who }) => who === "you").length;
          if (!w.formed && coldStartTurns >= 6 &&
            w.chat.at(-1)?.insight?.foundation && w.chat.at(-1).insight.status === "待确认") return w;
          // 第一句话当前的话题名，侧栏里一眼能认出是哪一场；成形后由草案的标题接手。
          const topic = !w.formed && defaultTitlePattern.test(w.title) ? topicTitle(text) : "";
          return {
            ...w,
            ...(topic && { title: topic }),
            revision: (w.revision || 0) + 1,
            ...(!w.formed && { coldStartTurns: coldStartTurns + 1 }),
            ...(w.formed && !p?.advice && { decisionRounds: decisionRoundCount(w) + 1 }),
            chat: [...(w.chat || []), { ...chatLine("you", text.trim()), ...(p?.attachment && { attachment: p.attachment }) }],
          };
        }
        const context = typeof p === "object" ? p.context : null;
        const candidate = w.candidates.find((c) => c.id === context?.candidateId);
        const criterion = w.criteria.find((k) => k.id === context?.criterionId);
        const reply =
          candidate && criterion
            ? {
                steps: [],
                text: `明白，关于「${candidate.name} · ${criterion.name}」的这条新情况，要更新到对比表里吗？`,
                insight: {
                  apply: {
                    candidateId: candidate.id,
                    candidateName: candidate.name,
                    criterionId: criterion.id,
                    criterionName: criterion.name,
                    cellText: text,
                    cellStatus: "待核实",
                    sourceTitle: "对话补充记录",
                  },
                  baseline: clone(w.cells?.[candidate.id]?.[criterion.id] || {}),
                },
              }
            : interpretMessage(w, text);
        const insight = reply.insight
          ? { ...reply.insight, id: makeId("insight"), status: "待确认", sourceText: text }
          : null;
        return {
          ...w,
          chat: [
            ...(w.chat || []),
            { id: makeId("chat"), who: "you", text },
            { id: makeId("chat"), who: "ai", steps: [], text: reply.text, insight },
          ],
        };
      }

      case "DISMISS_INSIGHT": {
        const dismissed = (w.chat || []).find((m) => m.insight?.id === p)?.insight;
        return {
          ...w,
          // 收起的是开场草案：记下它的样子，之后基本相同的草案不再整卡弹出。
          ...(!w.formed && dismissed?.foundation && { foundationDismissed: draftSignature(dismissed.foundation) }),
          chat: (w.chat || []).map((m) =>
            m.insight?.id === p
              ? { ...m, insight: { ...m.insight, status: "已忽略" } }
              : m,
          ),
        };
      }

      case "SHOW_QUIET_DRAFT": {
        if (!isLiveWorkspace(w)) return w;
        const tucked = (w.chat || []).find((m) => m.insight?.id === p && m.insight.quiet);
        if (!tucked) return w;
        return {
          ...w,
          chat: w.chat.map((m) => m === tucked ? { ...m, insight: { ...m.insight, quiet: false } } : m),
        };
      }

      case "ACCEPT_INSIGHT": {
        const msg = (w.chat || []).find((m) => m.insight?.id === p);
        const insight = msg?.insight;
        if (!insight || insight.status !== "待确认") return w;
        if (
          insight.baseline &&
          JSON.stringify(
            w.cells?.[insight.apply.candidateId]?.[insight.apply.criterionId] || {},
          ) !== JSON.stringify(insight.baseline)
        ) {
          return {
            ...w,
            chat: w.chat.map((m) =>
              m.insight?.id === p
                ? { ...m, insight: { ...m.insight, status: "已失效" } }
                : m,
            ),
          };
        }
        let next = {
          ...w,
          chat: w.chat.map((m) =>
            m.insight?.id === p
              ? { ...m, insight: { ...m.insight, status: "已记下" } }
              : m,
          ),
        };
        if (insight.crystallize) next = crystallize(next, insight);
        if (insight.apply?.addCandidate) next = addProposedCandidate(next, insight.apply.addCandidate);
        else if (insight.apply?.addCriterion) next = addProposedCriterion(next, insight.apply.addCriterion);
        else if (insight.sources?.length) next = applyResearchEvidence(next, insight);
        else if (insight.apply) next = applyInsight(next, insight.apply, insight.sourceText);
        return next;
      }

      case "SET_EXPERT_CONSULTATION":
        return isLiveWorkspace(w) ? { ...w, expertConsultation: Boolean(p) } : w;

      case "APPEND_CHAT": {
        if (!isLiveWorkspace(w)) return w;
        if (p?.revision != null && String(p.revision) !== String(w.revision || 0)) return w;
        if (!p?.text) return w;
        return { ...w, chat: [...(w.chat || []), chatLine("ai", p.text)] };
      }

      case "APPLY_VISUALIZATION": {
        if (!isLiveWorkspace(w) || !p?.visualization || String(p.revision) !== String(w.revision || 0)) return w;
        if (!p.foundation) return w.formed ? { ...w, visualization: p.visualization } : w;
        const message = w.chat.findLast(({ insight }) => insight?.foundation && insight.revision === p.revision);
        if (!message || (w.formed && message.insight.status !== "已记下")) return w;
        return {
          ...w,
          visualization: w.formed ? p.visualization : w.visualization,
          chat: w.chat.map((item) => item === message
            ? { ...item, insight: { ...item.insight, visualization: p.visualization } }
            : item),
        };
      }

      case "ANSWER_QUESTION_BATCH":
        return isLiveWorkspace(w) ? answerLiveBatch(w, p) : w;

      case "ANSWER_CHOICE":
        return isLiveWorkspace(w) ? answerLiveChoice(w, p) : w;

      case "START_DECISION_GUIDANCE":
        return canStartDecisionGuidance(w) ? {
          ...w, guided: true, guidancePending: true, awaitingNextCard: true,
          activeCard: null, pendingQuestions: [], question: "", questionHint: "",
          revision: (w.revision || 0) + 1,
        } : w;

      case "REQUEST_RESEARCH": {
        if (!isLiveWorkspace(w) || !w.formed || w.closure) return w;
        return { ...w, revision: (w.revision || 0) + 1 };
      }

      case "REQUEST_NEXT_STAGE_CARD":
        return isLiveWorkspace(w) && !w.closure && (w.awaitingNextCard || w.pendingNodeTitle || automaticWrapUpDue(w))
          ? { ...w, revision: (w.revision || 0) + 1 } : w;

      case "DISMISS_WRAP_UP": {
        if (w.closure?.status !== "draft") return w;
        const next = { ...w, closure: null, revision: (w.revision || 0) + 1 };
        return next.activeCard || next.pendingQuestions?.length ? next :
          { ...next, awaitingNextCard: true };
      }

      case "CONFIRM_WRAP_UP": {
        if (w.closure?.status !== "draft" || !p?.markdown?.trim()) return w;
        const waiting = p.state === "waiting";
        if (waiting && !p.reviewCondition?.trim() && !p.reviewDate) return w;
        const closure = {
          status: waiting ? "waiting" : "closed",
          markdown: p.markdown.trim().slice(0, 1800),
          reviewCondition: p.reviewCondition?.trim().slice(0, 200) || "",
          reviewDate: p.reviewDate || "",
          date: date(),
        };
        return saveWrapUp({
          ...w, closure, revision: (w.revision || 0) + 1,
          activeCard: null, pendingQuestions: [], awaitingNextCard: false,
        }, closure);
      }

      case "RESUME_WRAP_UP": {
        const node = p?.nodeId ? w.decisionNodes.find(({ id }) => id === p.nodeId) : null;
        if (p?.nodeId && !node) return w;
        const closure = node ? node.snapshot?.closure : w.closure;
        if (!closure || closure.status === "draft" || closure.final || (closure.automatic && node)) return w;
        if (closure.automatic) {
          return { ...w, closure: null, revision: (w.revision || 0) + 1,
            awaitingNextCard: !w.activeCard && !w.pendingQuestions?.length };
        }
        return {
          ...w,
          ...(node && { ...clone(node.snapshot), draftBaseId: node.id, headDecisionId: node.id,
            decisionRounds: node.snapshot?.decisionRounds, branchDrafts: stashActiveDraft(w) }),
          closure: null, revision: (w.revision || 0) + 1,
          decision: null, cardSnapshot: undefined, activeStepLabel: "回看与继续",
          pendingNodeTitle: false, stage: "evidence",
          decisionStage: { id: makeId("stage"), answers: [] }, awaitingNextCard: true,
        };
      }

      case "SET_CELL_DETAIL": {
        if (!isLiveWorkspace(w)) return w;
        const row = w.cells?.[p?.candidateId];
        const cell = row?.[p?.criterionId];
        if (!cell || !p?.key || typeof p.markdown !== "string") return w;
        // 解读跟着格点内容走：内容变了指纹就变，旧解读自然不再命中。
        return {
          ...w,
          cells: { ...w.cells, [p.candidateId]: { ...row, [p.criterionId]: { ...cell, detail: { key: p.key, markdown: p.markdown } } } },
        };
      }

      case "ATTACH_CELL_SOURCE":
      case "DETACH_CELL_SOURCE": {
        if (!isLiveWorkspace(w)) return w;
        const row = w.cells?.[p?.candidateId];
        const cell = row?.[p?.criterionId];
        if (!cell || typeof p?.sourceId !== "string") return w;
        if (action.type === "ATTACH_CELL_SOURCE" && !w.sources.some(({ id }) => id === p.sourceId)) return w;
        // 收录的依据和「同次检索的其他来源」分开记；挂上就是引用，摘掉就两边都不留。
        const supporting = new Set(cell.sourceIds || []);
        const consulted = new Set(cell.consultedSourceIds || []);
        consulted.delete(p.sourceId);
        if (action.type === "ATTACH_CELL_SOURCE") supporting.add(p.sourceId);
        else supporting.delete(p.sourceId);
        if (supporting.size === (cell.sourceIds || []).length &&
          consulted.size === (cell.consultedSourceIds || []).length) return w;
        return {
          ...w,
          cells: { ...w.cells, [p.candidateId]: { ...row, [p.criterionId]: { ...cell, sourceIds: [...supporting], consultedSourceIds: [...consulted] } } },
        };
      }

      case "APPLY_TURN": {
        if (!isLiveWorkspace(w)) return w;
        if (String(p?.revision ?? "") !== String(w.revision || 0)) return w;
        const text = p?.copilot?.text || "";
        const speak = p?.speak === true || p?.researched;
        if (!text && !p?.foundation && !p?.wrapUp && !(p?.tableProposals || []).length && !p?.card && !p?.nodeTitle &&
          !p?.board && p?.visualization === undefined && !p?.advice) return w;
        let next = appendOrchestration(w, {
          text,
          sources: p.copilot?.sources,
          citedIds: p.copilot?.citedIds,
          consultations: p.copilot?.consultations,
          evidenceProposal: p.evidenceProposal,
          proposals: p.tableProposals,
          foundation: p.foundation,
          speak,
          visualization: p.visualization,
        });
        if (p.advice) {
          const { optionId } = p.recommendation || {};
          const options = w.activeCard?.kind === "choice" ? w.activeCard.options || [] : w.candidates || [];
          if (optionId && !w.pendingQuestions?.length &&
            options.some((item) => item.id === optionId && !item.blocked)) {
            next = { ...next, choiceAdvice: { question: w.question, optionId } };
          }
          const advice = p.recommendations || (p.recommendation?.stepId ? [p.recommendation] : []);
          const drafts = (w.pendingQuestions || []).flatMap(({ id, question, options }) => {
            const draft = advice.find(({ stepId, optionId, answer }) => stepId === id &&
              (options?.length ? optionId !== "__custom__" && options.some((option) => option.id === optionId) : answer));
            return draft ? [{ ...draft, question }] : [];
          });
          if (drafts.length) next = { ...next, clozeAdvice: drafts };
        }
        const board = normalizeBoard(p.board);
        if (board) next = { ...next, board: { ...board, supplement: true } };
        if (!w.formed || p.researchOnly) return next;
        if (w.closure && w.closure.status !== "draft") return next;
        if (w.guided) {
          next = {
            ...next, guidancePending: false,
            goal: p.goal || next.goal,
            ...(p.goal && !w.goal && { activeStepLabel: "核实关键条件" }),
            background: mergeBackground(next.background, p.background),
          };
        }
        if (p.visualization !== undefined) next = { ...next, visualization: p.visualization };
        if (w.pendingNodeTitle && p.nodeTitle) next = retitleHead(next, p.nodeTitle);
        if (w.pendingNodeTitle) {
          next = {
            ...next,
            decision: null,
            cardSnapshot: undefined,
            pendingNodeTitle: false,
            decisionStage: { id: makeId("stage"), answers: [] },
            activeStepLabel: p.nextStageTitle || (p.card?.kind === "choice" ? p.card.question : p.card?.questions?.[0]?.question) || "后续安排",
            resumeDraft: (w.resumeDraft || 0) + 1,
          };
        } else if (p.nextStageTitle || (p.nodeTitle && !w.decisionStage)) {
          next = { ...next, activeStepLabel: p.nextStageTitle || p.nodeTitle };
        }
        if (p.wrapUp) {
          if (p.automaticWrapUp) {
            return saveWrapUp({
              ...next, choiceAdvice: null, clozeAdvice: null,
            }, { ...p.wrapUp, automatic: true, final: p.automaticWrapUp.final,
              status: p.wrapUp.state === "waiting" ? "waiting" : "closed", date: date() });
          }
          return { ...next, closure: { ...p.wrapUp, status: "draft" } };
        }
        if (!next.pendingQuestions?.length && (p.card || next.awaitingNextCard || w.pendingNodeTitle)) {
          next = { ...next, ...cardFields(limitStageCard(next, p.card)) };
        }
        if (next.choiceAdvice && next.choiceAdvice.question !== next.question) next = { ...next, choiceAdvice: null };
        if (next.clozeAdvice) {
          const advice = Array.isArray(next.clozeAdvice) ? next.clozeAdvice : [next.clozeAdvice];
          next = { ...next, clozeAdvice: advice.filter(({ stepId, question }) =>
            next.pendingQuestions?.some((item) => item.id === stepId && item.question === question)) };
        }
        return next;
      }

      case "NOTE_RESULT": {
        const item = w.actions.find((a) => a.id === p.id);
        if (!item || item.status === "已完成" || !p.text?.trim()) return w;
        const source = {
          id: makeId("source"),
          title: "核实结果：" + item.title,
          kind: "沟通记录",
          date: date(),
          text: p.text || "",
          candidateId: item.candidateId || "",
        };
        const prevCell =
          (item.criterionId &&
            item.candidateId &&
            w.cells?.[item.candidateId]?.[item.criterionId]) ||
          {};
        const nextText = p.text || prevCell.text || "";
        const cells =
          item.criterionId && item.candidateId
            ? {
                ...w.cells,
                [item.candidateId]: {
                  ...(w.cells[item.candidateId] || {}),
                  [item.criterionId]: {
                    ...prevCell,
                    ...prevCell,
                    summary: autoSummary(nextText) || prevCell.summary || "",
                    text: nextText,
                    status: p.status || prevCell.status || "待核实",
                    sourceIds: [...new Set([...(prevCell.sourceIds || []), source.id])],
                  },
                },
              }
            : w.cells;
        return {
          ...w,
          sources: [...w.sources, source],
          cells,
          actions: w.actions.map((a) =>
            a.id === item.id ? { ...a, status: "已完成" } : a,
          ),
        };
      }

      default:
        return w;
    }
  }, action.workspaceId);
}

export { isLiveWorkspace, tabOf };
