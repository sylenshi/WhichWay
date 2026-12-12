const copy = (value) => JSON.parse(JSON.stringify(value));

const initialUserText =
  "刚升大三下，身边同学一半在泡图书馆准备考研或申港硕，一半在改简历投暑期实习。我绩点 3.5，做过一段小产品实习，家里能拿 30 多万读一年硕，但我怕读出来还是回来卷同样的秋招；直接找工作又怕本科简历过不了大厂初筛。";

export const coldDemo = {
  id: "ws-cold",
  demoScenario: "cold",
  demoVersion: 3,
  title: "大三下：读研还是直接秋招",
  goal: "",
  framework: "selection",
  stage: "framing",
  demoStage: "cold-chat",
  questionKind: "action",
  tableKind: "preference",
  formed: false,
  relation: "",
  question: "",
  questionHint: "",
  activeStepLabel: "3月 · 春季双线启动",
  pendingQuestions: [],
  hypotheses: [],
  milestones: [],
  leap: { runway: "", downside: "", reversible: "" },
  pathSteps: [],
  decision: null,
  previousDecision: null,
  decisionNodes: [],
  headDecisionId: null,
  draftBaseId: null,
  branches: [],
  legacyBranches: [],
  candidates: [],
  criteria: [],
  arenaIds: [],
  cells: {},
  sources: [],
  proposals: [],
  tasks: [],
  actions: [],
  history: [],
  suggestions: [
    "我想冲互联网 AI 产品岗，这学期课少每周能实习 4 天；如果申港硕不想花几万找中介。",
    "还没定死岗位，主要怕本科学历吃亏，这学期只有周末有空。",
  ],
  tabs: [{ id: "comparison", type: "comparison", title: "决策单" }],
  activeTab: "comparison",
  selectedCell: null,
  chat: [
    { id: "cold-u1", who: "you", text: initialUserText },
    {
      id: "cold-a1",
      who: "ai",
      steps: [],
      text: "从大三下到明年毕业还有整整一年多，不用今天一拍脑袋把「读不读」定死。其实 3—6 月找暑期实习和准备港硕在前半程完全可以并行。先跟我交个底：你最想进哪类岗位，这学期每周大概能抽出几天？",
    },
  ],
};

export function coldReply(workspace, text) {
  const topic = String(text || "").trim();
  if (!topic) {
    return { text: "说说你这学期的空余时间，或者最想尝试的岗位方向就行。", steps: [] };
  }

  if (!workspace.formed) {
    const wantsAIPM = /AI|产品|互联网/i.test(topic);
    return {
      steps: [],
      text: wantsAIPM
        ? "目标很清晰：AI 产品岗极看重实习项目经历，而一年制港硕正好能给你多一次应届生身份缓冲。我们可以把未来 12 个月拆成「3月春招启动 → 7月暑期检验 → 9月秋招/网申分流」三步陪跑，先开启第一阶段面板？"
        : "明白，本科学历焦虑很正常，但盲目脱产备考风险更大。我们把未来一年拆成「3月摸底试水 → 7月暑期复盘 → 9月正式分流」长线陪跑，一步只做一道小决定，先进入第一阶段？",
      insight: {
        crystallize: "cold-explore",
        title: "大三下：读研还是直接秋招",
        question: "开启 12 个月升学与求职双线陪跑（3月 → 明年春招）",
        sourceText: topic,
        pivots: [
          { label: "3—6 月", text: "冲刺暑期实习 + 雅思首考摸底" },
          { label: "7—8 月", text: "按暑期含金量评估转正概率" },
          { label: "9—11 月", text: "秋招主攻或港硕首轮网申分流" },
        ],
      },
    };
  }

  if (/雅思|考了|出分|6\.5|7\.0/.test(topic)) {
    return {
      steps: [],
      text: "雅思过线意味着你 9 月随时有港硕保底牌可打，接下来可以更放心地把精力倾斜到高含金量实习和秋招面试上。",
    };
  }

  return {
    steps: [],
    text: "已记下这条信息。它主要改变了你的时间安排、预算，还是对求职与升学的偏好？",
  };
}

export function formColdDemo(workspace, insight = {}) {
  if (workspace.formed && workspace.candidates?.length) return workspace;
  const srcId = "cold-src-init";
  const userText = insight.sourceText || initialUserText;
  return {
    ...workspace,
    formed: true,
    stage: "framing",
    demoStage: "cold-spring",
    questionId: "cold-q-spring",
    questionKind: "preference",
    tableKind: "preference",
    activeStepLabel: "3月 · 春季启动",
    title: "大三下：读研还是直接秋招",
    question: "3—6 月第一阶段，你决定把主要精力压在哪条线上？",
    questionHint: "选定春季主线后，7 月中旬我们会根据暑期实习与语言成绩做第一次复盘分流。",
    choiceLabel: "确认春季主线",
    pendingQuestions: [
      {
        id: "cold-cloze-1",
        stepLabel: "第 1 / 2 步 · 明确时间窗",
        question: "今年暑期实习你最早几月能全职到岗？打算几月先考一次雅思摸底？",
        hint: "先把春招和语言考试的时间底线摸清，避免两边撞车。",
        placeholder: "填写最早到岗时间与雅思考试安排…",
        presets: [
          {
            label: "5月中旬可全职到岗，7月周末首考雅思",
            value: "5月中旬可全职实习（每周4-5天），利用周末备考，7月中旬首考雅思摸底",
            rulePatch: { timeBoundary: "5月中旬到岗实习 · 7月首考雅思" },
          },
          {
            label: "6月底期末后到岗，8月集中考雅思",
            value: "这学期有专业课，6月底期末考完到岗实习，8月中旬考雅思",
            rulePatch: { timeBoundary: "6月底期末后到岗 · 8月考雅思" },
          },
        ],
      },
    ],
    candidates: [
      {
        id: "spring-intern-first",
        name: "主攻大厂暑期实习，周末备考雅思留后手",
        role: "拿到核心 AI 产品实习就冲秋招转正；若暑期不顺，9 月无缝拿雅思申港硕",
        status: "待选择",
      },
      {
        id: "spring-ielts-first",
        name: "放弃长周期实习，全力刷高绩点与雅思 7.0",
        role: "把筹码押在 9 月港三第一轮录取，拿到推研信后再补一段日常实习",
        status: "待选择",
      },
    ],
    arenaIds: ["spring-intern-first", "spring-ielts-first"],
    criteria: [{ id: "spring-focus", name: "春季重心", priority: "优先考虑", description: "3—6月核心时间投向" }],
    cells: {
      "spring-intern-first": {
        "spring-focus": {
          summary: "实习优先·语言兜底",
          text: "优先拿产品实战履历，保留升学退路",
          status: "个人取舍",
          sourceIds: [srcId],
        },
      },
      "spring-ielts-first": {
        "spring-focus": {
          summary: "语言绩点优先·稳保升学",
          text: "全力冲刺港三首轮硬件指标",
          status: "个人取舍",
          sourceIds: [srcId],
        },
      },
    },
    sources: [
      ...(workspace.sources || []),
      { id: srcId, title: "3月立项沟通记录", kind: "对话整理", date: "3月10日", candidateId: "", text: userText },
    ],
    chat: [
      ...(workspace.chat || []),
      {
        id: "cold-a-formed",
        who: "ai",
        steps: [],
        text: "已为你建好 12 个月长程陪跑空间。我们先在左边回答一个时间窗小问题，敲定 3—6 月的行动主线。",
      },
    ],
  };
}

export function nextColdStage(workspace, choiceId) {
  if (workspace.demoScenario !== "cold") return workspace;
  if (workspace.demoStage === "cold-spring") {
    const srcSummer = {
      id: "cold-src-summer",
      title: "春季阶段目标存档",
      kind: "阶段记录",
      date: "3月",
      candidateId: "",
      text:
        choiceId === "spring-intern-first"
          ? "3月选定主攻暑期实习并周末备考雅思，约定7月根据实习与出分情况决定9月走向。"
          : "3月选定全力冲刺绩点与雅思7.0，约定暑期后半段评估是否同步参加秋招。",
    };
    return {
      ...workspace,
      decision: null,
      demoStage: "cold-autumn-fork",
      questionId: "cold-q-autumn",
      questionKind: "comparison",
      tableKind: "comparison",
      activeStepLabel: "9月 · 秋招与网申分流",
      question: "结合暑期进展，秋招与港硕网申怎么分配精力？",
      questionHint: "结合两条路径的成本与回报，确定秋季主攻方向。",
      choiceLabel: "确认 9 月主攻方向",
      pendingQuestions: [
        {
          id: "cold-cloze-july",
          stepLabel: "7月暑期盘点",
          question: "暑期实习进展如何？第一次雅思摸底考了多少分？",
          hint: "结合实习经历和语言成绩，重新判断秋招与申请的优先次序。",
          placeholder: "写下暑期实习去向与雅思分数…",
          presets: [
            {
              label: "进了独角兽做 AI 产品实习，雅思首考 6.5 够用了",
              value: "拿到独角兽 AI 产品暑期实习（无固定转正但有完整项目），7月雅思首考总分 6.5（小分 6.0）",
              cellPatch: {
                candidateId: "autumn-job-main",
                criterionId: "resume-ready",
                summary: "有AI产品完整项目背书",
                text: "暑期在独角兽跟完了 AI 产品项目，秋招简历关竞争力明显提升；同时手握雅思 6.5 可随时投港硕保底。",
                status: "满足",
                sourceTitle: "7月暑期实习与雅思盘点",
                sourceKind: "阶段盘点",
              },
            },
            {
              label: "大厂暑期面试全挂了，好在雅思刷到了 6.5",
              value: "春招大厂暑期实习未能拿到理想 Offer，但雅思顺利考出 6.5",
              cellPatch: {
                candidateId: "autumn-job-main",
                criterionId: "resume-ready",
                summary: "缺大厂实习·直接秋招偏难",
                text: "缺少核心 AI 产品暑期实习背书，直接硬刚应届秋招初筛较吃力；雅思 6.5 已达港三网申门槛。",
                status: "部分满足",
                sourceTitle: "7月暑期实习与雅思盘点",
                sourceKind: "阶段盘点",
              },
            },
          ],
          targetCell: {
            candidateId: "autumn-job-main",
            criterionId: "resume-ready",
            defaultStatus: "部分满足",
            sourceTitle: "7月暑期进展盘点",
            sourceKind: "阶段盘点",
          },
        },
      ],
      candidates: [
        {
          id: "autumn-job-main",
          name: "主攻秋招 AI 产品岗（DIY 投 2 所港硕兜底）",
          role: "省下 30 万学费直接攒大厂工龄，仅花 2000 元申请费防踏空",
          status: "待选择",
        },
        {
          id: "autumn-hk-main",
          name: "主申港三一年制硕士（明年再战大厂暑期）",
          role: "用一年港硕刷新名校学历 + 多拿一次大厂暑期实习窗口",
          status: "待选择",
        },
      ],
      arenaIds: ["autumn-job-main", "autumn-hk-main"],
      criteria: [
        {
          id: "resume-ready",
          name: "当前简历竞争力",
          priority: "必须满足",
          description: "现有实习履历能否支撑目标岗位筛选",
        },
        { id: "money-time", name: "金钱与时间成本", priority: "优先考虑", description: "学费投入与毕业入职时间差" },
        {
          id: "fallback-safety",
          name: "零Offer踏空风险",
          priority: "优先考虑",
          description: "最坏情况下是否有保底去向",
        },
      ],
      cells: {
        "autumn-job-main": {
          "resume-ready": {
            summary: "待填入暑期盘点结果",
            text: "根据 7 月暑期实习收获评估秋招胜算",
            status: "待核实",
            sourceIds: ["cold-src-summer"],
          },
          "money-time": {
            summary: "零学费·早一年拿薪水",
            text: "省下约 32 万港硕开销，早一年积累真实 AI 业务经验",
            status: "满足",
            sourceIds: ["cold-src-init"],
          },
          "fallback-safety": {
            summary: "DIY两所港校作安全垫",
            text: "手握合格雅思，周末顺手网申港中文/港城大两所防秋招失利",
            status: "满足",
            sourceIds: ["cold-src-summer"],
          },
        },
        "autumn-hk-main": {
          "resume-ready": {
            summary: "多一次明年暑期窗口",
            text: "可用港三硕士在读身份重新冲刺明年字节/腾讯暑期实习",
            status: "满足",
            sourceIds: ["cold-src-init"],
          },
          "money-time": {
            summary: "约32万花费·晚一年工作",
            text: "需投入约 30-35 万人民币，且明年秋招同样面临岗位竞争",
            status: "部分满足",
            sourceIds: ["cold-src-init"],
          },
          "fallback-safety": {
            summary: "首轮递交录取较稳",
            text: "绩点 3.5 + 雅思达标，9 月首轮递交港前五把握较大",
            status: "满足",
            sourceIds: ["cold-src-summer"],
          },
        },
      },
      sources: [...(workspace.sources || []), copy(srcSummer)],
      chat: [
        ...(workspace.chat || []),
        {
          id: `cold-chat-${Date.now()}`,
          who: "ai",
          steps: [],
          text: "春季主线已记录。暑期盘点时，需要确认实习进展和雅思成绩，再决定 9 月主攻秋招还是申请港硕。",
        },
      ],
    };
  }
  return workspace;
}
