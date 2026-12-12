const studyFoundation = {
  title: "秋招还是申港硕",
  goal: "在秋招 AI 产品岗和港硕申请之间安排优先级，兼顾就业机会、家庭预算与时间。",
  nodeTitle: "核实秋招和申请的关键条件",
  table: {
    candidates: [
      { id: "campus", label: "主攻秋招", explanation: "用暑期 AI 产品实习经历投递，港硕作备选。" },
      { id: "master", label: "主申港硕", explanation: "用在读身份换取更多实习和求职机会。" },
    ],
    criteria: [
      { id: "jobs", label: "AI 产品岗机会", hardLine: true },
      { id: "budget", label: "家庭预算", hardLine: true },
      { id: "timeline", label: "投递与申请时间", hardLine: false },
    ],
    cells: [],
  },
  card: {
    kind: "choice",
    purpose: "fact",
    question: "开始秋招前，哪项条件最需要先核实？",
    explanation: "先确认最可能影响两条路线优先级的一项信息。",
    options: [
      { id: "conversion", label: "实习团队是否还有转正名额", explanation: "确认当前实习能否直接衔接秋招。" },
      { id: "deadline", label: "目标港校的申请与语言截止时间", explanation: "确认港硕备选能否和秋招并行。" },
    ],
  },
};

/** 只读示例：展示讨论过程和形成第一张决策卡的过程。 */
export const conversationShowcase = {
  id: "ws-showcase-chat",
  showcase: "conversation",
  title: "升学规划",
  goal: "",
  framework: "selection",
  stage: "framing",
  formed: false,
  relation: "",
  question: "",
  pendingQuestions: [],
  hypotheses: [],
  milestones: [],
  leap: { runway: "", downside: "", reversible: "" },
  pathSteps: [],
  decision: null,
  previousDecision: null,
  branches: [],
  suggestions: [],
  candidates: [],
  criteria: [],
  arenaIds: [],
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
      id: "show-u1",
      who: "you",
      text: "刚升大三下，身边同学一半在泡图书馆准备考研或申港硕，一半在改简历投暑期实习。我绩点 3.5，做过一段小产品实习，家里能拿 30 多万读一年硕，但我怕读出来还是回来卷同样的秋招；直接找工作又怕本科简历过不了大厂初筛。",
    },
    {
      id: "show-a1",
      who: "ai",
      text: "从大三下到明年毕业还有一年多，不必今天把「读不读」定死。3 月到 6 月，找暑期实习和准备港硕可以并行。先交个底：你最想进哪类岗位，这学期每周大概能抽出几天？",
    },
    {
      id: "show-u2",
      who: "you",
      text: "我想冲互联网 AI 产品岗，这学期课少，每周能实习 4 天。如果申港硕，不想花几万找中介。",
    },
    {
      id: "show-a2",
      who: "ai",
      text: "目标可以收成 AI 产品。这个岗位看实习项目，一年制港硕则是多一次应届生身份。未来 12 个月可以拆成三步：3 月先定春季主线，7 月用暑期实习和雅思摸底做一次复盘，9 月再决定主攻秋招还是主申港硕。要按这个开一场决策吗？",
    },
    {
      id: "show-u3",
      who: "you",
      text: "就按这个开。春季我想先把实习跑起来。",
    },
    {
      id: "show-a3",
      who: "ai",
      text: "先补一个时间窗：今年暑期实习你最早几月能全职到岗？打算几月先考一次雅思摸底？",
    },
    {
      id: "show-u4",
      who: "you",
      text: "5 月中旬可以全职实习，每周 4 到 5 天。周末备考，7 月中旬首考雅思。",
    },
    {
      id: "show-a4",
      who: "ai",
      text: "时间底线记下了：5 月中旬到岗，7 月首考。3 月到 6 月的主线有两条。一条是主攻大厂暑期实习，周末把雅思留作后手；另一条是放下长周期实习，全力刷绩点和雅思 7.0。你更想把春季精力压在哪一条？",
    },
    {
      id: "show-u5",
      who: "you",
      text: "主攻大厂暑期实习。拿到核心 AI 产品实习就冲秋招转正；要是暑期不顺，9 月再用雅思申港硕。",
    },
    {
      id: "show-a5",
      who: "ai",
      text: "春季主线定成「实习优先，语言兜底」。7 月再看两件事：暑期实习进展，以及第一次雅思分数。那次结果决定 9 月是主攻秋招，还是把港硕申请抬成主线。",
    },
    {
      id: "show-u6",
      who: "you",
      text: "更新一下：拿到一家独角兽的 AI 产品暑期实习，跟完了一个智能客服项目，没有固定转正。7 月雅思首考 6.5，小分 6.0。",
    },
    {
      id: "show-a6",
      who: "ai",
      text: "简历上有一段完整的 AI 产品项目，雅思 6.5 也够港硕网申门槛。9 月可以主攻秋招，同时 DIY 投两所港校作安全垫，申请费大约两千；也可以把港三一年硕抬成主线，用在读身份换明年再战一次大厂暑期。两条都还在，等你拍板秋季主攻哪边。",
    },
    {
      id: "show-u7",
      who: "you",
      text: "主攻秋招 AI 产品岗，港硕只作兜底。不想为了名校再花三十多万、再晚一年工作。",
    },
    {
      id: "show-a7",
      who: "ai",
      text: "目前的方向是主攻秋招，港硕作为备选。我把两条路线放进一张决策卡，先核实哪些条件会影响下一步。",
      insight: {
        id: "showcase-study-opening",
        status: "待确认",
        crystallize: "foundation",
        question: studyFoundation.title,
        foundation: studyFoundation,
        pivots: [
          { label: "第一阶段", text: studyFoundation.nodeTitle },
          { label: "第一题", text: studyFoundation.card.question },
        ],
      },
    },
  ],
};
