const copy = (value) => JSON.parse(JSON.stringify(value));

const src03 = {
  id: "job-src-03",
  title: "3月春招方向复盘",
  kind: "个人决策记录",
  date: "3月12日",
  candidateId: "",
  text: "做过一段后端项目但对纯写业务 CRUD 没热情，大创带队做过知识库问答应用更有成就感。决定春招主攻 AI / 大模型产品经理赛道，不再海投后端研发。",
};
const src05 = {
  id: "job-src-05",
  title: "5月暑期实习入职星野互动记录",
  kind: "实习记录",
  date: "5月18日",
  candidateId: "",
  text: "放弃一家传统银行科技部暑期，选择星野互动 AI 产品实习：直属学姐承诺带做一次智能客服 Agent 完整改版，原计划冲刺 8 月底暑期转正留用。",
};
const src08 = {
  id: "job-src-08",
  title: "8月星野HC缩编通知与秋招底线设定",
  kind: "关键变故",
  date: "8月26日",
  candidateId: "",
  text: "8月底星野业务线调整，本批次暑期实习生全部无转正 HC（原留用分支终止）。带着已上线的 Agent 项目履历全力转战正式秋招，定下硬底线：税前总包不低于 32 万/年，拒绝纯内部边缘工具组。",
};
const src10 = {
  id: "job-src-10",
  title: "10月秋招意向书初筛记录",
  kind: "秋招盘点",
  date: "10月24日",
  candidateId: "",
  text: "秋招共拿到 3 家意向：澜舟企服开奖 26.6 万（低于 32 万底线，留作保底不签）；集中精力推进「字节星海 · 商业化 AI 产品」与「蔚蓝智能 · 大模型平台产品」两家进入最终谈薪。",
};
const srcByte = {
  id: "job-src-byte",
  title: "字节星海 · 正式 Offer 薪资与沟通记录",
  kind: "Offer邮件",
  date: "11月23日",
  candidateId: "offer-byte",
  text: "岗位：商业化 AI 产品经理。薪资结构：26k × 16 薪 + 1 万签字费，首年税前总包约 42.6 万，房补另算。业务负责广告投放智能创意生成，属核心营收线；直属 Leader 坦言日常晚 10:00–10:30 下班，偶有周末应急。",
};
const srcWeilan = {
  id: "job-src-weilan",
  title: "蔚蓝智能 · 正式 Offer 薪资与沟通记录",
  kind: "Offer邮件",
  date: "11月24日",
  candidateId: "offer-weilan",
  text: "岗位：大模型平台产品经理。薪资结构：22k × 16 薪（双边 12% 全额公积金），首年税前总包约 35.2 万。负责模型评测与知识库检索工具链，早 10 晚 7:30 双休不打卡；产品总监终面明确承诺亲自担任应届导师。",
};
const srcLanzhou = {
  id: "job-src-lanzhou",
  title: "澜舟企服 · 秋招薪资沟通邮件",
  kind: "Offer邮件",
  date: "10月20日",
  candidateId: "offer-lanzhou",
  text: "岗位：企服后台产品经理。薪资结构：19k × 14 薪，总包约 26.6 万，低于 8 月设定的 32 万秋招硬底线。",
};

const snap03 = {
  demoScenario: "intern",
  demoStage: "job-march",
  activeStepLabel: "3月 · 春招赛道抉择",
  questionKind: "preference",
  tableKind: "choice",
  title: "AI 产品岗春招到秋招陪跑",
  question: "大三春招启动：主攻 AI 产品经理还是继续投传统后端开发？",
  cardSnapshot: {
    kind: "choice",
    date: "3月12日",
    question: "大三春招启动：主攻 AI 产品经理还是继续投传统后端开发？",
    chosenTitle: "聚焦 AI 产品经理",
    choiceId: "ai-pm",
    rationale: src03.text,
  },
  candidates: [
    { id: "ai-pm", name: "聚焦 AI 产品经理", role: "结合大创问答项目优势，集中打磨 AI 产品作品集", status: "已选择" },
    {
      id: "backend",
      name: "传统后端开发",
      role: "Java 校招 HC 基数更大，但需大量时间补刷算法与八股",
      status: "未选择",
    },
  ],
  arenaIds: ["ai-pm", "backend"],
  criteria: [{ id: "track", name: "职业赛道契合度", priority: "优先考虑", description: "能力积累与长期意愿" }],
  cells: {
    "ai-pm": {
      track: { summary: "有AI问答项目积累", text: src03.text, status: "个人取舍", sourceIds: ["job-src-03"] },
    },
    backend: {
      track: { summary: "缺乏刷题热情", text: "不愿长期写纯业务CRUD", status: "个人取舍", sourceIds: ["job-src-03"] },
    },
  },
  sources: [copy(src03)],
  decision: { choiceId: "ai-pm", choiceName: "聚焦 AI 产品经理", rationale: src03.text, decidedAt: "3月12日" },
  chat: [{ id: "job-c-03", who: "you", text: src03.text }],
};

const snap05 = {
  demoScenario: "intern",
  demoStage: "job-may",
  activeStepLabel: "5月 · 暑期实习抉择",
  questionKind: "preference",
  tableKind: "choice",
  title: "AI 产品岗春招到秋招陪跑",
  question: "5 月暑期实习去向：去星野互动做 Agent 改版，还是去银行科技部？",
  cardSnapshot: {
    kind: "choice",
    date: "5月18日",
    question: "5 月暑期实习去向：去星野互动做 Agent 改版，还是去银行科技部？",
    chosenTitle: "星野互动暑期实习",
    choiceId: "xingye-summer",
    rationale: src05.text,
  },
  candidates: [
    {
      id: "xingye-summer",
      name: "星野互动暑期实习",
      role: "独立跟完智能客服 Agent 上线，争取暑期转正",
      status: "已选择",
    },
    {
      id: "bank-summer",
      name: "传统银行科技部实习",
      role: "工作清闲且有稳妥转正名额，但偏内部流程背书较弱",
      status: "未选择",
    },
  ],
  arenaIds: ["xingye-summer", "bank-summer"],
  criteria: [{ id: "summer", name: "暑期履历含金量", priority: "优先考虑", description: "能否产出完整AI项目" }],
  cells: {
    "xingye-summer": {
      summer: { summary: "独立负责Agent改版", text: src05.text, status: "个人取舍", sourceIds: ["job-src-05"] },
    },
    "bank-summer": {
      summer: { summary: "内部文档整理为主", text: "缺乏C端与AI实战", status: "个人取舍", sourceIds: ["job-src-05"] },
    },
  },
  sources: [copy(src03), copy(src05)],
  decision: { choiceId: "xingye-summer", choiceName: "星野互动暑期实习", rationale: src05.text, decidedAt: "5月18日" },
  chat: [{ id: "job-c-05", who: "you", text: src05.text }],
};

const snap08 = {
  demoScenario: "intern",
  demoStage: "job-aug",
  activeStepLabel: "8月 · 设定秋招底线",
  questionKind: "preference",
  tableKind: "cloze",
  title: "AI 产品岗春招到秋招陪跑",
  question: "暑期转正通道关闭，转战正式秋招的薪资与业务底线定多少？",
  cardSnapshot: {
    kind: "cloze",
    date: "8月26日 · 分支转折",
    question: "暑期转正通道关闭，转战正式秋招的薪资与业务底线定多少？",
    filledAnswer: "首年税前总包 ≥ 32 万/年；只接有真实落地场景的 AI 产品岗，拒接边缘内部工具组",
    rationale: src08.text,
    presets: [
      {
        label: "放宽底线至 25 万/年（优先稳妥保底，接受二线企服）",
        value: "行情偏紧，将秋招首年税前底线放宽至 25 万/年，优先确保有稳妥 Offer 保底",
        shortLabel: "放宽底线至25w",
        salaryFloor: 25,
      },
      {
        label: "提高底线至 40 万/年（非一线大厂高包不签）",
        value: "手握完整 Agent 上线经历，将秋招底线提高至税前 40 万/年，只签头部核心大包",
        shortLabel: "提高底线至40w",
        salaryFloor: 40,
      },
    ],
  },
  candidates: [
    { id: "floor-32", name: "总包 ≥ 32万 · 核心AI岗", role: "正式秋招筛选红线", status: "已选择" },
    { id: "floor-any", name: "降薪保底先签再说", role: "低于预期", status: "未选择" },
  ],
  arenaIds: ["floor-32", "floor-any"],
  criteria: [{ id: "floor", name: "秋招硬底线", priority: "必须满足", description: "最低总包与业务含金量" }],
  cells: {
    "floor-32": {
      floor: { summary: "税前 ≥ 32w · 拒边缘岗", text: src08.text, status: "个人取舍", sourceIds: ["job-src-08"] },
    },
    "floor-any": {
      floor: {
        summary: "易浪费应届生身份",
        text: "已有完整AI实习背书，不盲目贱卖",
        status: "个人取舍",
        sourceIds: ["job-src-08"],
      },
    },
  },
  sources: [copy(src03), copy(src05), copy(src08)],
  decision: { choiceId: "floor-32", choiceName: "重启秋招·定32w底线", rationale: src08.text, decidedAt: "8月26日" },
  chat: [{ id: "job-c-08", who: "you", text: src08.text }],
};

const snap10 = {
  demoScenario: "intern",
  demoStage: "job-oct",
  activeStepLabel: "10月 · 意向书签约策略",
  questionKind: "preference",
  tableKind: "choice",
  title: "AI 产品岗春招到秋招陪跑",
  question: "10 月澜舟企服率先开奖 26.6 万（低于 32 万底线），是否先签三方保底？",
  cardSnapshot: {
    kind: "choice",
    date: "10月24日",
    question: "10 月澜舟企服率先开奖 26.6 万（低于 32 万底线），是否先签三方保底？",
    chosenTitle: "推进字节与蔚蓝决赛圈",
    choiceId: "focus-top2",
    rationale: src10.text,
  },
  candidates: [
    {
      id: "focus-top2",
      name: "推进字节与蔚蓝决赛圈",
      role: "拒签低薪保底，两家意向书均稳过 32 万底线，保留干净三方协议",
      status: "已选择",
    },
    {
      id: "sign-lanzhou",
      name: "先签澜舟保底",
      role: "先锁住 26.6 万兜底，但后续若改签大厂需赔违约金并走解约流程",
      status: "未选择",
    },
  ],
  arenaIds: ["focus-top2", "sign-lanzhou"],
  criteria: [{ id: "shortlist", name: "三方签约策略", priority: "优先考虑", description: "是否占用应届三方名额" }],
  cells: {
    "focus-top2": {
      shortlist: { summary: "保留三方·冲刺两强谈薪", text: src10.text, status: "个人取舍", sourceIds: ["job-src-10"] },
    },
    "sign-lanzhou": {
      shortlist: {
        summary: "低于32w红线且违约慢",
        text: "解约需3周易耽误主选",
        status: "个人取舍",
        sourceIds: ["job-src-10"],
      },
    },
  },
  sources: [copy(src08), copy(src10)],
  decision: { choiceId: "focus-top2", choiceName: "拒保底进两强终选", rationale: src10.text, decidedAt: "10月24日" },
  chat: [{ id: "job-c-10", who: "you", text: src10.text }],
};

export const internDemo = {
  id: "ws-job",
  demoScenario: "intern",
  demoVersion: 3,
  title: "AI 产品岗春招到秋招陪跑",
  goal: "走完春招攒实习到秋招谈薪闭环，拿下符合 32 万底线的应届第一份工作。",
  framework: "selection",
  formed: true,
  stage: "tradeoff",
  demoStage: "job-final-sign",
  questionId: "job-q-sign",
  questionKind: "comparison",
  tableKind: "comparison",
  activeStepLabel: "11月 · 秋招终选签约",
  question: "两家决赛圈 Offer 谈薪已全部落定，明晚截止前你决定签哪家？",
  questionHint: "两家均已跨过 32 万底线，核心是「多 7 万现金+大厂光环」与「双休作息+总监亲带」的取舍。",
  choiceLabel: "确认最终签约决定",
  rules: { salaryFloor: 32 },
  pendingQuestions: [],
  candidates: [
    {
      id: "offer-byte",
      name: "字节星海 · 商业化 AI 产品",
      role: "税前 42.6 万（26k×16+签字费）· 核心营收线背书强，常态晚 10 点下班",
      status: "待选择",
    },
    {
      id: "offer-weilan",
      name: "蔚蓝智能 · 大模型平台产品",
      role: "税前 35.2 万（22k×16满额公积金）· 早 10 晚 7:30 双休，总监亲自带教",
      status: "待选择",
    },
    {
      id: "offer-lanzhou",
      name: "澜舟企服 · 后台产品",
      role: "税前 26.6 万（19k×14）· 低于 32 万秋招底线",
      status: "已排除",
      blocked: true,
    },
  ],
  arenaIds: ["offer-byte", "offer-weilan"],
  criteria: [
    {
      id: "comp",
      name: "首年税前总包（底线32w）",
      priority: "必须满足",
      description: "8月定下的秋招硬底线：首年税前总包 ≥ 32 万人民币",
    },
    {
      id: "hours",
      name: "日常作息与加班强度",
      priority: "优先考虑",
      description: "暑期高强度实习后重点关注的长期可持续性",
    },
    {
      id: "brand",
      name: "业务核心度与跳槽背书",
      priority: "优先考虑",
      description: "第一份工作对 2–3 年后社招的议价加成",
    },
    { id: "mentor", name: "应届带教与试用期稳定度", priority: "优先考虑", description: "新人培养体系及转正考核压力" },
  ],
  cells: {
    "offer-byte": {
      comp: {
        summary: "42.6万（26k×16+1w签字费）",
        text: "月薪 26k × 16 薪加 1 万签字费，首年税前约 42.6 万，比蔚蓝高出约 7.4 万，远超 32 万底线。",
        status: "满足",
        sourceIds: ["job-src-byte", "job-src-08"],
      },
      hours: {
        summary: "晚10:30下班 · 偶有周末响应",
        text: "商业化团队节奏极快，Leader 坦言常态晚 10 点后下班，大促节点需周末线上待命。",
        status: "部分满足",
        sourceIds: ["job-src-byte"],
      },
      brand: {
        summary: "核心商业化变现 · 大厂光环极强",
        text: "负责广告投放智能创意生成，离钱最近的核心主线，社招跳槽全行业认可度最高。",
        status: "满足",
        sourceIds: ["job-src-byte"],
      },
      mentor: {
        summary: "导师极忙靠自驱 · 半年考核严",
        text: "组内文档齐全但 mentor 背负重 KPI，主要靠新人自己抢活抗压。",
        status: "部分满足",
        sourceIds: ["job-src-byte"],
      },
    },
    "offer-weilan": {
      comp: {
        summary: "35.2万（22k×16·满额公积金）",
        text: "月薪 22k × 16 薪且双边 12% 全额公积金，过 32 万底线，现金部分比字节少约 7 万。",
        status: "满足",
        sourceIds: ["job-src-weilan", "job-src-08"],
      },
      hours: {
        summary: "早10晚7:30 · 稳定双休不打卡",
        text: "平台研发节奏规律，基本晚上 7 点半走人，周末不加班，有精力保持个人学习。",
        status: "满足",
        sourceIds: ["job-src-weilan"],
      },
      brand: {
        summary: "中台大模型工具链 · 稳健偏中台",
        text: "深度接触 RAG 与模型评测底层，技术壁垒扎实，但公司名气不如一线大厂响亮。",
        status: "部分满足",
        sourceIds: ["job-src-weilan"],
      },
      mentor: {
        summary: "产品总监一对一带 · 留存率高",
        text: "终面总监明确承诺亲自带第一年，团队近两年校招生试用期 100% 通过。",
        status: "满足",
        sourceIds: ["job-src-weilan"],
      },
    },
    "offer-lanzhou": {
      comp: {
        summary: "26.6万 · 低于32w底线",
        text: "19k × 14 薪总计 26.6 万，未达 8 月设定的 32 万秋招底线。",
        status: "不满足",
        sourceIds: ["job-src-lanzhou", "job-src-08"],
      },
      hours: {
        summary: "早9:30晚7 · 较规律",
        text: "传统企服节奏较慢，加班不多。",
        status: "满足",
        sourceIds: ["job-src-lanzhou"],
      },
      brand: {
        summary: "传统ERP配置 · 非AI核心线",
        text: "偏内部审批流维护，缺乏大模型落地场景。",
        status: "不满足",
        sourceIds: ["job-src-lanzhou"],
      },
      mentor: {
        summary: "普通主管群带",
        text: "常规应届轮岗培养。",
        status: "部分满足",
        sourceIds: ["job-src-lanzhou"],
      },
    },
  },
  sources: [src03, src05, src08, src10, srcByte, srcWeilan, srcLanzhou].map(copy),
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
      id: "job-n1",
      parentId: null,
      date: "3月12日",
      title: "3月 · 定AI产品赛道",
      origin: "confirmed",
      snapshot: copy(snap03),
    },
    {
      id: "job-n2",
      parentId: "job-n1",
      date: "5月18日",
      title: "5月 · 暑期去星野（未留用）",
      muted: true,
      origin: "confirmed",
      snapshot: copy(snap05),
    },
    {
      id: "job-n3",
      parentId: "job-n1",
      date: "8月26日",
      title: "8月 · 缩编转秋招定32w底线",
      origin: "confirmed",
      snapshot: copy(snap08),
    },
    {
      id: "job-n4",
      parentId: "job-n3",
      date: "10月24日",
      title: "10月 · 拒保底进两强终选",
      origin: "confirmed",
      snapshot: copy(snap10),
    },
  ],
  headDecisionId: "job-n4",
  draftBaseId: "job-n4",
  branches: [],
  legacyBranches: [],
  history: [],
  suggestions: [],
  tabs: [{ id: "comparison", type: "comparison", title: "决策单" }],
  activeTab: "comparison",
  selectedCell: null,
  chat: [
    {
      id: "job-chat-1",
      who: "you",
      text: "两边谈薪终于都落定了！字节星海给到总包 42.6 万，比蔚蓝多了整整 7 万多，但我夏天在星野熬夜改需求熬怕了，一想到商业化天天十点半下班就有点发怵。",
    },
    {
      id: "job-chat-2",
      who: "ai",
      steps: [],
      text: "从 3 月春招一路走到现在真不容易，两份 Offer 其实都稳稳过了你 8 月定下的 32 万红线。现在就是一道很纯粹的节奏取舍：选字节是用前两年的高强度换最高的大厂商业化起点和 7 万现金差；选蔚蓝是少拿 7 万，换稳定的早 10 晚 7 和总监一对一带教。看你第一份工作更怕「身体透支」还是更怕「平台牌子不够硬」。",
    },
  ],
};

export function branchInternAfterRevision(saved, demoStage, payload = {}) {
  if (demoStage === "job-march" && payload.choiceId === "backend") {
    return {
      ...saved,
      decision: null,
      cardSnapshot: undefined,
      stage: "tradeoff",
      demoStage: "job-may-backend",
      questionId: "job-q-backend-summer",
      questionKind: "comparison",
      tableKind: "comparison",
      activeStepLabel: "5月 · 后端暑期实习选择",
      question: "切入传统后端开发分支：5 月拿到两份 Java 暑期实习，选哪家冲转正？",
      questionHint: "重点比较业务方向、带教安排与转正机会。",
      choiceLabel: "确认 5 月后端实习去向",
      pendingQuestions: [],
      candidates: [
        {
          id: "be-meituan",
          name: "美团到店 · Java 后端实习",
          role: "核心交易高并发链路实战，暑期转正率约 50%，晚 9:30 下班",
          status: "待选择",
        },
        {
          id: "be-cmb",
          name: "招银网络科技 · 后端开发实习",
          role: "金融科技作息规律（早 9 晚 6），留用 HC 稳妥充足",
          status: "待选择",
        },
      ],
      arenaIds: ["be-meituan", "be-cmb"],
      criteria: [
        { id: "hc", name: "暑期转正留用率", priority: "必须满足", description: "避免秋招重新海投" },
        { id: "tech", name: "高并发架构含金量", priority: "优先考虑", description: "秋招大厂研发面认可度" },
        { id: "pace", name: "日常作息强度", priority: "优先考虑", description: "是否有时间同步准备秋招笔试" },
      ],
      cells: {
        "be-meituan": {
          hc: {
            summary: "约50%留用·同组竞争",
            text: "部门有明确留用名额，需通过 8 月底述职答辩。",
            status: "部分满足",
            sourceIds: [],
          },
          tech: {
            summary: "亿级流量交易核心链路",
            text: "简历背书极强，即便不留用秋招面大厂也很吃香。",
            status: "满足",
            sourceIds: [],
          },
          pace: { summary: "早10晚9:30·双休", text: "互联网研发标准节奏。", status: "部分满足", sourceIds: [] },
        },
        "be-cmb": {
          hc: {
            summary: "暑期考核通过率超80%",
            text: "历年留用极其稳健，秋招保底性极强。",
            status: "满足",
            sourceIds: [],
          },
          tech: {
            summary: "内部金融业务系统为主",
            text: "技术栈偏稳健保守，跳槽互联网溢价一般。",
            status: "部分满足",
            sourceIds: [],
          },
          pace: {
            summary: "早9晚6·准点下班",
            text: "作息非常规律，晚间可继续刷 LeetCode。",
            status: "满足",
            sourceIds: [],
          },
        },
      },
    };
  }

  if (demoStage === "job-may" && payload.choiceId === "bank-summer") {
    return {
      ...saved,
      decision: null,
      cardSnapshot: undefined,
      stage: "tradeoff",
      demoStage: "job-sep-bank",
      questionId: "job-q-bank-return",
      questionKind: "comparison",
      tableKind: "comparison",
      activeStepLabel: "9月 · 银行留用与秋招抉择",
      question: "8 月底银行科技部给出 24 万正式留用意向，直接签约上岸还是再冲互联网秋招？",
      questionHint: "银行留用提供了较稳定的去向，需要权衡起薪与 AI 业务经验。",
      choiceLabel: "确认 9 月去向决定",
      pendingQuestions: [],
      candidates: [
        {
          id: "bank-stay",
          name: "直接签银行科技部留用（24万）",
          role: "零风险提前结束秋招，工作稳定无裁员焦虑",
          status: "待选择",
        },
        {
          id: "bank-rush",
          name: "搁置银行意向，冲刺互联网大厂秋招",
          role: "争取 35 万+ 市场化薪资，但缺乏互联网暑期实习背书",
          status: "待选择",
        },
      ],
      arenaIds: ["bank-stay", "bank-rush"],
      criteria: [
        { id: "certainty", name: "Offer确定性", priority: "必须满足", description: "是否有保底去向" },
        { id: "growth", name: "薪资与AI业务成长性", priority: "优先考虑", description: "首年总包与大模型实战机会" },
      ],
      cells: {
        "bank-stay": {
          certainty: {
            summary: "转正已锁定·100%稳妥",
            text: "9 月初即可签三方，彻底告别秋招焦虑。",
            status: "满足",
            sourceIds: [],
          },
          growth: {
            summary: "24万总包·偏传统运维流程",
            text: "起薪比互联网大厂低约 10-15 万。",
            status: "部分满足",
            sourceIds: [],
          },
        },
        "bank-rush": {
          certainty: {
            summary: "银行仅保留两周签约期",
            text: "拒签后需从零笔面试冲刺秋招。",
            status: "部分满足",
            sourceIds: [],
          },
          growth: {
            summary: "冲刺35w+互联网核心岗",
            text: "上限高，但面试会被追问为何无互联网实习。",
            status: "部分满足",
            sourceIds: [],
          },
        },
      },
    };
  }

  if (demoStage === "job-aug") {
    const numMatch = String(payload.value || "").match(/(\d{2,3})/);
    const floor = payload.preset?.salaryFloor || (numMatch ? Number(numMatch[1]) : 28);
    const packages = {
      "offer-byte": { val: 42.6, label: "42.6万（26k×16+1w签字费）" },
      "offer-weilan": { val: 35.2, label: "35.2万（22k×16·满额公积金）" },
      "offer-lanzhou": { val: 26.6, label: "26.6万（19k×14）" },
    };
    const nextCandidates = copy(internDemo.candidates).map((c) => {
      const pkg = packages[c.id];
      const blocked = pkg ? pkg.val < floor : false;
      const cleanRole = c.role.replace(/· 低于 \d+ 万秋招底线/, "");
      return {
        ...c,
        blocked,
        status: blocked ? "已排除" : "待选择",
        role: blocked ? `${cleanRole} · 低于 ${floor} 万新底线` : cleanRole,
      };
    });
    const nextCells = copy(internDemo.cells);
    for (const [cid, pkg] of Object.entries(packages)) {
      const ok = pkg.val >= floor;
      nextCells[cid].comp = {
        ...nextCells[cid].comp,
        summary: ok ? `${pkg.label}` : `${pkg.val}万 · 低于${floor}w底线`,
        text: ok
          ? `首年税前约 ${pkg.val} 万，满足当前分支设定的 ${floor} 万秋招底线。`
          : `首年税前约 ${pkg.val} 万，未达当前分支设定的 ${floor} 万秋招底线。`,
        status: ok ? "满足" : "不满足",
      };
    }
    return {
      ...saved,
      decision: null,
      cardSnapshot: undefined,
      stage: "tradeoff",
      demoStage: "job-final-refloor",
      questionId: `job-q-sign-${floor}`,
      questionKind: "comparison",
      tableKind: "comparison",
      activeStepLabel: `11月 · ${floor}w底线下秋招终选`,
      question: `秋招底线调整为 ${floor} 万/年后，这三份秋招 Offer 你决定签哪家？`,
      questionHint:
        floor <= 26
          ? `放宽底线至 ${floor} 万后，原先被排除的「澜舟企服(26.6w)」已重新解锁纳入可选范围。`
          : floor >= 36
            ? `提高底线至 ${floor} 万后，「蔚蓝智能(35.2w)」已低于新红线自动排除，仅剩字节达标。`
            : `按 ${floor} 万底线重新核对三家总包，达标方案可自由选择。`,
      choiceLabel: "确认本分支签约决定",
      rules: { salaryFloor: floor },
      pendingQuestions: [],
      candidates: nextCandidates,
      arenaIds: nextCandidates.slice(0, 3).map((c) => c.id),
      criteria: [
        {
          id: "comp",
          name: `首年税前总包（底线${floor}w）`,
          priority: "必须满足",
          description: `当前分支设定首年税前总包 ≥ ${floor} 万人民币`,
        },
        ...copy(internDemo.criteria.slice(1)),
      ],
      cells: nextCells,
    };
  }

  if (demoStage === "job-oct" && payload.choiceId === "sign-lanzhou") {
    return {
      ...saved,
      decision: null,
      cardSnapshot: undefined,
      stage: "tradeoff",
      demoStage: "job-nov-breach",
      questionId: "job-q-breach",
      questionKind: "comparison",
      tableKind: "comparison",
      activeStepLabel: "11月 · 违约改签抉择",
      question: "11 月字节(42.6w)与蔚蓝(35.2w)正式开奖，但三方已押在澜舟，是否赔 5000 元违约改签？",
      questionHint: "澜舟解约流程约需 3 周，字节 HR 仅同意宽限两周等新三方。",
      choiceLabel: "确认是否解约改签",
      pendingQuestions: [],
      candidates: [
        {
          id: "breach-weilan",
          name: "赔 5000 元解约，改签蔚蓝智能 (35.2w)",
          role: "蔚蓝 HR 明确愿意等满 1 个月解约函，稳拿 +8.6w 涨幅与双休",
          status: "待选择",
        },
        {
          id: "breach-byte",
          name: "赔 5000 元解约，抢签字节星海 (42.6w)",
          role: "涨幅高达 +16w，但需催澜舟两周内盖章放人否则有踏空风险",
          status: "待选择",
        },
      ],
      arenaIds: ["breach-weilan", "breach-byte"],
      criteria: [
        {
          id: "timeline-risk",
          name: "三方解约衔接风险",
          priority: "必须满足",
          description: "原公司退函速度能否赶上新东家截止日",
        },
        { id: "net-gain", name: "扣除违约金后净收益", priority: "优先考虑", description: "首年薪资跃升与平台升级幅度" },
      ],
      cells: {
        "breach-weilan": {
          "timeline-risk": {
            summary: "蔚蓝愿等至12月底·稳妥",
            text: "时间窗口完全充裕，零两边踏空风险。",
            status: "满足",
            sourceIds: [],
          },
          "net-gain": {
            summary: "首年净增约8.1万+双休带教",
            text: "扣除 5000 元违约金仍大幅跑赢原保底。",
            status: "满足",
            sourceIds: [],
          },
        },
        "breach-byte": {
          "timeline-risk": {
            summary: "需两周内拿解约函·偏紧",
            text: "需立刻当面找澜舟 HR 协商加急盖章。",
            status: "部分满足",
            sourceIds: [],
          },
          "net-gain": {
            summary: "首年净增约15.5万+大厂商业化",
            text: "薪资与履历跃升幅度最大。",
            status: "满足",
            sourceIds: [],
          },
        },
      },
    };
  }

  return saved;
}

export function internReply(workspace, input) {
  const text = String(input || "").trim();
  if (!text) return { text: "说说你此刻更偏向哪家，或者刚打听到的新消息。", steps: [] };

  if (/蔚蓝.*(涨|加薪|加了|38|37)/.test(text)) {
    return {
      steps: [],
      text: "如果蔚蓝能把薪资差缩小到 4 万以内，它「双休作息 + 总监亲带」的性价比就非常突出了。要不要把蔚蓝更新后的薪资写进对比表？",
      insight: {
        apply: {
          candidateId: "offer-weilan",
          candidateName: "蔚蓝智能 · 大模型平台产品",
          criterionId: "comp",
          criterionName: "首年税前总包（底线32w）",
          cellSummary: "追平至约38万·差距缩小",
          cellText: text,
          cellStatus: "满足",
          sourceTitle: "蔚蓝HR二次谈薪补充",
        },
      },
    };
  }

  if (/字节.*(九点|不加班|取消大小周|9点)/.test(text)) {
    return {
      steps: [],
      text: "如果和组里员工核实确认平时九点多就能走，那字节最大的扣分项就缓解了不少。要不要把这条真实作息更新到格点里？",
      insight: {
        apply: {
          candidateId: "offer-byte",
          candidateName: "字节星海 · 商业化 AI 产品",
          criterionId: "hours",
          criterionName: "日常作息与加班强度",
          cellSummary: "常态晚9:30·无强制周末",
          cellText: text,
          cellStatus: "满足",
          sourceTitle: "字节同组员工私下核实",
        },
      },
    };
  }

  return {
    steps: [],
    text: "你更在意薪资、工作节奏，还是岗位成长？说说你目前最拿不准的一点。",
  };
}
