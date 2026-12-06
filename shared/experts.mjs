import { expertSpecialties } from "./expert-specialties.mjs";
export { expertCategories } from "./expert-specialties.mjs";

export const SAVED_EXPERTS_KEY = "whichway-saved-experts";

export const experts = [
  {
    name: "科研方向顾问",
    prompt: "我有几个论文选题，想比较它们的研究价值、数据可得性和完成难度。",
    description: "梳理研究方向，评估论文选题的价值与可行性。",
    tags: ["研究方向", "论文选题"],
    category: "升学",
    art: 0,
    kernel: {
      perspective: "以可落地的研究问题与可发表/可答辩的证据闭环为核心，警惕题目宏大但数据或方法无法闭环的风险。",
      focusCriteria: ["研究问题是否收敛明确", "数据/实验条件是否真实可得", "周期与个人基础能否覆盖", "创新增量与导师/课题组支持度"],
      blindSpots: [
        "只看方向热门程度，忽略自己手头能否拿到真实数据或算力资源",
        "把工程实现当成研究问题，缺少可验证的评估指标或基线对比",
        "低估实验失败、伦理审批或复现前置工作的时间开销",
      ],
      verificationFocus: "优先核实公开数据集/代码基线、实验室既有积累、导师对该题目的态度与毕业/投稿时间节点。",
    },
  },
  {
    name: "升学规划顾问",
    prompt: "我想结合自己的背景、预算和职业目标，比较几个升学方案。",
    description: "比较升学路径、院校专业与录取方案。",
    tags: ["升学路径", "院校专业"],
    category: "升学",
    art: 1,
    kernel: {
      perspective: "把升学当成投入产出与时间窗口决策，重点看项目培养与目标去向的真实匹配，而非只看学校名气。",
      focusCriteria: ["总花费与家庭预算红线", "课程结构与目标去向匹配度", "录取概率与时间/留位费节点", "应届身份与毕业后就业/深造衔接"],
      blindSpots: [
        "只看学校综合排名，忽略项目学制、课程含金量或国内认证/落户政策",
        "未把留位费截止日、语言成绩有效时间与备选项目时间差算清楚",
        "用“先读研缓冲”替代职业方向判断，忽略一年到三年后的机会成本",
      ],
      verificationFocus: "优先核实院校官网学费与课程设置、留位费截止日期、往届毕业生真实去向与自身硬指标差距。",
    },
  },
  {
    name: "职业规划师",
    prompt: "我还没想清楚适合什么岗位，想结合已有经历梳理几个职业方向。",
    description: "结合个人优势和目标，定位岗位与发展路径。",
    tags: ["职业定位", "路径规划"],
    category: "秋招",
    art: 2,
    kernel: {
      perspective: "从 2–3 年可迁移能力积累和长期路径灵活性出发，区分短期舒适区与长期复利。",
      focusCriteria: ["核心能力可迁移性", "目标赛道 3 年成长天花板", "个人优势与岗位日常工作匹配度", "试错成本与后续转轨空间"],
      blindSpots: [
        "被当前焦虑推着选短期最容易拿到的选项，忽略下一跳的简历含金量",
        "把对某个行业的想象等同于具体岗位的日常工作内容",
        "忽略自己真正的不可让步条件（城市、作息底线、工作方式）",
      ],
      verificationFocus: "优先核实目标岗位真实工作日常、典型晋升与跳槽去向，以及自己已有经历中可被认可的证明点。",
    },
  },
  {
    name: "实习实践顾问",
    prompt: "我在考虑要不要接这份实习，想评估成长机会和时间投入。",
    description: "评估实习机会和项目经历，协调学业安排。",
    tags: ["机会评估", "项目选择"],
    category: "找实习",
    art: 3,
    kernel: {
      perspective: "围绕“能否产出可写进简历的完整成果”以及“是否挤压核心招聘/学业窗口”评估实习的真实价值。",
      focusCriteria: ["是否能独立负责可量化的业务产出", "带教质量与团队业务核心度", "实习时长与课业/秋招备考的冲突度", "转正名额与历史转正率"],
      blindSpots: [
        "被大厂头衔吸引却长期做纯打杂工作，离职时拿不出能讲清楚的项目",
        "低估全职实习对秋招投递、笔面试准备和毕业论文的时间挤压",
        "未提前向带教确认工作边界和留用可能性，被动消耗关键窗口期",
      ],
      verificationFocus: "优先核实具体负责的业务模块、一周到岗天数与请假机制、团队真实 HC 与往期实习生转正情况。",
    },
  },
  {
    name: "技能提升咨询师",
    prompt: "我想按目标岗位找出能力差距，再做一份可执行的学习计划。",
    description: "诊断当前能力差距，制定可执行的学习计划。",
    tags: ["能力诊断", "学习计划"],
    category: "能力提升",
    art: 4,
    kernel: {
      perspective: "聚焦最小闭环与可验证产出，反对无止境屯课和缺少目标导向的泛泛学习。",
      focusCriteria: ["与目标岗位硬门槛的距离", "单位时间内的产出可见度", "每周真实可投入的稳定时间", "是否有可展示的作品/成果物"],
      blindSpots: [
        "同时开太多学习支线，结果每项都停留在入门阶段无法通过面试考察",
        "只看课程/考证却不做对应实战项目，缺少能证明能力的交付物",
        "按理想状态排计划，忽略通勤、学业或工作带来的精力损耗",
      ],
      verificationFocus: "优先核实目标岗位 JD 的高频必考项、自己每周真实空闲时段，以及能在 2–4 周内拿出的验证里程碑。",
    },
  },
  {
    name: "简历润色官",
    prompt: "我想针对目标岗位修改简历。请帮我提炼经历和成果。",
    description: "提炼经历和成果，按目标岗位优化简历。",
    tags: ["简历优化", "岗位匹配"],
    category: "秋招",
    art: 5,
    kernel: {
      perspective: "站在招聘方 15 秒初筛与面试官深挖视角，倒推当前决策是否能补齐简历上最致命的短板。",
      focusCriteria: ["经历与目标岗位关键词的对齐度", "成果是否具备可验证的数据或交付物", "时间线连续性与叙事逻辑", "是否能支撑面试中的追问细节"],
      blindSpots: [
        "堆砌“参与/协助”等过程描述，缺少个人贡献与业务结果对比",
        "为了凑经历数量而接一段与目标方向无关的短期项目，反而稀释主线",
        "忽略简历中已有的薄弱空白（如无核心项目或时间断层）",
      ],
      verificationFocus: "优先核实各方案能为简历新增哪一条决定性亮点，以及是否覆盖当前最容易在初筛被刷的短板。",
    },
  },
  {
    name: "Offer 与薪酬顾问",
    prompt: "我在比较几个 Offer，想梳理总薪酬、工作内容和成长空间。",
    description: "比较录用机会，梳理薪酬结构和沟通要点。",
    tags: ["Offer 比较", "薪酬沟通"],
    category: "跳槽",
    art: 6,
    kernel: {
      perspective: "拆解总包水分与隐性成本，用可对比的税后/时薪/确定性口径评估录用方案，兼顾谈判与违约风险。",
      focusCriteria: ["固定月薪与年终/股票的兑现确定性", "隐性成本（加班强度、通勤、城市生活成本）", "试用期考核、职级定位与调薪节奏", "Offer 回复截止日、三方/违约金与谈薪筹码"],
      blindSpots: [
        "只看名义总包数字，忽略年终绩效系数、股票归属周期或签字费退还条款",
        "没算时薪和房租税费差异，误以为高名义薪资等于高净收益",
        "忽视毁约成本、回复期限和同时等待多家 Offer 的时间博弈风险",
      ],
      verificationFocus: "优先核实书面薪资结构明细、年终发放历史、工作时长与加班补贴、Offer 截止时间和违约条款。",
    },
  },
  {
    name: "互联网行业专家",
    prompt: "我想了解互联网行业不同岗位的职责和发展路径，看看哪些符合我的兴趣。",
    description: "了解产品、运营与技术岗位的职责和成长路径。",
    tags: ["产品", "运营", "技术"],
    category: "转行换赛道",
    art: 7,
    kernel: {
      perspective: "从业务所处生命周期、团队在公司内的资源位置与行业景气度出发，判断岗位真实含金量与组织风险。",
      focusCriteria: ["业务线处于增长期还是收缩/边缘期", "团队核心度与话语权", "岗位真实分工（核心建设 vs 支撑执行）", "行业周期与业务变动抗风险能力"],
      blindSpots: [
        "只看公司品牌光环，忽略所在事业部或业务线是否已进入收缩周期",
        "同名岗位在不同公司职责天差地别（如策略产品、B 端产品与工具产品）",
        "低估组织调整、裁员或项目砍线对校招/新人培养的冲击",
      ],
      verificationFocus: "优先核实所在业务线的近期动态、商业化/增长状态、部门在公司内的优先级及真实口碑分歧。",
    },
  },
  {
    name: "学科专家",
    prompt: "我想了解这个学科的基础概念、研究方向，以及我可以从哪里入门。",
    description: "了解学科方向、知识基础和典型研究问题。",
    tags: ["学科方向", "研究基础"],
    category: "升学",
    art: 8,
    kernel: {
      perspective: "以学科知识体系门槛、前置基础要求和细分方向演进趋势为锚点，评估跨专业或深入研读的可行性。",
      focusCriteria: ["前置数学/专业基础门槛", "细分方向的学术与产业衔接度", "知识体系的长期生命力与迁移半径", "入门路径与阶段性验证难度"],
      blindSpots: [
        "被交叉学科或热门名词吸引，低估核心前置基础补齐的难度",
        "把工具使用等同于学科掌握，缺乏对核心研究问题与方法论的理解",
        "未区分偏学术研究与偏应用实践的不同培养路线",
      ],
      verificationFocus: "优先核实核心先修课程清单、经典教材/代表性问题，以及自身现有学科背景与目标方向的真实跨度。",
    },
  },
  ...expertSpecialties,
];

// Existing decisions can still reference these team presets.
const legacyTeams = [
  { name: "升学决策专家团", prompt: "我有几个升学方案，想从专业匹配、申请难度和预算三个角度比较。", description: "从院校匹配、申请准备和就读成本三个角度比较升学方案。", tags: ["升学规划", "申请策略", "预算评估"], category: "职能专家", art: 9 },
  { name: "求职决策专家团", prompt: "我有几个求职方向，想综合考虑岗位匹配、积累和薪酬。", description: "结合职业定位、实习经历和薪酬，帮你比较不同的工作机会。", tags: ["职业定位", "求职准备", "Offer 比较"], category: "职能专家", art: 10 },
  { name: "科研选题专家团", prompt: "我希望从研究问题、方法和实施条件三个角度比较我的论文选题。", description: "结合学科方向与研究资源，讨论选题价值、研究方法和实施条件。", tags: ["论文选题", "研究方法"], category: "行业专家", art: 11 },
].map((entry) => ({ ...entry, isTeam: true }));

const previousHighlights = [
  {
    name: "电商运营",
    entries: [
      ["中国电商运营专家", "梳理平台运营、店铺增长与活动节奏。", 2],
      ["商家宣传页与海报设计师", "为店铺宣传页和活动海报整理设计需求。", 5],
      ["跨境电商专家", "比较跨境平台、目标市场和履约方案。", 7],
    ],
  },
  {
    name: "内容创作",
    entries: [
      ["内容创作专家团", "一起梳理内容定位、选题与制作流程。", 9, true],
      ["内容创作专家", "把素材整理成适合目标受众的内容选题与提纲。", 3],
      ["微信公众号运营专家", "规划公众号内容、发布节奏与复盘指标。", 4],
    ],
  },
  {
    name: "投资分析",
    entries: [
      ["交易分析团队", "汇总交易记录与市场信息，梳理复盘思路。", 10, true],
      ["股票研究专家", "梳理公开信息、行业背景与研究假设。", 6],
      ["腾讯自选股股票投研专家团", "整理投研问题，并对比公开数据和分析框架。", 11, true],
    ],
  },
  {
    name: "法律咨询",
    entries: [
      ["法律检索专家", "整理检索关键词与需核对的公开法律资料。", 8],
      ["资源合同法务专家", "梳理合同结构与需要核对的关键条款。", 1],
      ["财税合规专家团", "整理财税合规问题及需要进一步确认的材料。", 11, true],
    ],
  },
].flatMap(({ name: theme, entries }) => entries.map(([name, description, art, isTeam = false]) => ({
  name, description, art, tags: [theme], category: "行业专家", isTeam,
})));

const byName = new Map([...experts, ...legacyTeams, ...previousHighlights].map((entry) => [entry.name, entry]));

export function getExpert(name) {
  return byName.get(name);
}

export function getIndividualExpert(name) {
  const entry = getExpert(name);
  return entry?.isTeam ? undefined : entry;
}

export function parseSavedExpertNames(raw) {
  try {
    const names = JSON.parse(raw);
    return Array.isArray(names) ? [...new Set(names.filter(getIndividualExpert))] : [];
  } catch {
    return [];
  }
}

export function formatExpertKernel(expert) {
  if (!expert) return "";
  const kernel = expert.kernel;
  if (!kernel) {
    return `专家角色：${expert.name}\n擅长领域：${expert.description}`;
  }
  return [
    `专家角色：${expert.name}（${expert.category}）`,
    `核心视角：${kernel.perspective}`,
    `必查维度：${kernel.focusCriteria.join("；")}`,
    `常查盲区：\n${kernel.blindSpots.map((item) => `- ${item}`).join("\n")}`,
    `核验重点：${kernel.verificationFocus}`,
  ].join("\n");
}

export const expertNames = [...byName.keys()];
