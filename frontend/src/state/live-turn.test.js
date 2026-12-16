import { hasInterruptedCard } from "../lib/card-recovery.js";
import { mergeSources } from "./live-turn.js";
import test from "node:test";
import assert from "node:assert/strict";
import { assembleProduct, productState, reducer } from "./index.js";
import { decisionSnapshot, workspaceAtDecision } from "../lib/decision-history.js";
import { snapshotWorkspace, triggerFrom } from "../lib/orchestrate.js";
import { canvasInputKey, canvasView } from "../decision/canvas-data.js";

const active = (state) => state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId);
const send = (state, type, payload) => reducer(state, { type, payload });

const foundation = {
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
};

test("guided intake continues after a fact batch and keeps researched cells with the checkpoint snapshot", () => {
  let state = send(productState(), "SEND_CHAT", "我想在实习和秋招之间取舍");
  const apply = (payload) => {
    state = send(state, "APPLY_TURN", {
      revision: String(active(state).revision),
      copilot: { text: "这一步已整理" },
      ...payload,
    });
  };
  const goalQuestion = { id: "decision-goal", focus: "decision-goal", question: "最终最在意的是什么？" };
  apply({
    foundation: { ...foundation, guided: true, goal: "", card: { kind: "cloze-set", questions: [goalQuestion] } },
  });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const answer = { answers: [{ stepId: goalQuestion.id, value: "拿到合适的秋招 Offer" }] };
  state = send(state, "ANSWER_QUESTION_BATCH", answer);
  assert.equal(triggerFrom("ANSWER_QUESTION_BATCH", answer, active(state)).answers[0].focus, "decision-goal");
  const source = {
    id: "source-1",
    title: "产品实习经验",
    kind: "知乎",
    url: "https://www.zhihu.com/question/42",
    text: "看实际项目。",
  };
  const finding = { text: "写进简历的实习需要有可以说明的项目贡献。", sourceIds: [source.id] };
  const note = "继续实习能否留出可写进简历的成果，要看能不能承担有结果的独立任务。";
  apply({
    goal: answer.answers[0].value,
    copilot: { text: "已查到背景", sources: [source] },
    card: { kind: "cloze-set", questions: [{ id: "q2", question: "是否有一项能独立负责的任务？" }] },
    background: { status: "ready", version: 1, queries: ["产品实习 项目"], findings: [finding] },
    tableProposals: [
      {
        candidateId: "study",
        criterionId: "time",
        status: "待核实",
        summary: note,
        nextCheck: "问带教能否安排有明确交付物的任务",
        sourceIds: [source.id],
      },
    ],
  });
  assert.equal(active(state).goal, "拿到合适的秋招 Offer");
  assert.equal(active(state).pendingQuestions[0].id, "q2");
  assert.equal(active(state).cells.study.time.summary, note);
  assert.deepEqual(active(state).cells.study.time.sourceIds, [source.id]);
  state = send(state, "ANSWER_QUESTION_BATCH", { answers: [{ stepId: "q2", value: "需要问带教" }] });
  const options = [
    { id: "ask-mentor", label: "先和带教确认" },
    { id: "prepare", label: "先留时间准备" },
  ];
  apply({ card: { kind: "choice", purpose: "decision", scope: "checkpoint", question: "先做哪件事？", options } });
  state = send(state, "MAKE_DECISION", { choiceId: "ask-mentor" });
  const workspace = active(state);
  assert.equal(workspace.decisionNodes.length, 3);
  const checkpoint = workspace.decisionNodes.at(-1);
  assert.equal(checkpoint.parentId, workspace.decisionNodes[1].id);
  assert.equal(checkpoint.snapshot.decision.scope, "checkpoint");
  assert.deepEqual(checkpoint.snapshot.cardSnapshot.options, options);
  assert.deepEqual(checkpoint.snapshot.background.findings, [finding]);
  assert.deepEqual(
    workspace.candidates.map(({ id }) => id),
    ["study", "job"],
  );
});

test("a live chat waits for the model instead of opening a template table", () => {
  let state = productState();
  state = send(state, "SEND_CHAT", "我想在读研和秋招之间做决定");
  const workspace = active(state);
  assert.equal(workspace.formed, false);
  assert.equal(workspace.revision, 1);
  assert.equal(workspace.chat.at(-1).who, "you");
  assert.equal(workspace.chat.at(-1).insight, undefined);
  assert.equal(workspace.candidates.length, 0);
});

test("a foundation stays as a proposal until the user opens the space", () => {
  let state = send(productState(), "SEND_CHAT", "先说说处境");
  const before = active(state);
  state = send(state, "APPLY_TURN", {
    revision: "1",
    copilot: { text: "可以按这个开一场决策。" },
    nodeTitle: foundation.nodeTitle,
    card: null,
    tableProposals: [],
    foundation,
  });
  let workspace = active(state);
  assert.equal(workspace.formed, false);
  assert.equal(workspace.candidates.length, 0);
  assert.equal(workspace.chat.at(-1).insight.crystallize, "foundation");
  assert.equal(workspace.chat.at(-1).insight.pivots, undefined);

  const stale = send(state, "APPLY_TURN", {
    revision: "0",
    copilot: { text: "过期的回复" },
    foundation,
  });
  assert.equal(active(stale).chat.length, workspace.chat.length);

  state = send(state, "ACCEPT_INSIGHT", workspace.chat.at(-1).insight.id);
  workspace = active(state);
  assert.equal(workspace.formed, true);
  assert.equal(workspace.title, foundation.title);
  assert.equal(workspace.activeStepLabel, foundation.nodeTitle);
  assert.equal(workspace.candidates.map((item) => item.name).join(","), "先读一年硕士,直接准备秋招");
  assert.equal(workspace.criteria[0].priority, "必须满足");
  assert.equal(workspace.pendingQuestions[0].question, foundation.card.questions[0].question);
  assert.equal(workspace.cells.job.money.status, "满足");
  assert.equal(before.formed, false);
});

test("table proposals write straight into the comparison and stay out of the chat", () => {
  let state = send(productState(), "SEND_CHAT", "先说说处境");
  state = send(state, "APPLY_TURN", {
    revision: "1",
    copilot: { text: "可以按这个开一场决策。" },
    foundation,
  });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const before = active(state);
  state = send(state, "SEND_CHAT", {
    text: "每周大概三天",
    context: { candidateId: "job", criterionId: "time" },
  });
  assert.equal(active(state).chat.at(-1).who, "you");
  const chatLength = active(state).chat.length;
  state = send(state, "APPLY_TURN", {
    revision: String(active(state).revision),
    speak: true,
    copilot: { text: "时间比全职实习紧，我按这个先记下来。" },
    tableProposals: [
      {
        candidateId: "job",
        criterionId: "time",
        summary: "每周三天",
        status: "部分满足",
        reason: "时间比全职实习紧。",
      },
      {
        addCandidate: { id: "gap", label: "间隔一年", explanation: "先实习再决定" },
        reason: "对话里出现了第三条路。",
      },
    ],
  });
  let workspace = active(state);
  assert.equal(workspace.cells.job.time.summary, "每周三天");
  assert.equal(workspace.cells.job.time.status, "部分满足");
  assert.equal(workspace.cells.study.time.status, before.cells.study.time.status);
  assert.equal(workspace.candidates.at(-1).name, "间隔一年");
  assert.equal(workspace.chat.length, chatLength + 1);
  assert.equal(workspace.chat.at(-1).text, "时间比全职实习紧，我按这个先记下来。");
  assert.equal(workspace.chat.at(-1).insight, undefined);
});

test("live research files every fetched source and writes matching evidence without asking", () => {
  let state = send(productState(), "SEND_CHAT", "先说说处境");
  state = send(state, "APPLY_TURN", { revision: "1", copilot: { text: "可以开一场决策。" }, foundation });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const source = {
    id: "source-1",
    kind: "知乎回答",
    title: "实习经历",
    url: "https://www.zhihu.com/question/1/answer/2",
    text: "先确认可以参加面试的时间。",
  };
  const consulted = { ...source, id: "source-2", title: "背景材料", url: "https://www.zhihu.com/question/1/answer/3" };
  const unrelated = { ...source, id: "source-3", title: "无关资料" };
  const before = active(state);
  state = send(state, "APPLY_TURN", {
    revision: String(before.revision),
    speak: true,
    researchOnly: true,
    copilot: { text: "有人分享了面试时间怎么安排。", sources: [source, consulted, unrelated], citedIds: [source.id] },
    evidenceProposal: {
      candidateId: "study",
      criterionId: "time",
      summary: "先确认面试时间是否允许。",
      sourceIds: [source.id],
      consultedSourceIds: [consulted.id],
    },
  });
  // 来源进参考源，能对上的依据直接挂到格点，对话里不再留收录确认。
  assert.deepEqual(active(state).sources, [source, consulted, unrelated]);
  assert.equal(active(state).chat.at(-1).sources, undefined);
  assert.equal(active(state).chat.at(-1).insight, undefined);
  assert.deepEqual(active(state).chat.at(-1).citedIds, [source.id]);
  assert.deepEqual(active(state).activeCard, before.activeCard);
  const work = active(state);
  assert.deepEqual(work.cells.study.time.sourceIds, [source.id]);
  assert.deepEqual(work.cells.study.time.consultedSourceIds, [consulted.id]);
  assert.equal(work.cells.study.time.status, "待核实");
  assert.equal(work.cells.study.time.text.includes("先确认面试时间是否允许。"), true);
  assert.deepEqual(work.cells.job, before.cells.job);
  assert.deepEqual(work.sources, [source, consulted, unrelated]);
  assert.equal(decisionSnapshot(work).sources.length, 3);
  assert.equal(snapshotWorkspace(work).sources[0].url, source.url);
});

test("a cell's citations can be removed and restored from the reference library", () => {
  let state = send(productState(), "SEND_CHAT", "先说说处境");
  state = send(state, "APPLY_TURN", { revision: "1", copilot: { text: "可以开一场决策。" }, foundation });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const source = {
    id: "source-1",
    kind: "知乎回答",
    title: "实习经历",
    url: "https://www.zhihu.com/question/1/answer/2",
    text: "先确认可以参加面试的时间。",
  };
  const consulted = { ...source, id: "source-2", title: "背景材料", url: "https://www.zhihu.com/question/1/answer/3" };
  const unrelated = { ...source, id: "source-3", title: "无关资料" };
  const settled = active(state);
  state = send(state, "APPLY_TURN", {
    revision: String(settled.revision),
    speak: true,
    researchOnly: true,
    copilot: { text: "有人分享了面试时间怎么安排。", sources: [source, consulted, unrelated] },
    evidenceProposal: {
      candidateId: "study",
      criterionId: "time",
      summary: "先确认面试时间是否允许。",
      sourceIds: [source.id],
      consultedSourceIds: [consulted.id],
    },
  });
  const cell = (current) => active(current).cells.study.time;
  const target = { candidateId: "study", criterionId: "time" };
  const detached = send(state, "DETACH_CELL_SOURCE", { ...target, sourceId: source.id });
  // 摘掉一条引用：格点两边都不再出现，来源本身还留在参考源里。
  assert.deepEqual(cell(detached).sourceIds, []);
  assert.deepEqual(cell(detached).consultedSourceIds, [consulted.id]);
  assert.equal(active(detached).sources.length, 3);
  assert.equal(active(detached).chat.length, active(state).chat.length);
  assert.deepEqual(send(detached, "DETACH_CELL_SOURCE", { ...target, sourceId: source.id }), detached);
  // 从参考源补挂：无关资料和「同次检索的其他来源」都能挂成引用。
  const attached = send(detached, "ATTACH_CELL_SOURCE", { ...target, sourceId: unrelated.id });
  assert.deepEqual(cell(attached).sourceIds, [unrelated.id]);
  const promoted = send(attached, "ATTACH_CELL_SOURCE", { ...target, sourceId: consulted.id });
  assert.deepEqual(cell(promoted).sourceIds, [unrelated.id, consulted.id]);
  assert.deepEqual(cell(promoted).consultedSourceIds, []);
  // 重复挂、挂不存在的来源、挂到不存在的格点，都不动。
  assert.deepEqual(send(promoted, "ATTACH_CELL_SOURCE", { ...target, sourceId: unrelated.id }), promoted);
  assert.deepEqual(send(promoted, "ATTACH_CELL_SOURCE", { ...target, sourceId: "source-missing" }), promoted);
  assert.deepEqual(
    send(promoted, "ATTACH_CELL_SOURCE", { ...target, candidateId: "nope", sourceId: unrelated.id }),
    promoted,
  );
  // 挂摘引用不推进 revision，免得和进行中的编排回合对不上。
  assert.equal(active(promoted).revision, active(state).revision);
});

test("sources left on old chat messages move into the reference library on load", () => {
  const source = {
    id: "source-1",
    kind: "知乎回答",
    title: "实习经历",
    url: "https://www.zhihu.com/question/1/answer/2",
    text: "先确认可以参加面试的时间。",
  };
  const saved = structuredClone(productState());
  const own = active(saved);
  own.sources = [];
  own.chat = [
    { id: "chat-old-1", who: "ai", steps: [], text: "旧消息", sources: [source] },
    { id: "chat-old-2", who: "ai", steps: [], text: "另一条", sources: [source, { ...source, id: "source-2" }] },
  ];
  const loaded = assembleProduct(saved);
  assert.deepEqual(active(loaded).sources, [source, { ...source, id: "source-2" }]);
  // 再加载一次不会重复入库。
  assert.deepEqual(active(assembleProduct(structuredClone(loaded))).sources, active(loaded).sources);
});

test("new decisions are numbered until their first message names them", () => {
  let state = productState();
  assert.equal(active(state).title, "新决策");
  state = send(state, "NEW_WORKSPACE");
  assert.equal(active(state).title, "新决策 2");
  state = send(state, "NEW_WORKSPACE");
  assert.equal(active(state).title, "新决策 3");
  // 资料库里的项目跟着用同一个名字。
  assert.equal(state.drive.at(-1).name, "新决策 3");
  // 第一句话的前 12 个字当标题；之后再发言不改，换过标题的空间也不改。
  const named = send(state, "SEND_CHAT", "我在腾讯做产品实习三个月了，在想要不要走。");
  assert.equal(active(named).title, "我在腾讯做产品实习三个月");
  assert.equal(active(send(named, "SEND_CHAT", "第二句话不会改标题")).title, "我在腾讯做产品实习三个月");
  const custom = structuredClone(state);
  active(custom).title = "实习去留";
  assert.equal(active(send(custom, "SEND_CHAT", "我在腾讯做产品实习三个月了。")).title, "实习去留");
  const formed = structuredClone(state);
  active(formed).formed = true;
  assert.equal(active(send(formed, "SEND_CHAT", "我在腾讯做产品实习三个月了。")).title, "新决策 3");
  // 已经占用的序号跳过去；默认名被改掉后，下一个新建空间补回最小的空位。
  const freed = structuredClone(state);
  active(freed).title = "去留";
  assert.equal(active(send(freed, "NEW_WORKSPACE")).title, "新决策 3");
});

test("a dismissed opening draft stops popping up as a card until it really changes", () => {
  let state = send(productState(), "SEND_CHAT", "我在腾讯做产品实习三个月了。");
  state = send(state, "APPLY_TURN", { revision: "1", copilot: { text: "可以开一场决策。" }, foundation });
  assert.equal(active(state).chat.at(-1).insight.quiet, undefined);
  state = send(state, "DISMISS_INSIGHT", active(state).chat.at(-1).insight.id);
  const dismissed = { title: "读研还是直接秋招", stage: "3月春季主线", question: "这学期每周能拿出几天实习" };
  assert.deepEqual(active(state).foundationDismissed, dismissed);
  assert.deepEqual(snapshotWorkspace(active(state)).draftDismissed, dismissed);
  // 第 2 轮：只换了个标题，第一阶段和第一题没变。不弹卡，只留提示。
  state = send(state, "SEND_CHAT", "每周大概三天。");
  state = send(state, "APPLY_TURN", {
    revision: String(active(state).revision),
    copilot: { text: "存款能撑多久？" },
    foundation: { ...foundation, title: "实习和秋招" },
  });
  assert.equal(active(state).chat.at(-1).insight.quiet, true);
  assert.equal(active(state).chat.at(-1).insight.status, "待确认");
  const hint = send(state, "SHOW_QUIET_DRAFT", active(state).chat.at(-1).insight.id);
  assert.equal(active(hint).chat.at(-1).insight.quiet, false);
  assert.deepEqual(send(state, "SHOW_QUIET_DRAFT", "insight-missing"), state);
  // 三项都换了：真的成了另一场决策，照常弹出。
  state = send(state, "SEND_CHAT", "我不考研了，想去创业。");
  state = send(state, "APPLY_TURN", {
    revision: String(active(state).revision),
    copilot: { text: "那就是另一场决策了。" },
    foundation: {
      ...foundation,
      title: "创业计划",
      nodeTitle: "验证想法",
      card: { kind: "cloze-set", questions: [{ id: "q9", question: "第一个客户从哪里来？" }] },
    },
  });
  assert.equal(active(state).chat.at(-1).insight.quiet, undefined);
  // 第 5 轮起不再降频：哪怕和收起的那份一样，草案也整卡弹出，输入随即锁定。
  const late = structuredClone(state);
  active(late).coldStartTurns = 3;
  const fourth = send(late, "SEND_CHAT", "还想看别的方向。");
  assert.equal(active(fourth).coldStartTurns, 4);
  const sent = send(fourth, "SEND_CHAT", "再说说。");
  state = send(sent, "APPLY_TURN", {
    revision: String(active(sent).revision),
    copilot: {
      text: "岗位要求里提到了调研，可以先整理一个调研案例。",
      sources: [{ id: "job", title: "岗位说明", url: "https://example.org/job", text: "调研" }],
      citedIds: ["job"],
    },
    foundation,
  });
  assert.equal(active(state).chat.at(-1).insight.quiet, undefined);
  assert.equal(active(state).coldStartTurns, 5);
  assert.deepEqual(active(state).chat.at(-1).citedIds, ["job"]);
  assert.ok(active(state).sources.some(({ id }) => id === "job"));
  assert.deepEqual(send(state, "SEND_CHAT", "还想再聊一句"), state);
});

test("confirming a choice records the card title before the model opens the next card", () => {
  let state = send(productState(), "SEND_CHAT", "先说说处境");
  state = send(state, "APPLY_TURN", {
    revision: "1",
    copilot: { text: "可以按这个开一场决策。" },
    foundation: {
      ...foundation,
      card: {
        kind: "choice",
        title: "春季精力安排",
        question: "春季把主要精力放在哪？",
        explanation: "先定一条主线。",
        options: [
          { id: "study", label: "先读一年硕士", explanation: "换一次应届身份" },
          { id: "job", label: "直接准备秋招", explanation: "把时间放进实习" },
        ],
      },
    },
  });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  state = send(state, "MAKE_DECISION", { choiceId: "job", rationale: "先把实习做实" });
  let workspace = active(state);
  assert.equal(workspace.decision.choiceName, "直接准备秋招");
  assert.equal(workspace.decisionNodes.length, 1);
  assert.equal(workspace.pendingNodeTitle, true);
  const restored = active(assembleProduct(JSON.parse(JSON.stringify(state))));
  assert.ok(hasInterruptedCard(restored));
  assert.deepEqual(triggerFrom("REQUEST_NEXT_STAGE_CARD", null, restored), {
    type: "choice-confirm", choiceId: "job", choiceLabel: "直接准备秋招", rationale: "先把实习做实",
  });
  const chatLength = workspace.chat.length;
  state = send(state, "APPLY_TURN", {
    revision: String(workspace.revision),
    copilot: { text: "下一步先补时间边界。" },
    nodeTitle: "3月 · 先做实习",
    card: foundation.card,
    tableProposals: [],
  });
  workspace = active(state);
  assert.equal(workspace.chat.length, chatLength);
  assert.equal(workspace.decision, null);
  assert.equal(hasInterruptedCard(workspace), false);
  assert.equal(workspace.decisionNodes[0].title, "春季精力安排");
  assert.equal(workspace.decisionNodes.length, 1);
  assert.equal(workspace.pendingQuestions[0].id, "q1");
  assert.equal(workspace.cells.job.money.status, "满足");
});

test("a cloze answer records a batch without changing comparison judgments", () => {
  let state = send(productState(), "SEND_CHAT", "先说说处境");
  state = send(state, "APPLY_TURN", {
    revision: "1",
    copilot: { text: "可以按这个开一场决策。" },
    foundation,
  });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const before = active(state);
  state = send(state, "ANSWER_CLOZE_STEP", { stepId: "q1", question: "几天？", value: "每周三天" });
  const workspace = active(state);
  assert.equal(workspace.pendingQuestions.length, 0);
  assert.equal(workspace.sources.at(-1).text, "每周三天");
  assert.equal(workspace.cells.study.time.status, before.cells.study.time.status);
  assert.equal(workspace.cells.job.money.status, before.cells.job.money.status);
  assert.equal(workspace.decisionNodes.length, 1);
  assert.equal(workspace.decisionNodes[0].questionBatch.answers[0].value, "每周三天");
  assert.equal(workspace.decision, null);
  assert.equal(workspace.awaitingNextCard, true);
});

test("a cloze set keeps its length after each answer and adds one node when finished", () => {
  const questions = [
    { id: "q1", question: "最早什么时候能开始？", explanation: "时间边界", placeholder: "" },
    { id: "q2", question: "这笔钱能撑多久？", explanation: "承受边界", placeholder: "" },
    { id: "q3", question: "还有哪一层没定？", explanation: "下一层先不选", placeholder: "" },
  ];
  let state = send(productState(), "SEND_CHAT", "先说说处境");
  state = send(state, "APPLY_TURN", {
    revision: "1",
    copilot: { text: "可以按这个开一场决策。" },
    foundation: { ...foundation, card: { kind: "cloze-set", questions } },
  });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  let workspace = active(state);
  assert.equal(workspace.clozeRound.questions.length, 3);
  assert.equal(workspace.cells.study.money.status, "待核实");
  assert.equal(workspace.cells.job.time.status, "待核实");

  state = send(state, "ANSWER_CLOZE_STEP", { stepId: "q1", question: questions[0].question, value: "下个月" });
  workspace = active(state);
  assert.equal(workspace.clozeRound.questions.length, 3);
  assert.equal(workspace.clozeRound.answers.q1, "下个月");
  assert.equal(workspace.pendingQuestions.map((item) => item.id).join(","), "q2,q3");
  assert.equal(workspace.decisionNodes.length, 0);

  state = send(state, "ANSWER_CLOZE_STEP", { stepId: "q2", question: questions[1].question, value: "两个月" });
  state = send(state, "ANSWER_CLOZE_STEP", { stepId: "q3", question: questions[2].question, value: "方向还没定" });
  workspace = active(state);
  assert.equal(workspace.pendingQuestions.length, 0);
  assert.equal(workspace.awaitingNextCard, true);
  assert.equal(workspace.decisionNodes.length, 1);
  state = send(state, "APPLY_TURN", {
    revision: String(workspace.revision),
    copilot: { text: "事实记下了，这一层可以选了。" },
    card: {
      kind: "choice",
      question: "这一层先按哪条推进？",
      explanation: "还没有替你选定。",
      options: [
        { id: "study", label: "先读一年硕士", explanation: "换一次应届身份" },
        { id: "job", label: "直接准备秋招", explanation: "把时间放进实习" },
      ],
    },
  });
  workspace = active(state);
  assert.equal(workspace.awaitingNextCard, false);
  assert.equal(workspace.decisionNodes.length, 1);
  assert.equal(workspace.question, "这一层先按哪条推进？");
});

test("a stage preserves the remaining cards, carries its answers, and reserves question four for confirmation", () => {
  let state = send(productState(), "SEND_CHAT", "先说说处境");
  const apply = (payload) => {
    state = send(state, "APPLY_TURN", {
      revision: String(active(state).revision),
      copilot: { text: "已整理" },
      ...payload,
    });
  };
  const cloze = (...questions) => ({
    kind: "cloze-set",
    questions: questions.map(([id, question]) => ({ id, question })),
  });
  apply({ foundation: { ...foundation, card: cloze(["q1", "每周有几天？"], ["q2", "能投入多少？"]) } });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const stageId = active(state).decisionStage.id;
  state = send(state, "ANSWER_CLOZE_STEP", { stepId: "q1", value: "两天" });
  apply({ card: cloze(["ignored", "这张不能覆盖剩下的问题"]) });
  assert.equal(active(state).pendingQuestions[0].id, "q2");
  state = send(state, "ANSWER_CLOZE_STEP", { stepId: "q2", value: "一万元" });
  apply({ card: cloze(["repeat", "每周有几天"], ["q3", "能接受延期吗？"], ["extra", "多问一题"]) });
  assert.deepEqual(
    active(state).pendingQuestions.map(({ id }) => id),
    ["q3"],
  );
  state = send(state, "ANSWER_CLOZE_STEP", { stepId: "q3", value: "一个月以内" });
  assert.deepEqual(
    snapshotWorkspace(active(state)).decisionStage.answers.map(({ value }) => value),
    ["两天", "一万元", "一个月以内"],
  );
  apply({ card: cloze(["extra", "多问一题"]) });
  assert.equal(active(state).activeCard.purpose, "decision");
  state = send(state, "MAKE_DECISION", { choiceId: "study" });
  apply({ nodeTitle: "当前决定", nextStageTitle: "下一阶段", card: cloze(["q4", "下一步做什么？"]) });
  const work = active(state);
  assert.equal(work.decisionNodes.length, 3);
  assert.deepEqual(
    snapshotWorkspace(work).nodes.map(({ answers }) => answers?.length),
    [2, 1, undefined],
  );
  assert.equal(work.decisionNodes.at(-1).snapshot.decisionStage.answers.length, 3);
  assert.notEqual(work.decisionStage.id, stageId);
  assert.equal(work.activeStepLabel, "下一阶段");
  assert.equal(work.pendingQuestions[0].id, "q4");
});

test("a custom fact choice gets its own node and informs the next request", () => {
  let state = send(productState(), "SEND_CHAT", "我想选择深造方向");
  const card = {
    kind: "choice",
    purpose: "fact",
    custom: true,
    question: "预算是多少？",
    options: [
      { id: "low", label: "10 万以内" },
      { id: "high", label: "10 万以上" },
    ],
  };
  state = send(state, "APPLY_TURN", { revision: "1", copilot: { text: "草案" }, foundation: { ...foundation, card } });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const answer = { choiceId: "__custom__", customValue: "  可先支付 5 万  " };
  const unchanged = send(state, "ANSWER_CHOICE", { choiceId: "__custom__", customValue: " " });
  assert.equal(active(unchanged), active(state));
  state = send(state, "ANSWER_CHOICE", answer);
  const work = active(state);
  assert.equal(work.decisionNodes.length, 1);
  assert.equal(work.decisionNodes[0].questionBatch.answers[0].choiceId, "__custom__");
  assert.deepEqual(triggerFrom("ANSWER_CHOICE", answer, work), {
    type: "choice-answer",
    question: card.question,
    value: "可先支付 5 万",
    answeredAt: work.decisionStage.answers.at(-1).answeredAt,
  });
});

test("a fact batch saves every response together and advances past another fact card", () => {
  let state = send(productState(), "SEND_CHAT", "比较周末班和自学");
  const questions = [
    { id: "q1", focus: "课程覆盖", question: "课程覆盖哪些技能？" },
    { id: "q2", focus: "作品反馈", question: "结课作品由谁点评？" },
    { id: "duplicate", focus: "课程覆盖", question: "从大纲上看有哪些技能？" },
  ];
  state = send(state, "APPLY_TURN", {
    revision: "1",
    copilot: { text: "草案" },
    foundation: { ...foundation, card: { kind: "cloze-set", questions } },
  });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const before = active(state);
  assert.deepEqual(
    before.pendingQuestions.map(({ id }) => id),
    ["q1", "q2"],
  );
  const answers = [
    { stepId: "q1", value: "Excel、SQL 和可视化" },
    { stepId: "q2", value: "老师会点评" },
  ];
  assert.equal(active(send(state, "ANSWER_QUESTION_BATCH", { answers: answers.slice(0, 1) })), before);
  state = send(state, "ANSWER_QUESTION_BATCH", { answers });
  const work = active(state);
  assert.equal(work.revision, before.revision + 1);
  assert.equal(work.pendingQuestions.length, 0);
  assert.equal(work.decisionNodes.length, 1);
  assert.deepEqual(triggerFrom("ANSWER_QUESTION_BATCH", { answers }, work), {
    type: "fact-batch",
    answers: questions
      .slice(0, 2)
      .map(({ question, focus }, index) => ({ question, focus, value: answers[index].value, answeredAt: work.decisionStage.answers[index].answeredAt })),
  });
  state = send(state, "APPLY_TURN", {
    revision: String(work.revision),
    copilot: { text: "下一步" },
    card: { kind: "cloze-set", questions: [{ id: "another", question: "先从哪个技能开始练？" }] },
  });
  assert.equal(active(state).activeCard.purpose, "decision");
});

test("redoing a saved batch reopens its original questions and creates a sibling without later answers", () => {
  const firstCard = {
    kind: "cloze-set",
    title: "课程与反馈",
    questions: [
      { id: "q1", question: "课程覆盖哪些技能？" },
      { id: "q2", question: "结课作品由谁点评？" },
    ],
  };
  let state = send(productState(), "SEND_CHAT", "比较周末班和自学");
  state = send(state, "APPLY_TURN", {
    revision: "1",
    copilot: { text: "草案" },
    foundation: { ...foundation, guided: true, card: firstCard },
  });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  state = send(state, "APPLY_TURN", { revision: String(active(state).revision), card: firstCard });
  state = send(state, "ANSWER_QUESTION_BATCH", {
    answers: [
      { stepId: "q1", value: "SQL" },
      { stepId: "q2", value: "老师" },
    ],
  });
  const first = active(state).decisionNodes[0];
  assert.equal(first.title, firstCard.title);
  assert.equal(first.parentId, null);
  assert.equal(snapshotWorkspace(active(state)).decisionRounds, 1);
  assert.ok(hasInterruptedCard(active(state)));
  assert.equal(triggerFrom("REQUEST_NEXT_STAGE_CARD", null, active(state)).answers.length, 2);
  state = send(state, "APPLY_TURN", {
    revision: String(active(state).revision),
    card: {
      kind: "choice",
      purpose: "fact",
      question: "每周能投入几个晚上？",
      options: [
        { id: "two", label: "两晚" },
        { id: "three", label: "三晚" },
      ],
    },
  });
  state = send(state, "ANSWER_CHOICE", { choiceId: "two" });
  const second = active(state).decisionNodes.at(-1);
  assert.equal(second.parentId, first.id);
  assert.equal(snapshotWorkspace(active(state)).decisionRounds, 2);

  state = send(state, "BEGIN_DECISION_DRAFT", { nodeId: first.id });
  const replay = active(state);
  assert.equal(replay.headDecisionId, null);
  assert.deepEqual(
    replay.pendingQuestions.map(({ id }) => id),
    ["q1", "q2"],
  );
  assert.deepEqual(
    replay.batchReplay.answers.map(({ value }) => value),
    ["SQL", "老师"],
  );
  assert.deepEqual(replay.decisionStage.answers, []);
  assert.deepEqual(replay.sources, []);
  assert.deepEqual(snapshotWorkspace(replay).nodes, []);
  assert.equal(snapshotWorkspace(replay).decisionRounds, 0);
  state = send(state, "ANSWER_QUESTION_BATCH", {
    answers: [
      { stepId: "q1", value: "Python" },
      { stepId: "q2", value: "老师" },
    ],
  });
  const fork = active(state);
  assert.equal(fork.decisionNodes.length, 3);
  assert.equal(fork.decisionNodes.at(-1).parentId, first.parentId);
  assert.deepEqual(fork.decisionNodes.slice(0, 2), [first, second]);
  assert.deepEqual(
    snapshotWorkspace(fork).nodes[0].answers.map(({ value }) => value),
    ["Python", "老师"],
  );
  assert.equal(Object.hasOwn(snapshotWorkspace(fork).nodes[0], "wrapUp"), false);

  state = send(state, "SWITCH_TO_NODE_BRANCH", { nodeId: first.id });
  assert.equal(active(state).headDecisionId, second.id);
  assert.equal(snapshotWorkspace(active(state)).decisionRounds, 2);
  assert.equal(active(state).awaitingNextCard, true);
  assert.equal(active(state).batchReplay, null);
  assert.deepEqual(
    active(state).sources.map(({ text }) => text),
    ["SQL", "老师", "两晚"],
  );
});

test("a confirmed wrap-up remains in history when a waiting decision resumes", () => {
  let state = send(productState(), "SEND_CHAT", "我想选择深造方向");
  state = send(state, "APPLY_TURN", { revision: "1", copilot: { text: "草案" }, foundation });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  assert.deepEqual(send(state, "REQUEST_WRAP_UP"), state);
  const markdown = "## 当前进展\n等待奖学金消息";
  state = send(state, "APPLY_TURN", {
    revision: String(active(state).revision),
    copilot: { text: "纪要已整理" },
    wrapUp: { state: "waiting", markdown, reviewCondition: "奖学金公布" },
  });
  assert.equal(active(state).closure.status, "draft");
  state = send(state, "CONFIRM_WRAP_UP", { state: "waiting", markdown, reviewCondition: "奖学金公布" });
  const confirmed = active(state);
  assert.equal(confirmed.closure.status, "waiting");
  assert.equal(confirmed.decisionNodes.at(-1).snapshot.closure.markdown, markdown);
  state = send(state, "RESUME_WRAP_UP");
  const resumed = active(state);
  assert.equal(resumed.closure, null);
  assert.equal(resumed.draftBaseId, confirmed.headDecisionId);
  assert.deepEqual(resumed.decisionNodes, confirmed.decisionNodes);
  assert.equal(snapshotWorkspace(resumed).nodes.at(-1).wrapUp.reviewCondition, "奖学金公布");
  const branched = active(send(state, "RESUME_WRAP_UP", { nodeId: confirmed.headDecisionId }));
  assert.equal(branched.draftBaseId, confirmed.headDecisionId);
  assert.deepEqual(branched.decisionNodes, confirmed.decisionNodes);
});

test("a saved automatic summary suspends this branch and the second one closes it", () => {
  let state = send(productState(), "SEND_CHAT", "我想选择深造方向");
  state = send(state, "APPLY_TURN", { revision: "1", copilot: { text: "草案" }, foundation });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const initialCard = active(state).activeCard;
  const applySummary = (final) => {
    state = send(state, "APPLY_TURN", {
      revision: String(active(state).revision),
      copilot: { text: "已整理纪要" },
      wrapUp: { state: "ready", markdown: "## 当前进展\n先核实每周时间。" },
      automaticWrapUp: { final },
    });
  };
  state = send(state, "SEND_CHAT", { text: "这题怎么想？", advice: true });
  assert.equal(snapshotWorkspace(active(state)).decisionRounds, 0);
  for (const text of ["一周只能三天。", "我准备先问带教。", "先按可投入的时间决定。"]) {
    state = send(state, "SEND_CHAT", text);
  }
  const beforeExport = snapshotWorkspace(active(state));
  assert.equal(beforeExport.decisionRounds, 3);
  assert.deepEqual(snapshotWorkspace(active(send(state, "REQUEST_WRAP_UP"))), beforeExport);
  applySummary(false);
  const firstId = active(state).headDecisionId;
  assert.equal(active(state).closure.status, "closed");
  assert.equal(snapshotWorkspace(active(state)).nodes[0].wrapUp.automatic, true);
  assert.deepEqual(send(state, "SEND_CHAT", "刚才不算"), state);
  assert.deepEqual(send(state, "RESUME_WRAP_UP", { nodeId: firstId }), state);
  state = send(state, "RESUME_WRAP_UP");
  assert.equal(active(state).closure, null);
  assert.deepEqual(active(state).activeCard, initialCard);
  assert.equal(snapshotWorkspace(active(state)).decisionRounds, 3);
  state = send(state, "SEND_CHAT", "还有奖学金的条件需要记下。");
  applySummary(true);
  assert.equal(active(state).closure.final, true);
  assert.equal(active(state).decisionNodes.length, 2);
  assert.equal(snapshotWorkspace(active(state)).decisionRounds, 4);
  assert.deepEqual(send(state, "RESUME_WRAP_UP"), state);
  assert.deepEqual(send(state, "RESUME_WRAP_UP", { nodeId: firstId }), state);
  assert.deepEqual(send(state, "SEND_CHAT", "继续追问"), state);
});

test("reload at the round boundary restores summary generation before accepting a new round", () => {
  let state = send(productState(), "SEND_CHAT", "我想选择学习路径");
  state = send(state, "APPLY_TURN", { revision: "1", copilot: { text: "草案" }, foundation });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  for (let round = 1; round <= 14; round++) state = send(state, "SEND_CHAT", `第 ${round} 轮补充`);
  state = assembleProduct(JSON.parse(JSON.stringify(state)));
  assert.equal(snapshotWorkspace(active(state)).decisionRounds, 14);
  assert.deepEqual(send(state, "SEND_CHAT", "多发一轮"), state);
  const recovering = active(send(state, "REQUEST_NEXT_STAGE_CARD"));
  assert.notEqual(recovering.revision, active(state).revision);
  assert.deepEqual(triggerFrom("REQUEST_NEXT_STAGE_CARD", null, recovering), { type: "resume" });
});

test("an archived space is not the one that opens", () => {
  const saved = productState();
  const stored = {
    version: 12,
    activeWorkspaceId: "ws-live",
    memory: saved.memory,
    drive: saved.drive,
    workspaces: saved.workspaces.map((workspace) =>
      workspace.id === "ws-live" ? { ...workspace, archived: true } : workspace,
    ),
  };
  const onlyArchived = assembleProduct(stored);
  assert.notEqual(onlyArchived.activeWorkspaceId, "ws-live");
  const opened = onlyArchived.workspaces.find((workspace) => workspace.id === onlyArchived.activeWorkspaceId);
  assert.equal(opened.showcase, undefined);
  assert.notEqual(opened.id, "ws-live");
  assert.ok(!opened.archived);

  stored.workspaces.push({
    ...saved.workspaces.find((workspace) => workspace.id === "ws-live"),
    id: "workspace-open",
    archived: false,
    title: "还能继续",
  });
  const withOpen = assembleProduct(stored);
  assert.equal(withOpen.activeWorkspaceId, "workspace-open");
});

test("an owned space can be archived and restored", () => {
  let state = productState();
  const id = state.activeWorkspaceId;
  const showcase = state.workspaces.find((workspace) => workspace.showcase);
  assert.equal(send(state, "ARCHIVE_WORKSPACE", showcase.id), state);
  state = send(state, "ARCHIVE_WORKSPACE", id);
  const parked = state.workspaces.find((workspace) => workspace.id === id);
  assert.equal(parked.archived, true);
  assert.notEqual(state.activeWorkspaceId, id);
  const frozen = send({ ...state, activeWorkspaceId: id }, "SEND_CHAT", "还想改一句");
  assert.equal(frozen.workspaces.find((workspace) => workspace.id === id).chat.length, parked.chat.length);
  state = send(state, "RESTORE_WORKSPACE", id);
  assert.equal(state.activeWorkspaceId, id);
  assert.equal(state.workspaces.find((workspace) => workspace.id === id).archived, false);
});

test("a board stays with the workspace when a later turn does not redraw it", () => {
  let state = send(productState(), "SEND_CHAT", "先说说处境");
  state = send(state, "APPLY_TURN", {
    revision: "1",
    copilot: { text: "可以按这个开一场决策。" },
    foundation,
    board: { title: "两条路的拉力", document: "<svg id='fork'></svg>" },
  });
  assert.equal(active(state).board.title, "两条路的拉力");
  assert.equal(active(state).board.supplement, true);
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  assert.equal(active(state).board.document, "<svg id='fork'></svg>");
  state = send(state, "SEND_CHAT", "再补充一点");
  state = send(state, "APPLY_TURN", {
    revision: String(active(state).revision),
    copilot: { text: "先看时间。" },
    board: { title: "空的", document: "不是标记" },
  });
  assert.equal(active(state).board.title, "两条路的拉力");
  assert.equal(active(state).board.document, "<svg id='fork'></svg>");
});

test("a late visualization follows the matching foundation before or after opening", () => {
  let state = send(productState(), "SEND_CHAT", "先说说处境");
  state = send(state, "APPLY_TURN", {
    revision: "1",
    copilot: { text: "可以按这个开一场决策。" },
    foundation,
  });
  const insightId = active(state).chat.at(-1).insight.id;
  const artifact = {
    revision: "1",
    foundation: true,
    visualization: { module: "chart", mode: "static", title: "时间边界", criterionIds: ["time"] },
  };
  const beforeOpen = send(state, "APPLY_VISUALIZATION", artifact);
  assert.equal(active(beforeOpen).visualization, undefined);
  assert.deepEqual(active(send(beforeOpen, "ACCEPT_INSIGHT", insightId)).visualization, artifact.visualization);

  const opened = send(state, "ACCEPT_INSIGHT", insightId);
  const afterOpen = send(opened, "APPLY_VISUALIZATION", artifact);
  assert.deepEqual(active(afterOpen).visualization, artifact.visualization);
  assert.equal(active(afterOpen).chat.length, active(opened).chat.length);

  const newer = send(opened, "SEND_CHAT", "我有新的信息");
  assert.equal(active(send(newer, "APPLY_VISUALIZATION", artifact)).visualization, null);
});

test("asking xiaojing keeps the current choice and marks the recommended option", () => {
  let state = send(productState(), "SEND_CHAT", "实习要不要离开");
  const card = {
    kind: "choice",
    purpose: "decision",
    custom: true,
    question: "你打算怎么走？",
    explanation: "两种走法的取舍。",
    options: [
      { id: "quit", label: "先离职再找", explanation: "先离开。" },
      { id: "stay", label: "在职边做边找", explanation: "同时找下一段。" },
    ],
  };
  state = send(state, "APPLY_TURN", { revision: "1", copilot: { text: "草案" }, foundation: { ...foundation, card } });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const text = "「你打算怎么走？」这一题我不会选，想问问你的意见。";
  assert.equal(triggerFrom("SEND_CHAT", { text, advice: true }, active(state)).advice, true);
  state = send(state, "SEND_CHAT", { text, advice: true });
  const asked = active(state);
  assert.equal(asked.chat.at(-1).who, "you");
  assert.equal(asked.chat.at(-1).text, text);
  state = send(state, "APPLY_TURN", {
    revision: String(asked.revision),
    speak: true,
    advice: true,
    researchOnly: true,
    copilot: { text: "先边做边找，存款还没核实。" },
    recommendation: { optionId: "stay" },
    card: { kind: "choice", question: "不该换掉当前这题", options: card.options },
  });
  const next = active(state);
  assert.equal(next.question, "你打算怎么走？");
  assert.equal(next.activeCard.options[1].id, "stay");
  assert.deepEqual(next.choiceAdvice, { question: "你打算怎么走？", optionId: "stay" });
  assert.match(next.chat.at(-1).text, /边做边找/);
});

test("a closed decision ignores a late orchestration result", () => {
  let state = send(productState(), "SEND_CHAT", "我想选择深造方向");
  state = send(state, "APPLY_TURN", { revision: "1", copilot: { text: "草案" }, foundation });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  const markdown = "## 当前进展\n先记下来";
  state = send(state, "APPLY_TURN", {
    revision: String(active(state).revision),
    copilot: { text: "纪要已整理" },
    wrapUp: { state: "ready", markdown },
  });
  state = send(state, "CONFIRM_WRAP_UP", { state: "ready", markdown });
  const closed = active(state);
  assert.equal(closed.closure.status, "closed");
  const late = send(state, "APPLY_TURN", {
    revision: String(closed.revision),
    speak: true,
    copilot: {
      text: "这句不该写进已经收尾的决策。",
      sources: [{ id: "late", title: "迟到来源", kind: "网页", date: "2026-01-01", text: "不该写入", url: "" }],
    },
    tableProposals: [{ op: "add-candidate", candidate: { label: "新选项" } }],
  });
  assert.equal(active(late), closed);
});

test("restoring another branch drops advice that belonged to the previous one", () => {
  let state = send(productState(), "SEND_CHAT", "实习要不要离开");
  const card = {
    kind: "choice",
    purpose: "fact",
    question: "你打算怎么走？",
    options: [
      { id: "quit", label: "先离职" },
      { id: "stay", label: "边做边找" },
    ],
  };
  state = send(state, "APPLY_TURN", { revision: "1", copilot: { text: "草案" }, foundation: { ...foundation, card } });
  state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
  state = send(state, "ANSWER_CHOICE", { choiceId: "stay" });
  const nodeId = active(state).decisionNodes.at(-1).id;
  const advised = {
    ...state,
    workspaces: state.workspaces.map((workspace) =>
      workspace.id === state.activeWorkspaceId
        ? {
            ...workspace,
            choiceAdvice: { question: "你打算怎么走？", optionId: "stay" },
            clozeAdvice: [{ stepId: "q1", question: "旧建议" }],
            guidancePending: true,
            branchDrafts: {
              ...(workspace.branchDrafts || {}),
              [nodeId]: { question: "暂存题", formed: true, closure: null },
            },
          }
        : workspace,
    ),
  };
  const switched = active(send(advised, "SWITCH_TO_NODE_BRANCH", { nodeId }));
  assert.equal(switched.choiceAdvice, null);
  assert.equal(switched.clozeAdvice, null);
  assert.equal(switched.guidancePending, false);
  const reopened = active(send(advised, "ACTIVATE_BRANCH_DRAFT", { baseNodeId: nodeId }));
  assert.equal(reopened.question, "暂存题");
  assert.equal(reopened.choiceAdvice, null);
  assert.equal(reopened.clozeAdvice, null);
  assert.equal(reopened.guidancePending, false);
  const viewed = workspaceAtDecision(
    advised.workspaces.find((workspace) => workspace.id === advised.activeWorkspaceId),
    nodeId,
  );
  assert.equal(viewed.choiceAdvice, null);
  assert.equal(viewed.clozeAdvice, null);
  assert.equal(viewed.guidancePending, false);
});

test("a stale memory edit does not replace entries imported under a newer revision", () => {
  const state = productState();
  const revision = state.memoryProfile?.revision ?? 0;
  const imported = send(state, "UPDATE_MEMORY_PROFILE", {
    operation: "import",
    revision,
    entries: [{ section: "偏好", text: "简历里新增的一条偏好" }],
  });
  assert.equal(imported.memoryProfile.revision, revision + 1);
  const stale = send(imported, "UPDATE_MEMORY_PROFILE", {
    operation: "edit",
    revision,
    edits: [{ operation: "add", section: "偏好", text: "这次编辑不该写上" }],
  });
  assert.equal(stale, imported);
});

test("旧工作区再次查到同一网页时补充原文，不改变来源 ID 或旧快照", () => {
  const source = { id: "source-1", title: "招生公告", url: "https://example.edu.cn/", kind: "公开网页", text: "摘要" };
  const old = { sources: [source] };
  const enriched = { ...source, excerpt: "原文节选", sourceType: "官方原始资料" };
  const next = mergeSources(old, [enriched]);
  assert.deepEqual(next.sources, [enriched]);
  assert.equal(old.sources[0].excerpt, undefined);
  assert.equal(mergeSources(next, [enriched]), next);
  assert.equal(snapshotWorkspace(next).sources[0].excerpt, "原文节选");
});

test("direct entry keeps the original chat and does not add a turn", () => {
  const state = send(productState(), "SEND_CHAT", "准备产品实习");
  const w = active(state);
  const trigger = triggerFrom("SEND_CHAT", { text: "准备产品实习", openPanel: true }, w);
  assert.equal(trigger.openPanel, true);
  const next = active(send(state, "APPLY_TURN", { revision: "1", foundation, openPanel: true }));
  assert.equal(next.formed, true);
  assert.deepEqual(next.chat, w.chat);
  assert.equal(next.coldStartTurns, 1);
});

test("opening evidence survives both panel entry paths without preempting guide-start", () => {
  const source = { id: "public-1", kind: "公开网页", title: "招聘", url: "https://jobs.example.org/", text: "岗位职责" };
  for (const openPanel of [true, false]) {
    let state = send(productState(), "SEND_CHAT", "准备产品实习");
    state = send(state, "APPLY_TURN", {
      revision: "1", openPanel,
      copilot: { text: "草案已整理", sources: [source] },
      foundation: { ...foundation, guided: true, card: null },
    });
    if (!openPanel) state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
    assert.equal(active(state).activeCard, null);
    assert.equal(active(state).guidancePending, true);
    assert.equal(snapshotWorkspace(active(state)).sources[0].id, source.id);
    assert.equal(active(state).background?.status, undefined);
  }
});

test("time metadata travels only on the active branch and survives the recent chat limit", () => {
  const createdAt = "2026-12-03T02:00:00Z";
  const state = send(productState(), "SEND_CHAT", "明年3月面试");
  const w = active(state);
  assert.ok(Number.isFinite(Date.parse(w.chat.at(-1).sentAt)));
  const snapshot = snapshotWorkspace({
    ...w, createdAt, headDecisionId: "a",
    decisionNodes: [{id:"a",title:"当前分支",confirmedAt:createdAt},{id:"b",title:"其他分支",confirmedAt:"2026-12-07T00:00:00Z"}],
    chat:[{who:"you",text:"私密项目明年3月面试",sentAt:createdAt},...Array.from({length:12},()=>w.chat.at(-1))],
  });
  assert.equal(snapshot.createdAt,createdAt);
  assert.equal(snapshot.nodes.length,1);
  assert.equal(snapshot.nodes[0].confirmedAt,createdAt);
  assert.equal(snapshot.chat.at(-1).sentAt,w.chat.at(-1).sentAt);
  assert.deepEqual(snapshot.timeMentions,[{sentAt:createdAt,expression:"明年3月"}]);
  assert.ok(!JSON.stringify(snapshot).includes("私密项目"));
});

test("both entry paths wait for the shared panel result and avoid a second canvas job", () => {
  for (const openPanel of [true, false]) {
    let state = send(productState(), "SEND_CHAT", "实习方向");
    const draft = { ...foundation, goal: openPanel ? "" : foundation.goal, guided: true, initialPanel: true, instantCard: true };
    state = send(state, "APPLY_TURN", { revision: "1", openPanel, copilot: { text: "草案" }, foundation: draft });
    if (!openPanel) state = send(state, "ACCEPT_INSIGHT", active(state).chat.at(-1).insight.id);
    assert.equal(active(state).pendingQuestions.length, 0);
    state = send(state, "START_DECISION_GUIDANCE");
    const before = active(state);
    assert.deepEqual(triggerFrom("START_DECISION_GUIDANCE", null, before), { type: "guide-start", initialPanel: true });
    const source = { id: "s", url: "https://example.org/job", title: "公告", kind: "网页", text: "岗位内容" };
    const suggestion = { candidateId: "study", criterionId: "time", text: "初步比较", refs: ["s"] };
    const canvas = { template: "matrix", version: 2, preliminary: [suggestion], consulted: ["s"] };
    const response = { revision: String(before.revision), card: foundation.card, initialCanvas: canvas,
      copilot: { text: "已整理", sources: [source] } };
    assert.equal(active(send(state, "APPLY_TURN", { ...response, revision: "0" })), before);
    const next = active(send(state, "APPLY_TURN", response));
    assert.equal(next.initialPanelPending, false);
    assert.equal(next.pendingQuestions[0].id, "q1");
    assert.equal(next.canvasAnalyzedTurn, canvasInputKey(snapshotWorkspace(next), ""));
    assert.equal(next.canvasDirty, false);
    assert.deepEqual(next.cells, before.cells);
    const cell = canvasView(next, next.decisionCanvas).rows[0].cells[0];
    assert.equal(cell.basis, "inference");
    assert.deepEqual(cell.refs, ["s"]);
    assert.equal(cell.text, "初步比较");
  }
});

test("instant opening card survives late evidence and rejects stale versions", () => {
  let state = send(productState(), "SEND_CHAT", "读研还是直接秋招");
  const draft = { ...foundation, guided: true, instantCard: true };
  const turn = { revision: "1", copilot: { text: "草案" }, foundation: draft };
  state = send(state, "APPLY_TURN", turn);
  const msg = active(state).chat.at(-1);
  state = send(state, "ACCEPT_INSIGHT", msg.insight.id);
  assert.equal(active(state).guidancePending, false);
  assert.equal(active(state).pendingQuestions[0].id, "q1");
  const evidence = { ...turn, copilot: { sources: [{ id: "web1", title: "学校", url: "https://example.org/" }] } };
  const stale = send(state, "OPENING_EVIDENCE", { ...evidence, revision: "0" });
  assert.equal(active(stale), active(state));
  const next = active(send(state, "OPENING_EVIDENCE", evidence));
  assert.ok(next.sources.some((s) => s.id === "web1"));
  assert.equal(next.chat.length, active(state).chat.length);
  assert.equal(next.pendingQuestions, active(state).pendingQuestions);
});
