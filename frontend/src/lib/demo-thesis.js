const copy = (value) => JSON.parse(JSON.stringify(value));

const srcMarch = {
  id: "grad-src-03",
  title: "3月升学路线梳理记录",
  kind: "个人决策记录",
  date: "3月18日",
  candidateId: "",
  text: "国内计算机/信管统考考研太卷，一旦失利二战沉没成本太高。决定放弃国内考研，主申港新一年制硕士，明年秋招还能以应届生身份找互联网产品岗。",
};
const srcMay = {
  id: "grad-src-05",
  title: "5月与父母核定的留学预算账单",
  kind: "家庭沟通",
  date: "5月22日",
  candidateId: "",
  text: "和爸妈算清了总账：学费加一年香港生活费总预算控制在 35 万人民币以内，超过这个数家里压力太大。专业只申偏技术/产品的信管与数据科学，不读高价纯商科。",
};
const srcSept = {
  id: "grad-src-09",
  title: "9月雅思成绩单与首轮投递清单",
  kind: "申请材料",
  date: "9月10日",
  candidateId: "",
  text: "8月底雅思出分总分 6.5（小分均满 6.0），不再浪费精力刷 7.0。敲定首轮投递 4 所梯度：港大商业分析（冲刺）、港中文信息工程（主申第一志愿）、新加坡国大信管（冲刺）、港城大数据科学（保底）。",
};
const srcCityU = {
  id: "grad-src-cityu",
  title: "港城大 MSc Data Science 录取通知书",
  kind: "录取邮件",
  date: "11月16日",
  candidateId: "opt-lock-cityu",
  text: "恭喜获得香港城市大学数据科学理学硕士推研录取。学费总计 24.6 万港币（约 22.8 万人民币），需在规定截止日期前缴纳 50,000 港币（约 4.6 万人民币）留位费，逾期自动取消席位且留位费不予退还。",
};
const srcCUHK = {
  id: "grad-src-cuhk",
  title: "港中文信息工程笔面试复盘记录",
  kind: "面试记录",
  date: "11月12日",
  candidateId: "opt-wait-cuhk",
  text: "11月12日完成港中文第一志愿面试，两位教授对过往 AI 产品实习经历很感兴趣，互动顺畅。学费约 26 万港币（加生活费总计约 31 万人民币），完全符合 35 万总预算，但官方尚未发正式推研邮件。",
};

const snapMarch = {
  demoScenario: "thesis",
  demoStage: "grad-march",
  activeStepLabel: "3月 · 升学主线抉择",
  questionKind: "preference",
  tableKind: "preference",
  title: "26Fall 港新硕士申请陪跑",
  question: "大三下升学主线怎么定？",
  cardSnapshot: {
    kind: "choice",
    date: "3月18日",
    question: "大三下升学主线怎么定？",
    chosenTitle: "主申港新一年制硕士",
    choiceId: "hk-1yr",
    rationale: srcMarch.text,
  },
  candidates: [
    {
      id: "hk-1yr",
      name: "主申港新一年制硕士",
      role: "学制短、不赌一考定终身，明年秋招无缝衔接互联网校招",
      status: "已选择",
    },
    {
      id: "kaoyan",
      name: "脱产备战国内统考考研",
      role: "学费低，但热门专业录取率低、一旦失利二战时间成本高",
      status: "未选择",
    },
  ],
  arenaIds: ["hk-1yr", "kaoyan"],
  criteria: [{ id: "route", name: "路线取舍", priority: "优先考虑", description: "时间成本与容错率" }],
  cells: {
    "hk-1yr": {
      route: { summary: "一年学制·容错率高", text: srcMarch.text, status: "个人取舍", sourceIds: ["grad-src-03"] },
    },
    kaoyan: {
      route: { summary: "统考极卷·耗时长", text: "不愿承担二战风险", status: "个人取舍", sourceIds: ["grad-src-03"] },
    },
  },
  sources: [copy(srcMarch)],
  decision: { choiceId: "hk-1yr", choiceName: "主申港新一年制硕士", rationale: srcMarch.text, decidedAt: "3月18日" },
  chat: [{ id: "grad-c-03", who: "you", text: srcMarch.text }],
};

const snapMay = {
  demoScenario: "thesis",
  demoStage: "grad-may",
  activeStepLabel: "5月 · 锁定留学预算",
  questionKind: "preference",
  tableKind: "cloze",
  title: "26Fall 港新硕士申请陪跑",
  question: "和父母商量后，留学总花费硬上限与专业方向边界是多少？",
  cardSnapshot: {
    kind: "cloze",
    date: "5月22日",
    question: "和父母商量后，留学总花费硬上限与专业方向边界是多少？",
    filledAnswer: "学费 + 生活费总预算 ≤ 35 万人民币；只申信管与数据科学，不读高价纯商科",
    rationale: srcMay.text,
    presets: [
      {
        label: "放宽总预算至 42 万人民币（允许承担保底留位费）",
        value: "家庭同意放宽总预算上限至 42 万人民币，必要时可承担保底校留位费",
        shortLabel: "放宽预算至42万",
        budgetCap: 42,
      },
      {
        label: "收紧总预算至 28 万人民币（只读高性价比理工项目）",
        value: "总预算严格控制在 28 万人民币以内，超出则优先直接秋招就业",
        shortLabel: "收紧预算至28万",
        budgetCap: 28,
      },
    ],
  },
  candidates: [
    { id: "budget-35", name: "总预算 ≤ 35万人民币", role: "含学费与一年生活费硬上限", status: "已选择" },
    { id: "budget-open", name: "不设预算上限", role: "包含40万+商科项目", status: "未选择" },
  ],
  arenaIds: ["budget-35", "budget-open"],
  criteria: [{ id: "budget", name: "家庭预算边界", priority: "必须满足", description: "学费与生活费总包上限" }],
  cells: {
    "budget-35": {
      budget: { summary: "≤ 35万·偏技术与产品", text: srcMay.text, status: "个人取舍", sourceIds: ["grad-src-05"] },
    },
    "budget-open": {
      budget: { summary: "超出家庭舒适区", text: "纯商科学费过高", status: "个人取舍", sourceIds: ["grad-src-05"] },
    },
  },
  sources: [copy(srcMarch), copy(srcMay)],
  decision: { choiceId: "budget-35", choiceName: "总预算 ≤ 35 万人民币", rationale: srcMay.text, decidedAt: "5月22日" },
  chat: [
    { id: "grad-c-03", who: "you", text: srcMarch.text },
    { id: "grad-c-05", who: "you", text: srcMay.text },
  ],
};

const snapSept = {
  demoScenario: "thesis",
  demoStage: "grad-sept",
  activeStepLabel: "9月 · 首轮投递策略",
  questionKind: "preference",
  tableKind: "choice",
  title: "26Fall 港新硕士申请陪跑",
  question: "8 月底雅思 6.5 出分（小分均达 6.0），接下来重刷语言还是立刻赶第一轮网申？",
  cardSnapshot: {
    kind: "choice",
    date: "9月10日",
    question: "8 月底雅思 6.5 出分（小分均达 6.0），接下来重刷语言还是立刻赶第一轮网申？",
    chosenTitle: "抢9月首轮投递4校",
    choiceId: "round1-go",
    rationale: srcSept.text,
  },
  candidates: [
    {
      id: "round1-go",
      name: "抢9月首轮投递4校",
      role: "港硕先到先得，按「冲刺+港中文主申+港城大保底」立刻递交",
      status: "已选择",
    },
    {
      id: "retake-7",
      name: "推迟网申重刷雅思7.0",
      role: "10月再考冲刺7.0申港大商科，但可能错过首轮滚动录取窗口",
      status: "未选择",
    },
  ],
  arenaIds: ["round1-go", "retake-7"],
  criteria: [{ id: "timing", name: "网申时机策略", priority: "优先考虑", description: "滚动录取节奏权衡" }],
  cells: {
    "round1-go": {
      timing: { summary: "抢首轮先发优势", text: srcSept.text, status: "个人取舍", sourceIds: ["grad-src-09"] },
    },
    "retake-7": {
      timing: {
        summary: "延误首轮风险大",
        text: "6.5已够理工信管门槛",
        status: "个人取舍",
        sourceIds: ["grad-src-09"],
      },
    },
  },
  sources: [copy(srcMarch), copy(srcMay), copy(srcSept)],
  decision: { choiceId: "round1-go", choiceName: "抢9月首轮投递4校", rationale: srcSept.text, decidedAt: "9月10日" },
  chat: [
    { id: "grad-c-05", who: "you", text: srcMay.text },
    { id: "grad-c-09", who: "you", text: srcSept.text },
  ],
};

export const thesisDemo = {
  id: "ws-grad",
  demoScenario: "thesis",
  demoVersion: 3,
  title: "26Fall 港新硕士申请陪跑",
  goal: "在 35 万总预算内读对口一年硕，衔接互联网 AI 产品秋招。",
  framework: "selection",
  formed: true,
  stage: "evidence",
  demoStage: "grad-nov-deposit",
  questionId: "grad-q-deposit",
  questionKind: "comparison",
  tableKind: "comparison",
  activeStepLabel: "11月 · 留位费撞期抉择",
  question: "时间差与预算账已核清，11 月这笔 5 万港币留位费怎么选？",
  questionHint: "对照下方两套行动方案的预算与踏空风险，确认本阶段决定。",
  choiceLabel: "确认 11 月留位费决定",
  rules: { budgetCap: 35 },
  pendingQuestions: [
    {
      id: "grad-cloze-deadline",
      stepLabel: "第 1 / 2 题 · 核实截止窗口",
      question: "港城大这笔 5 万港币留位费最晚哪天截止？发邮件问过能不能延期吗？",
      hint: "保底校港城大先发了 Offer，但第一志愿港中文刚面完还没出结果，先摸清硬截止日。",
      placeholder: "输入留位费截止日期与延期答复…",
      presets: [
        {
          label: "11月30日硬截止，学院刚回复不给延期",
          value: "11月30日截止，发邮件问过招生办，明确回复今年申请量大不接受延期",
          cellPatch: {
            candidateId: "opt-lock-cityu",
            criterionId: "window",
            summary: "11.30硬截止·不可延期",
            text: "港城大录取信要求 11 月 30 日前缴清 5 万港币，招生办邮件明确回复不批准延期，必须在月底前做决定。",
            status: "部分满足",
            sourceTitle: "港城大招生办延期询问回复",
            sourceKind: "院系邮件",
          },
        },
        {
          label: "12月15日截止，成功争取到了两周宽限期",
          value: "发邮件说明跨境汇款情况后，学院同意宽限两周至 12 月 15 日",
          cellPatch: {
            candidateId: "opt-lock-cityu",
            criterionId: "window",
            summary: "宽限至12.15·可等港中文",
            text: "向港城大申请延期获批，留位费截止日延至 12 月 15 日，留出了等第一志愿开奖的缓冲期。",
            status: "满足",
            sourceTitle: "港城大留位费延期获批邮件",
            sourceKind: "院系邮件",
          },
        },
      ],
      targetCell: {
        candidateId: "opt-lock-cityu",
        criterionId: "window",
        defaultStatus: "部分满足",
        sourceTitle: "港城大留位费截止核实",
        sourceKind: "个人核实",
      },
    },
    {
      id: "grad-cloze-cuhk",
      stepLabel: "第 2 / 2 题 · 核对主申进度与预算承受力",
      question: "第一志愿港中文预计什么时候出结果？万一 5 万留位费打水漂，家里能接受吗？",
      hint: "对照 5 月定下的 35 万总预算红线，算清「白交保底费后再去港中文」的总账。",
      placeholder: "输入港中文预计出分时间及家庭对 5 万沉没成本的态度…",
      presets: [
        {
          label: "预计12月中旬才出；白交5万会超35万预算，太肉疼",
          value: "问了上届学长，港中文第一批推研要12月中旬才发；如果白交4.6万人民币再去港中文，总开销近36万超预算了",
          cellPatch: {
            candidateId: "opt-lock-cityu",
            criterionId: "budget-fit",
            summary: "若弃保底换校将超预算(35.6w)",
            text: "若直接读城大总花费约 30 万（满足预算）；但若交了 4.6 万留位费后改去港中文，总花费将升至 35.6 万，突破 5 月定的 35 万红线。",
            status: "不满足",
            sourceTitle: "家庭留位费沉没成本核算",
            sourceKind: "家庭沟通",
          },
        },
        {
          label: "学长说月底就有消息；爸妈愿意多出5万买个稳妥",
          value: "同批面试群听说月底前会发一批推研；爸妈明确表示万一撞期，愿意额外承担这笔留位费买保底安心",
          cellPatch: {
            candidateId: "opt-lock-cityu",
            criterionId: "budget-fit",
            summary: "父母同意追加预算兜底",
            text: "父母明确支持在必要时额外承担 4.6 万人民币留位费作为安全垫，不因保底费放弃第一志愿。",
            status: "满足",
            sourceTitle: "父母追加保底预算沟通",
            sourceKind: "家庭沟通",
          },
        },
      ],
      targetCell: {
        candidateId: "opt-lock-cityu",
        criterionId: "budget-fit",
        defaultStatus: "部分满足",
        sourceTitle: "港中文进度与预算承受力核实",
        sourceKind: "家庭沟通",
      },
    },
  ],
  candidates: [
    {
      id: "opt-lock-cityu",
      name: "先交港城大 5 万留位费锁保底",
      role: "100% 确保今年有港前五可读，同时继续等港中文开奖",
      status: "待选择",
    },
    {
      id: "opt-wait-cuhk",
      name: "拒交城大省下 5 万，等港中文 + 加申港理工",
      role: "严守 35 万预算不花冤枉钱，花 1500 元加申港理工延后保底期",
      status: "待选择",
    },
  ],
  arenaIds: ["opt-lock-cityu", "opt-wait-cuhk"],
  criteria: [
    {
      id: "window",
      name: "截止与开奖时间差",
      priority: "优先考虑",
      description: "城大缴费截止日与港中文发榜窗口是否错开",
    },
    {
      id: "budget-fit",
      name: "总花费（35万红线）",
      priority: "必须满足",
      description: "5月已锁定学费+生活费总预算不超过 35 万人民币",
    },
    {
      id: "career-fit",
      name: "课程与AI产品对口度",
      priority: "优先考虑",
      description: "毕业回内地投递互联网 AI 产品岗的认可度",
    },
    { id: "safety", name: "失学踏空风险", priority: "优先考虑", description: "万一主申未录是否有稳妥退路" },
  ],
  cells: {
    "opt-lock-cityu": {
      window: {
        summary: "待核实截止与延期答复",
        text: "需确认港城大 5 万港币留位费硬截止日期及是否允许宽限。",
        status: "待核实",
        sourceIds: ["grad-src-cityu"],
      },
      "budget-fit": {
        summary: "待算换校沉没总账",
        text: "直接就读城大总花费约 30 万；若交费后改去港中文，需叠加 4.6 万人民币沉没成本。",
        status: "待核实",
        sourceIds: ["grad-src-05", "grad-src-cityu"],
      },
      "career-fit": {
        summary: "偏算法工程·产品牌子次优",
        text: "数据科学课程扎实，但回内地大厂过简历关时院校光环略逊于港前三。",
        status: "部分满足",
        sourceIds: ["grad-src-cityu"],
      },
      safety: {
        summary: "零踏空风险·兜底最稳",
        text: "已拿到正式录取通知书，交费即锁定 26Fall 入学席位。",
        status: "满足",
        sourceIds: ["grad-src-cityu"],
      },
    },
    "opt-wait-cuhk": {
      window: {
        summary: "11.12已面完·等首批发榜",
        text: "港中文面试表现良好，按往年节奏面后 2–4 周出第一批推研结果。",
        status: "部分满足",
        sourceIds: ["grad-src-cuhk"],
      },
      "budget-fit": {
        summary: "总花费约31万·严守预算",
        text: "不白交 4.6 万留位费，港中文总开销约 31 万人民币，稳稳控制在 35 万预算内。",
        status: "满足",
        sourceIds: ["grad-src-05", "grad-src-cuhk"],
      },
      "career-fit": {
        summary: "港前三Title·大厂产品认可高",
        text: "港中文信管/信工往届毕业生进腾讯、字节产品岗比例高，校友内推多。",
        status: "满足",
        sourceIds: ["grad-src-cuhk"],
      },
      safety: {
        summary: "短期无Offer在手·需补申",
        text: "放弃城大后有 3 周空窗期，需同步花 1500 元补申港理工 IT 硕士作新保底。",
        status: "部分满足",
        sourceIds: ["grad-src-09"],
      },
    },
  },
  sources: [srcMarch, srcMay, srcSept, srcCityU, srcCUHK].map(copy),
  actions: [],
  hypotheses: [],
  milestones: [],
  leap: { runway: "", downside: "", reversible: "" },
  pathSteps: [],
  previousDecision: null,
  currentTask: null,
  decision: null,
  decisionNodes: [
    {
      id: "grad-n1",
      parentId: null,
      date: "3月18日",
      title: "3月 · 主申港新一年硕",
      origin: "confirmed",
      snapshot: copy(snapMarch),
    },
    {
      id: "grad-n2",
      parentId: "grad-n1",
      date: "5月22日",
      title: "5月 · 锁35万总预算",
      origin: "confirmed",
      snapshot: copy(snapMay),
    },
    {
      id: "grad-n3",
      parentId: "grad-n2",
      date: "9月10日",
      title: "9月 · 雅思6.5抢首轮",
      origin: "confirmed",
      snapshot: copy(snapSept),
    },
  ],
  headDecisionId: "grad-n3",
  draftBaseId: "grad-n3",
  branches: [],
  legacyBranches: [],
  history: [],
  suggestions: [],
  tabs: [{ id: "comparison", type: "comparison", title: "决策单" }],
  activeTab: "comparison",
  selectedCell: null,
  chat: [
    {
      id: "grad-chat-1",
      who: "you",
      text: "保底的港城大数据科学今天突然发正式 Offer 了，催交 5 万港币留位费！但我上周刚面完最想去的港中文，感觉聊得挺好的，现在到底交不交这 5 万啊？",
    },
    {
      id: "grad-chat-2",
      who: "ai",
      steps: [],
      text: "每年 11 月港校都会用留位费打时间差，先别慌。你 5 月和家里定下的总预算是 35 万人民币——如果交了城大这 4.6 万再去港中文，总账就会超预算。我们先在左边把两道关键时间与预算题核清，再拍板怎么走。",
    },
  ],
};

export function nextThesisQuestion(workspace) {
  return workspace;
}

export function branchThesisAfterRevision(saved, demoStage, payload = {}) {
  if (demoStage === "grad-march" && payload.choiceId === "kaoyan") {
    return {
      ...saved,
      decision: null,
      cardSnapshot: undefined,
      stage: "tradeoff",
      demoStage: "grad-july-kaoyan",
      questionId: "grad-q-kaoyan-school",
      questionKind: "comparison",
      tableKind: "comparison",
      activeStepLabel: "7月 · 考研择校定档",
      question: "转入国内统考考研分支：7 月暑期强化阶段，目标院校定哪一档？",
      questionHint: "国内考研只能填报一所第一志愿，需在名校上限与一志愿上岸率之间权衡。",
      choiceLabel: "确认考研一志愿院校",
      pendingQuestions: [],
      candidates: [
        {
          id: "ky-985",
          name: "冲刺华东 985 信管专硕",
          role: "平台光环对标港前三，但统考报录比约 12:1",
          status: "待选择",
        },
        {
          id: "ky-211",
          name: "稳守财经/理工 211 本专业",
          role: "专业课给分稳、一志愿录取率高，免去二战风险",
          status: "待选择",
        },
      ],
      arenaIds: ["ky-985", "ky-211"],
      criteria: [
        { id: "pass-rate", name: "一志愿上岸确定性", priority: "必须满足", description: "避免落榜二战耽误应届校招" },
        { id: "brand", name: "互联网产品简历认可度", priority: "优先考虑", description: "大厂校招目标院校梯度" },
      ],
      cells: {
        "ky-985": {
          "pass-rate": {
            summary: "复试线波动大·容错低",
            text: "近年统考缩招明显，初试需 390+ 才稳妥。",
            status: "部分满足",
            sourceIds: [],
          },
          brand: {
            summary: "大厂Target院校背书强",
            text: "过互联网头部产品初筛优势明显。",
            status: "满足",
            sourceIds: [],
          },
        },
        "ky-211": {
          "pass-rate": {
            summary: "统考名额充裕·上岸稳",
            text: "每年招收 40+ 统考生，保护一志愿。",
            status: "满足",
            sourceIds: [],
          },
          brand: {
            summary: "需搭配一段大厂实习补齐",
            text: "院校牌子中规中矩，读研期间需多攒实习。",
            status: "部分满足",
            sourceIds: [],
          },
        },
      },
    };
  }

  if (demoStage === "grad-may") {
    const numMatch = String(payload.value || "").match(/(\d{2,3})/);
    const cap = payload.preset?.budgetCap || (numMatch ? Number(numMatch[1]) : 40);
    const cityuSwitchOk = cap >= 36;
    const cuhkOk = cap >= 31;
    return {
      ...saved,
      decision: null,
      cardSnapshot: undefined,
      stage: "tradeoff",
      demoStage: "grad-nov-rebudget",
      questionId: `grad-q-deposit-${cap}`,
      questionKind: "comparison",
      tableKind: "comparison",
      activeStepLabel: `11月 · ${cap}w预算下留位费抉择`,
      question: `总预算调整为 ${cap} 万人民币后，11 月港城大 5 万留位费怎么选？`,
      questionHint: cityuSwitchOk
        ? `新预算(${cap}w)已足以覆盖「先交城大留位费再换去港中文(35.6w)」的沉没成本，两套方案均不超红线。`
        : `收紧至 ${cap} 万预算后，超过上限的方案已自动标为低于底线。`,
      choiceLabel: "确认本分支留位费决定",
      rules: { budgetCap: cap },
      pendingQuestions: [],
      candidates: copy(thesisDemo.candidates).map((c) => ({
        ...c,
        blocked: c.id === "opt-lock-cityu" ? cap < 30 : !cuhkOk,
      })),
      arenaIds: ["opt-lock-cityu", "opt-wait-cuhk"],
      criteria: [
        { id: "window", name: "截止与开奖时间差", priority: "优先考虑", description: "城大缴费截止日与港中文发榜窗口" },
        {
          id: "budget-fit",
          name: `总花费（${cap}万红线）`,
          priority: "必须满足",
          description: `当前分支设定总预算上限 ${cap} 万人民币`,
        },
        {
          id: "career-fit",
          name: "课程与AI产品对口度",
          priority: "优先考虑",
          description: "毕业投递互联网 AI 产品岗认可度",
        },
        { id: "safety", name: "失学踏空风险", priority: "优先考虑", description: "是否有保底录取在手" },
      ],
      cells: {
        "opt-lock-cityu": {
          ...copy(thesisDemo.cells["opt-lock-cityu"]),
          window: {
            summary: "11.30截止·先锁保底席位",
            text: "月底前缴清即锁定港城大席位。",
            status: "满足",
            sourceIds: ["grad-src-cityu"],
          },
          "budget-fit": {
            summary: cityuSwitchOk
              ? `换校总计35.6w·在${cap}w预算内`
              : cap >= 30
                ? `若换校35.6w将超${cap}w红线`
                : `读城大30w亦超${cap}w红线`,
            text: cityuSwitchOk
              ? `即便后续放弃 4.6 万留位费改去港中文，总开销 35.6 万仍在 ${cap} 万新预算上限内。`
              : `叠加留位费后总成本超出 ${cap} 万预算红线。`,
            status: cityuSwitchOk ? "满足" : "不满足",
            sourceIds: ["grad-src-cityu"],
          },
        },
        "opt-wait-cuhk": {
          ...copy(thesisDemo.cells["opt-wait-cuhk"]),
          "budget-fit": {
            summary: cuhkOk ? `总花费31w·符合${cap}w预算` : `31w超出${cap}w预算红线`,
            text: cuhkOk
              ? `省下留位费后总开销约 31 万，满足 ${cap} 万上限。`
              : `港中文一年总开销约 31 万，高于 ${cap} 万预算上限。`,
            status: cuhkOk ? "满足" : "不满足",
            sourceIds: ["grad-src-cuhk"],
          },
        },
      },
    };
  }

  if (demoStage === "grad-sept" && payload.choiceId === "retake-7") {
    return {
      ...saved,
      decision: null,
      cardSnapshot: undefined,
      stage: "tradeoff",
      demoStage: "grad-oct-round2",
      questionId: "grad-q-round2",
      questionKind: "comparison",
      tableKind: "comparison",
      activeStepLabel: "10月 · 二轮投递组合抉择",
      question: "10 月中旬二刷雅思考出 7.0，但首轮已截止，第二轮网申主攻哪套组合？",
      questionHint: "雅思 7.0 解锁了商科/BA 高门槛项目，但二轮剩余名额比首轮少。",
      choiceLabel: "确认 10 月二轮投递方案",
      pendingQuestions: [],
      candidates: [
        {
          id: "r2-ba",
          name: "冲刺港大商业分析 + 新国大信管",
          role: "充分发挥雅思 7.0 优势冲顶，同步加申港理工兜底",
          status: "待选择",
        },
        {
          id: "r2-safe",
          name: "稳申港中文信工 + 港城大数据科学二轮",
          role: "避开商科神仙打架，优先确保年前拿到推研信",
          status: "待选择",
        },
      ],
      arenaIds: ["r2-ba", "r2-safe"],
      criteria: [
        { id: "quota", name: "二轮剩余录取名额", priority: "必须满足", description: "避免二轮全聚德" },
        { id: "ceiling", name: "院校与项目上限", priority: "优先考虑", description: "雅思 7.0 带来的名校溢价" },
      ],
      cells: {
        "r2-ba": {
          quota: {
            summary: "竞争激烈·需港理工保底",
            text: "热门 BA 二轮席位紧缩，搭配港理工可防踏空。",
            status: "部分满足",
            sourceIds: [],
          },
          ceiling: {
            summary: "港大/新国大顶配Title",
            text: "7.0 语言分不再受限，回国秋招简历极具竞争力。",
            status: "满足",
            sourceIds: [],
          },
        },
        "r2-safe": {
          quota: {
            summary: "理工科二轮名额较充裕",
            text: "信工与数据科学二轮仍有较多滚动名额。",
            status: "满足",
            sourceIds: [],
          },
          ceiling: {
            summary: "稳居港前五·性价比高",
            text: "学费控制在预算内且课程贴合 AI 产品技术底座。",
            status: "满足",
            sourceIds: [],
          },
        },
      },
    };
  }

  return saved;
}

export function thesisReply(workspace, text) {
  const topic = String(text || "").trim();
  if (!topic) return { text: "随时跟我说学校刚发的新邮件或家里的想法。", steps: [] };

  if (/港中文.*(录|offer|推研|发了|过了)/i.test(topic)) {
    return {
      steps: [],
      text: "太棒了！第一志愿港中文既然已经发推研信，留位费撞期的纠结直接解开了——完全不用给港城大交那 5 万港币了，总花费还能稳稳控在 31 万预算内！要不要把港中文录取的好消息同步到面板？",
      insight: {
        apply: {
          candidateId: "opt-wait-cuhk",
          candidateName: "拒交城大省下 5 万，等港中文",
          criterionId: "safety",
          criterionName: "失学踏空风险",
          cellSummary: "港中文已发推研·零风险",
          cellText: "已收到港中文第一志愿推研邮件，无需再交城大保底留位费，直接锁定主申项目。",
          cellStatus: "满足",
          sourceTitle: "港中文推研录取消息",
        },
      },
    };
  }

  if (/延期|宽限/.test(topic) && /批了|同意|可以/.test(topic)) {
    return {
      steps: [],
      text: "争取到延期就主动多了！把新截止日同步到表格后，你可以安心等港中文这批结果出来再决定汇款。",
      insight: {
        apply: {
          candidateId: "opt-lock-cityu",
          candidateName: "先交港城大 5 万留位费锁保底",
          criterionId: "window",
          criterionName: "截止与开奖时间差",
          cellSummary: "已获批延期·可等主申开奖",
          cellText: topic,
          cellStatus: "满足",
          sourceTitle: "留位费延期最新沟通",
        },
      },
    };
  }

  return {
    steps: [],
    text: "这条消息会影响截止时间、总预算，还是你对学校的偏好？可以补充具体变化。",
  };
}
