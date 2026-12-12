import test from "node:test";
import { coldInstructionsFor, completeTurn } from "../orchestration/index.js";
import { attachDecisionBackground, guideNextCard, guideOpening } from "../guidance/index.js";

test("guided opening anchors a missing goal and defers the outcome until a checkpoint", () => {
  const candidates = [
    { id: "stay", label: "留下" },
    { id: "leave", label: "离开" },
  ];
  const outcome = {
    kind: "choice",
    purpose: "decision",
    scope: "outcome",
    question: "要不要离开？",
    options: candidates,
  };
  const table = { candidates, criteria: [{ id: "growth", label: "项目机会" }], cells: [] };
  assert.equal(guideOpening({ goal: "", card: outcome, table }).card.questions[0].id, "decision-goal");
  assert.equal(guideOpening({ goal: "秋招", card: outcome, table }).card.kind, "cloze-set");
  const workspace = { formed: true, guided: true, goal: "秋招", candidates };
  assert.equal(guideNextCard(outcome, { workspace, trigger: { type: "guide-start" } }).kind, "cloze-set");
  const trigger = { type: "fact-batch", answers: [{ value: "还要问主管" }] };
  assert.equal(guideNextCard(outcome, { workspace, trigger }).scope, "checkpoint");
  const confirmed = { ...workspace, nodes: [{ choice: "先核实机会", scope: "checkpoint" }] };
  assert.equal(guideNextCard(outcome, { workspace: confirmed, trigger }).scope, "outcome");
});

test("decision background uses real citations and keeps personal outcomes unverified", () => {
  const workspace = { goal: "秋招", candidates: [{ id: "stay" }], criteria: [{ id: "growth" }] };
  const background = {
    status: "ready",
    queries: [],
    sources: [{ id: "known" }],
    findings: [{ text: "亲历指出可以先问工作内容", sourceIds: ["known", "invented"] }],
    cells: [
      {
        candidateId: "stay",
        criterionId: "growth",
        summary: "要确认独立项目的机会",
        nextCheck: "问带教",
        sourceIds: ["known"],
      },
    ],
  };
  const result = attachDecisionBackground(
    { copilot: { text: "已整理" }, tableProposals: [] },
    {},
    workspace,
    background,
  );
  assert.deepEqual(result.background.findings[0].sourceIds, ["known"]);
  assert.equal(result.tableProposals[0].status, "待核实");
  assert.equal(result.tableProposals[0].nextCheck, "问带教");
});

test("the sixth user turn closes discovery and proposes a draft even if the model keeps asking", () => {
  const trigger = { type: "chat", text: "暂时还没想好方向" };
  const result = { copilot: { text: "还要补充什么？" }, foundation: null };
  const workspace = { formed: false, coldStartTurns: 5 };
  assert.equal(completeTurn(result, { trigger, workspace }), result);
  const sixth = completeTurn(result, { trigger, workspace: { ...workspace, coldStartTurns: 6 } });
  assert.equal(sixth.foundation.card.kind, "cloze-set");
  assert.ok(sixth.foundation.title.length <= 8);
  assert.doesNotMatch(sixth.copilot.text, /？/);
});

test("the first turn keeps asking and does not open a draft", () => {
  const trigger = { type: "chat", text: "我想离开现在的组" };
  const result = { copilot: { text: "你后续想发展的方向具体是什么？" }, foundation: { title: "实习去留" } };
  const held = completeTurn(result, { trigger, workspace: { formed: false, coldStartTurns: 1 } });
  assert.equal(held.foundation, null);
  assert.match(held.copilot.text, /？/);
  const stillAsking = completeTurn(
    { copilot: { text: "方向具体是什么？" }, foundation: { title: "实习去留" } },
    { trigger, workspace: { formed: false, coldStartTurns: 2 } },
  );
  assert.equal(stillAsking.foundation, null);
  const ready = completeTurn(
    {
      copilot: { text: "要一起看比较框架吗？" },
      foundation: {
        title: "实习去留",
        card: { kind: "cloze-set", questions: [{ id: "first", question: "你希望实现什么？" }] },
        table: { candidates: [], criteria: [], cells: [] },
      },
    },
    { trigger, workspace: { formed: false, coldStartTurns: 3 } },
  );
  assert.equal(ready.foundation.title, "实习去留");
  assert.match(ready.copilot.text, /打开下方卡片/);
  assert.doesNotMatch(ready.copilot.text, /？/);
});

test("automatic wrap-ups require three decision rounds and can follow a fact batch or chat", () => {
  const trigger = { type: "choice-confirm", choiceId: "stay", choiceLabel: "边留边找" };
  const wrapUp = { state: "ready", markdown: "## 当前决定\n先留下。" };
  const early = completeTurn(
    { copilot: { text: "记下了。" }, wrapUp, card: null },
    { trigger, workspace: { formed: true, nodes: [{ choice: "边留边找" }] } },
  );
  assert.equal(early.wrapUp, undefined);
  assert.equal(early.card.kind, "cloze-set");
  for (const submitted of [
    trigger,
    { type: "fact-batch", answers: [{ question: "时间？", value: "两周" }] },
    { type: "chat", text: "我们可以按这个做了。" },
  ]) {
    const mature = completeTurn(
      { copilot: { text: "记下了。" }, wrapUp, card: null },
      { trigger: submitted, workspace: { formed: true, guided: true, goal: "秋招", decisionRounds: 3 } },
    );
    assert.equal(mature.wrapUp.markdown, wrapUp.markdown);
    assert.deepEqual(mature.automaticWrapUp, { final: false });
    assert.equal(mature.card, null);
  }
  const paused = completeTurn(
    { copilot: { text: "先等。" }, wrapUp },
    { trigger: { ...trigger, choiceId: "__wait__" }, workspace: { formed: true, decisionRounds: 3 } },
  );
  assert.equal(paused.wrapUp.state, "waiting");
});

test("the decision limit reserves one discussion round and manual exports do not consume it", () => {
  const output = { copilot: { text: "再核实一下。" } };
  const trigger = { type: "chat", text: "最后一项信息也已确认。" };
  const workspace = { formed: true, goal: "选择实习", decisionRounds: 13 };
  assert.equal(completeTurn(output, { trigger, workspace }).wrapUp, undefined);

  const boundary = { ...workspace, decisionRounds: 14 };
  const first = completeTurn(output, { trigger, workspace: boundary });
  assert.deepEqual(first.automaticWrapUp, { final: false });
  assert.match(first.wrapUp.markdown, /最后一项信息也已确认/);
  const afterFirst = { ...boundary, nodes: [{ wrapUp: { automatic: true } }] };
  assert.equal(
    completeTurn({ ...output, wrapUp: first.wrapUp }, { trigger: { type: "resume" }, workspace: afterFirst }).wrapUp,
    undefined,
  );
  assert.equal(completeTurn(output, { trigger, workspace: afterFirst }).wrapUp, undefined);
  const final = completeTurn(output, { trigger, workspace: { ...afterFirst, decisionRounds: 15 } });
  assert.deepEqual(final.automaticWrapUp, { final: true });
  assert.equal(final.card, null);

  const manual = completeTurn(output, { trigger: { type: "summary" }, workspace: { ...workspace, decisionRounds: 1 } });
  assert.ok(manual.wrapUp.markdown);
  assert.equal(manual.automaticWrapUp, undefined);
});

test("an opening draft cannot mark inferred cells as already satisfied", () => {
  const trigger = { type: "chat", text: "我担心产品经理的薪资和竞争" };
  const result = completeTurn(
    {
      copilot: { text: "可以先把这场决策开起来。" },
      foundation: {
        title: "实习去留",
        goal: "",
        nodeTitle: "要不要离开",
        card: {
          kind: "choice",
          purpose: "decision",
          question: "这段实习要不要离开？",
          explanation: "",
          options: [
            { id: "stay", label: "留下", explanation: "" },
            { id: "leave", label: "离开", explanation: "" },
          ],
        },
        table: {
          candidates: [
            { id: "stay", label: "留下", explanation: "" },
            { id: "leave", label: "离开", explanation: "" },
          ],
          criteria: [{ id: "pay", label: "薪资", hardLine: false }],
          cells: [{ candidateId: "leave", criterionId: "pay", summary: "裸辞后议价更弱", status: "不满足" }],
        },
      },
    },
    { trigger, workspace: { formed: false, coldStartTurns: 4 } },
  );
  assert.equal(result.foundation.table.cells[0].status, "待核实");
});

test("a direction choice is not submitted together with a fact, and new options enter the table", () => {
  const trigger = { type: "choice-confirm", choiceId: "leave", choiceLabel: "离开" };
  const result = completeTurn(
    {
      copilot: { text: "记下了。" },
      card: {
        kind: "cloze-set",
        questions: [
          {
            id: "direction",
            question: "下一段想先看哪个方向？",
            explanation: "",
            options: [
              { id: "ai", label: "AI", explanation: "" },
              { id: "pm", label: "继续做产品", explanation: "" },
            ],
          },
          { id: "hours", question: "每周能挤出多少小时？", explanation: "", placeholder: "例如 10 小时" },
        ],
      },
      tableProposals: [],
    },
    {
      trigger,
      workspace: {
        formed: true,
        nodes: [{ choice: "离开" }],
        candidates: [{ id: "leave", label: "离开" }],
        criteria: [],
      },
    },
  );
  assert.equal(result.card.kind, "choice");
  assert.equal(result.card.question, "下一段想先看哪个方向？");
  assert.equal(result.card.options.length, 2);
  assert.deepEqual(
    result.tableProposals.map((item) => item.addCandidate.id),
    ["ai", "pm"],
  );
});

test("a just-recorded fact is not turned into the next decision", () => {
  const result = completeTurn(
    {
      copilot: { text: "记下了。" },
      card: {
        kind: "choice",
        purpose: "decision",
        question: "每周约 10 小时，你打算优先怎么投？",
        explanation: "",
        options: [
          { id: "prep", label: "先补课", explanation: "" },
          { id: "apply", label: "先投递", explanation: "" },
        ],
      },
    },
    {
      trigger: { type: "fact-batch", answers: [{ question: "每周几小时？", value: "大概 10 小时" }] },
      workspace: { formed: true, nodes: [{ choice: "边实习边找" }, { choice: "AI" }], candidates: [], criteria: [] },
    },
  );
  assert.equal(result.card.kind, "cloze-set");
  assert.match(result.card.questions[0].question, /接下来/);
  assert.equal(result.tableProposals, undefined);
});

test("asking for advice keeps the current card and only a real option", () => {
  const card = {
    kind: "choice",
    purpose: "decision",
    question: "你打算怎么走？",
    options: [
      { id: "quit", label: "先离职再找", explanation: "" },
      { id: "stay", label: "在职边做边找", explanation: "" },
    ],
  };
  const trigger = { type: "chat", text: "「你打算怎么走？」这一题我不会选，想问问你的意见。", advice: true };
  const advised = completeTurn(
    {
      copilot: { text: "存款还不确定，先边做边找更稳。" },
      recommendation: { optionId: "stay" },
      card: { kind: "choice", question: "不该换题", options: card.options },
      tableProposals: [
        { candidateId: "stay", criterionId: "pay", summary: "不该改表", status: "满足", reason: "没有依据" },
      ],
      nodeTitle: "不该改阶段",
    },
    { trigger, workspace: { formed: true, card, candidates: [], criteria: [] } },
  );
  assert.equal(advised.advice, true);
  assert.equal(advised.card, null);
  assert.deepEqual(advised.tableProposals, []);
  assert.equal(advised.recommendation.optionId, "stay");
  assert.match(advised.copilot.text, /边做边找/);
  const invented = completeTurn(
    {
      copilot: { text: "现有选项里我还没法指定一个。" },
      recommendation: { optionId: "invented" },
    },
    { trigger, workspace: { formed: true, card } },
  );
  assert.equal(invented.recommendation, undefined);
  assert.equal(
    requestSchema.parse({ revision: "3", trigger, workspace: { formed: true, chat: [] } }).trigger.advice,
    true,
  );
});

test("advice recovers an exact quoted option and keeps a fill draft scoped to its question", () => {
  const trigger = { type: "chat", advice: true };
  const choice = { formed: true, card: { kind: "choice", options: [{ id: "stay", label: "在职边做边找" }] } };
  const quoted = completeTurn({ copilot: { text: "我建议选择「在职边做边找」。" } }, { workspace: choice, trigger });
  assert.deepEqual(quoted.recommendation, { optionId: "stay" });
  const cloze = {
    formed: true,
    card: { kind: "cloze-set", questions: [{ id: "growth", question: "有可讲的项目吗？" }] },
  };
  const answer = { stepId: "growth", answer: "目前还没有能独立负责并讲清楚的项目。" };
  const drafted = completeTurn(finalizeOutput({ copilot: { text: "可以先如实填写。" }, recommendation: answer }, "3"), {
    workspace: cloze,
    trigger: { ...trigger, adviceStepId: "growth" },
  });
  assert.deepEqual(drafted.recommendation, answer);
  const stale = completeTurn(drafted, { workspace: cloze, trigger: { ...trigger, adviceStepId: "offer" } });
  assert.equal(stale.recommendation, undefined);
});

test("one advice response returns eligible recommendations across the whole batch", () => {
  const card = {
    kind: "cloze-set",
    questions: [{ id: "time" }, { id: "route", options: [{ id: "direct" }, { id: "later" }] }, { id: "budget" }],
  };
  const result = completeTurn(
    {
      copilot: { text: "可以按实际情况改写。" },
      recommendations: [
        { stepId: "other", answer: "不在当前卡上" },
        { stepId: "route", optionId: "custom" },
        { stepId: "budget", answer: "还没有报价。" },
        { stepId: "route", optionId: "direct" },
        { stepId: "time", answer: "周末可以安排。" },
      ],
    },
    { trigger: { type: "chat", advice: true }, workspace: { formed: true, card } },
  );
  assert.deepEqual(result.recommendations, [
    { stepId: "time", answer: "周末可以安排。" },
    { stepId: "route", optionId: "direct" },
    { stepId: "budget", answer: "还没有报价。" },
  ]);
  assert.equal(result.automaticWrapUp, undefined);
  assert.equal(result.card, null);
});
import assert from "node:assert/strict";
import { finalizeOutput, modelOutputSchema, requestSchema } from "./schema.js";

const foundation = {
  copilot: { text: "可以先把这场决策开起来。" },
  nodeTitle: "3月 · 春季主线",
  card: null,
  tableProposals: [],
  foundation: {
    title: "读研还是直接秋招",
    goal: "看清这一年怎么分配实习和申请",
    nodeTitle: "3月 · 春季主线",
    card: {
      kind: "cloze-set",
      questions: [
        {
          id: "q1",
          question: "这学期每周能拿出几天实习？",
          explanation: "时间边界会决定春季主线。",
          placeholder: "例如每周三天",
        },
      ],
    },
    table: {
      candidates: [
        { id: "study", label: "先读一年硕士", explanation: "换一次应届身份" },
        { id: "job", label: "直接准备秋招", explanation: "把时间放进实习" },
      ],
      criteria: [
        { id: "time", label: "这学期时间", hardLine: true },
        { id: "money", label: "学费承受", hardLine: false },
      ],
      cells: [
        { candidateId: "study", criterionId: "time", summary: "还没核对", status: "待核实" },
        { candidateId: "job", criterionId: "money", summary: "不需要学费", status: "满足" },
      ],
    },
  },
};

test("a cold-start object passes and keeps the request revision", () => {
  const parsed = modelOutputSchema.parse(foundation);
  const output = finalizeOutput(parsed, "7");
  assert.equal(output.revision, "7");
  assert.equal(output.foundation.title, "读研还是直接秋招");
  assert.equal(output.card, null);
  assert.deepEqual(output.tableProposals, []);
});

test("an unknown cell status drops only that proposal", () => {
  const parsed = modelOutputSchema.parse({
    copilot: { text: "想更新一格。" },
    tableProposals: [
      {
        candidateId: "job",
        criterionId: "time",
        summary: "每周三天",
        status: "大概可以",
        reason: "用户刚说的时间",
      },
      {
        addCandidate: { id: "gap", label: "间隔一年" },
        reason: "对话里出现了第三条路。",
      },
      "不是对象",
    ],
  });
  const dropped = [];
  const output = finalizeOutput(parsed, "7", { onDrop: (item) => dropped.push(item) });
  assert.equal(output.tableProposals.length, 1);
  assert.equal(output.tableProposals[0].addCandidate.explanation, "");
  assert.deepEqual(
    dropped.map((item) => item.index),
    [0, 2],
  );
});

test("cell, candidate, and criterion proposals all pass", () => {
  const parsed = modelOutputSchema.parse({
    copilot: { text: "这三处要你确认后才会写入。" },
    tableProposals: [
      {
        candidateId: "job",
        criterionId: "time",
        summary: "每周三天",
        status: "部分满足",
        reason: "时间比实习预期紧。",
      },
      {
        addCandidate: { id: "gap", label: "间隔一年", explanation: "先实习再决定" },
        reason: "对话里出现了第三条路。",
      },
      {
        addCriterion: { id: "city", label: "城市", hardLine: false },
        reason: "用户提到了不想离开所在城市。",
      },
    ],
  });
  assert.equal(parsed.tableProposals.length, 3);
});

test("a foundation title longer than eight characters is clipped", () => {
  const parsed = modelOutputSchema.parse({
    ...foundation,
    foundation: { ...foundation.foundation, title: "腾讯实习之后的去留" },
  });
  assert.equal(finalizeOutput(parsed, "7").foundation.title, "腾讯实习之后的去");
});

test("added candidates and criteria come before the cells that point at them", () => {
  const parsed = modelOutputSchema.parse({
    copilot: { text: "把方向摆上表。" },
    tableProposals: [
      { candidateId: "ai", criterionId: "time", summary: "还缺信息", status: "待核实", reason: "新方向" },
      { addCandidate: { id: "ai", label: "AI 产品" }, reason: "下一段要比较的方向" },
    ],
  });
  const [first, second] = finalizeOutput(parsed, "7").tableProposals;
  assert.equal(first.addCandidate.id, "ai");
  assert.equal(second.candidateId, "ai");
});

test("a cloze card missing placeholder and explanation is kept", () => {
  const parsed = modelOutputSchema.parse({
    copilot: { text: "先补两件事。" },
    card: { kind: "cloze-set", questions: [{ id: "q1", question: "存款能撑几个月？" }] },
  });
  assert.equal(parsed.card.questions[0].placeholder, "");
  assert.equal(parsed.card.questions[0].explanation, "");
});

test("a guided batch keeps its short title and up to three related questions", () => {
  const parsed = modelOutputSchema.parse({
    copilot: { text: "先核实留用条件。" },
    card: {
      kind: "cloze-set",
      title: "留用机会核实",
      questions: [
        { id: "quota", question: "团队有留用名额吗？" },
        { id: "timeline", question: "哪天能确认名额？" },
        { id: "process", question: "要经过什么评估？" },
        { id: "review", question: "由谁确认结果？" },
      ],
    },
  });
  const turn = completeTurn(finalizeOutput(parsed, "8"), {
    workspace: { formed: true, guided: true, goal: "拿到秋招 offer" },
    trigger: { type: "guide-start" },
  });
  assert.equal(turn.card.title, "留用机会核实");
  assert.deepEqual(
    turn.card.questions.map(({ id }) => id),
    ["quota", "timeline", "process"],
  );
});

test("a long wrap-up keeps whole lines within the limit", () => {
  const line = "结论".repeat(30);
  const markdown = Array.from({ length: 40 }, () => line).join("\n\n");
  const parsed = modelOutputSchema.parse({ copilot: { text: "纪要。" }, wrapUp: { state: "ready", markdown } });
  const { wrapUp } = finalizeOutput(parsed, "7");
  assert.ok(wrapUp.markdown.length <= 1800);
  assert.ok(wrapUp.markdown.endsWith("结论"));
});

test("a request carries a wrap-up node without review fields", () => {
  const parsed = requestSchema.safeParse({
    revision: "2",
    trigger: { type: "resume" },
    workspace: { formed: true, nodes: [{ id: "n1", title: "纪要", wrapUp: { markdown: "## 结论\n内容" } }] },
  });
  assert.equal(parsed.success, true);
});

test("the request contract accepts the three triggers", () => {
  for (const trigger of [
    { type: "chat", text: "再想想", context: null },
    { type: "cloze-answer", stepId: "q1", question: "每周几天？", value: "三天" },
    { type: "choice-confirm", choiceId: "job", choiceLabel: "直接秋招", rationale: "" },
  ]) {
    const parsed = requestSchema.safeParse({
      revision: "1",
      trigger,
      workspace: { formed: false, chat: [] },
    });
    assert.equal(parsed.success, true, trigger.type);
  }
});

test("a dismissed opening draft travels with the cold-start snapshot and steers the prompt", () => {
  const base = {
    revision: "3",
    trigger: { type: "chat", text: "每周大概三天。", context: null },
    workspace: { title: "实习去留", formed: false, coldStartTurns: 3, chat: [] },
  };
  const draftDismissed = { title: "实习去留", stage: "离开方式", question: "存款能撑几个月" };
  const carried = requestSchema.parse({ ...base, workspace: { ...base.workspace, draftDismissed } });
  assert.deepEqual(carried.workspace.draftDismissed, draftDismissed);
  // 形状不对就当没带，不让整次请求作废。
  assert.equal(requestSchema.parse(base).workspace.draftDismissed, undefined);
  const broken = requestSchema.parse({ ...base, workspace: { ...base.workspace, draftDismissed: "实习去留" } });
  assert.equal(broken.workspace.draftDismissed, undefined);
  // 只有真的收起过草案，提示词才多出这一段；第 6 轮必须给草案的规矩不变。
  assert.ok(!coldInstructionsFor(requestSchema.parse(base).workspace).includes("dismissedDraft"));
  const guided = coldInstructionsFor(carried.workspace);
  assert.ok(guided.includes("dismissedDraft"));
  assert.match(guided, /turn 达到 6 时仍然必须给出草案/);
});

test("requestSchema and finalizeOutput carry expertConsultation settings and structured consultations", () => {
  const req = requestSchema.safeParse({
    revision: "5",
    trigger: { type: "chat", text: "帮我分析这两个 Offer", advice: true },
    workspace: {
      formed: true,
      expertConsultation: true,
      expertTeam: ["Offer 与薪酬顾问", "职业规划师"],
      chat: [],
    },
  });
  assert.equal(req.success, true);
  assert.equal(req.data.workspace.expertConsultation, true);
  assert.deepEqual(req.data.workspace.expertTeam, ["Offer 与薪酬顾问", "职业规划师"]);

  const finalized = finalizeOutput(
    {
      copilot: {
        text: "两位专家的分歧在于短期现金和长期赛道。",
        consultations: [
          {
            expertId: "Offer 与薪酬顾问",
            stance: "优先核实年终兑现率与时薪。",
            analysis: "名义总包差距不大时，固定月薪和加班强度更关键。",
            blindSpot: "还没确认试用期薪资是否打折。",
            suggestedOptionId: "opt-a",
          },
        ],
      },
      recommendation: { optionId: "opt-a" },
    },
    "5",
  );
  assert.equal(finalized.copilot.consultations?.length, 1);
  assert.equal(finalized.copilot.consultations[0].expertId, "Offer 与薪酬顾问");
  assert.deepEqual(finalized.recommendation, { optionId: "opt-a" });
});
