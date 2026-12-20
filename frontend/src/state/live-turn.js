import { coldTurns, maxColdTurns } from "../chat/cold-start.js";
import { decisionSnapshot } from "../lib/decision-history.js";
import {
  automaticWrapUpDue,
  confirmedOnBranch,
  currentDecisionStage,
  decisionRoundCount,
  questionBatchTitle,
  questionLimit,
} from "../lib/decision-stage.js";
import { coldReply, formColdDemo } from "../lib/demo-cold.js";
import { thesisReply } from "../lib/demo-thesis.js";
import { internReply } from "../lib/demo-intern.js";
import { makeId, date, clone, autoSummary, stashActiveDraft, event, draftSignature, isSameDraft } from "./workspace.js";
import {
  cardFields,
  formFoundation,
  proposalInsight,
  addProposedCandidate,
  addProposedCriterion,
} from "./foundation.js";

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

export function applyInsight(w, apply, sourceText) {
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
  const candidate = w.candidates.find((c) => c.name === apply.candidateName || c.id === apply.candidateId);
  const criterion = w.criteria.find((c) => c.name === apply.criterionName || c.id === apply.criterionId);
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
export function mergeSources(workspace, incoming) {
  if (!incoming?.length) return workspace;
  const known = new Set((workspace.sources || []).map(({ id }) => id));
  const added = [];
  for (const source of incoming || []) {
    if (!source?.id || known.has(source.id)) continue;
    known.add(source.id);
    added.push(source);
  }
  // 同一网页再次被读到时补齐原文和类型，旧引用仍使用原来的 ID。
  const updates = new Map((incoming || []).filter((s) => s?.excerpt || s?.sourceType).map((s) => [s.id, s]));
  let changed = false;
  const existing = (workspace.sources || []).map((source) => {
    const update = updates.get(source.id);
    if (!update) return source;
    const excerpt = !source.excerpt && update.excerpt;
    const sourceType = (!source.sourceType || source.sourceType === "未知") && update.sourceType;
    if (!excerpt && (!sourceType || sourceType === source.sourceType)) return source;
    changed = true;
    return { ...source, ...(excerpt && { excerpt }), ...(sourceType && { sourceType }) };
  });
  return changed || added.length ? { ...workspace, sources: [...existing, ...added] } : workspace;
}

export function applyResearchEvidence(workspace, insight) {
  const { candidateId, criterionId, cellSummary } = insight.apply;
  if (
    !workspace.candidates.some(({ id }) => id === candidateId) ||
    !workspace.criteria.some(({ id }) => id === criterionId)
  )
    return workspace;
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

export function isLiveWorkspace(workspace) {
  if (!workspace || workspace.showcase || workspace.demoScenario) return false;
  return !scriptedWorkspaceIds.has(workspace.id);
}

export function canStartDecisionGuidance(workspace) {
  if (
    !isLiveWorkspace(workspace) ||
    !workspace.formed ||
    workspace.archived ||
    workspace.closure ||
    automaticWrapUpDue(workspace)
  )
    return false;
  if (workspace.guidancePending) return true;
  if (workspace.decision || workspace.decisionNodes?.length || currentDecisionStage(workspace).answers.length)
    return false;
  if (workspace.guided) return workspace.background?.status === "ready" && !workspace.background.version;
  return workspace.activeCard?.kind === "choice" && workspace.activeCard.purpose !== "fact";
}

export function chatLine(who, text, insight) {
  return {
    id: makeId("chat"),
    sentAt: new Date().toISOString(),
    who,
    steps: [],
    text,
    ...(insight ? { insight } : {}),
  };
}

export function applyTableProposals(workspace, proposals) {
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

export function mergeBackground(previous, incoming) {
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

export function appendOrchestration(
  workspace,
  { text, sources, citedIds, evidenceProposal, proposals, foundation, speak, visualization },
) {
  const collected = mergeSources(workspace, sources);
  let next = collected.formed ? applyTableProposals(collected, proposals) : collected;
  const messages = [];
  const citations = citedIds?.length ? { citedIds } : {};
  if (!workspace.formed && foundation) {
    // 刚收起过一份基本相同的草案：这一份不整卡弹出，只在输入框上方留一条可点开的提示。
    const quiet =
      isSameDraft(workspace.foundationDismissed, draftSignature(foundation)) && coldTurns(workspace) < maxColdTurns;
    const message = chatLine("ai", text, {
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
    });
    messages.push({ ...message, ...citations });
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
        pending.consultedSources = (sources || []).filter(
          ({ id }) => (evidenceProposal.consultedSourceIds || []).includes(id) && !selectedIds.has(id),
        );
        next = applyResearchEvidence(next, pending);
      }
    }
    messages.push({ ...chatLine("ai", text), ...citations });
  }
  if (!messages.length) return next;
  return { ...next, chat: [...(next.chat || []), ...messages] };
}

export function retitleHead(workspace, title) {
  if (!title || !workspace.headDecisionId) return workspace;
  return {
    ...workspace,
    decisionNodes: (workspace.decisionNodes || []).map((node) =>
      node.id === workspace.headDecisionId && !node.questionBatch ? { ...node, title } : node,
    ),
  };
}

export function appendQuestionNode(workspace, batch) {
  const parentId = workspace.draftBaseId || workspace.headDecisionId || null;
  const next = { ...workspace, batchReplay: null, decisionRounds: decisionRoundCount(workspace) + 1 };
  const node = {
    id: makeId("decision"),
    parentId,
    date: date(),
    confirmedAt: new Date().toISOString(),
    origin: "confirmed",
    title: questionBatchTitle(batch.card, workspace.activeStepLabel || "当前推进"),
    questionBatch: batch,
    snapshot: decisionSnapshot(next),
  };
  return {
    ...next,
    decisionNodes: [...(workspace.decisionNodes || []), node],
    headDecisionId: node.id,
    draftBaseId: node.id,
  };
}

export function saveWrapUp(workspace, closure) {
  const next = { ...workspace, closure, decisionRounds: decisionRoundCount(workspace), awaitingNextCard: false };
  const node = {
    id: makeId("decision"),
    parentId: workspace.draftBaseId || workspace.headDecisionId || null,
    title: closure.status === "waiting" ? "待回看 · 纪要" : closure.final ? "最终决策纪要" : "决策纪要",
    date: closure.date,
    confirmedAt: new Date().toISOString(),
    origin: "confirmed",
    snapshot: decisionSnapshot(next),
  };
  return {
    ...next,
    decisionNodes: [...(workspace.decisionNodes || []), node],
    headDecisionId: node.id,
    draftBaseId: node.id,
  };
}

export function replayQuestionNode(workspace, node) {
  const { card, priorStage, sourceIds = [], priorOptions } = node.questionBatch;
  const snap = clone(node.snapshot);
  const sources = new Set(sourceIds);
  return {
    ...workspace,
    ...snap,
    ...cardFields(card),
    decisionRounds: snap.decisionRounds == null ? undefined : Math.max(0, snap.decisionRounds - 1),
    closure: null,
    decision: null,
    cardSnapshot: undefined,
    pendingNodeTitle: false,
    choiceAdvice: null,
    clozeAdvice: null,
    guidancePending: false,
    stageGuide: snap.stageGuide ?? null,
    decisionCanvas: snap.decisionCanvas ?? null,
    visualization: snap.visualization ?? null,
    background: snap.background ?? null,
    stage: "evidence",
    activeStepLabel: node.title,
    sources: (snap.sources || []).filter(({ id }) => !sources.has(id)),
    ...priorOptions,
    decisionStage: priorStage,
    batchReplay: { nodeId: node.id, answers: node.questionBatch.answers },
    headDecisionId: node.parentId || null,
    draftBaseId: node.parentId || null,
    branchDrafts: stashActiveDraft(workspace),
    revision: (workspace.revision || 0) + 1,
  };
}

export function commitLiveChoice(workspace, { choiceId, choiceName, rationale, question, scope }) {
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
    history: [event(`确认决策：${choiceName}`, rationale || choiceName, "拐点"), ...(workspace.history || [])],
  };
}

export function answerLiveCloze(workspace, payload) {
  const queue = workspace.pendingQuestions || [];
  const step = queue[0];
  const cleanVal = String(payload?.value || "").trim();
  if (!step || step.id !== payload?.stepId || !cleanVal || workspace.closure) return workspace;
  const roundQuestions = workspace.clozeRound?.questions?.length ? workspace.clozeRound.questions : queue;
  const answers = { ...(workspace.clozeRound?.answers || {}), [step.id]: cleanVal };
  const stage = currentDecisionStage(workspace);
  const remaining = currentDecisionStage(workspace).answers.length >= questionLimit - 2 ? [] : queue.slice(1);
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
  return appendQuestionNode(
    {
      ...recorded,
      awaitingNextCard: true,
      activeCard: null,
      question: "",
      questionHint: "",
    },
    {
      card: workspace.activeCard || { kind: "cloze-set", questions: roundQuestions },
      answers: roundQuestions
        .filter(({ id }) => answers[id])
        .map(({ id, question, focus }) => ({
          stepId: id,
          question,
          value: answers[id],
          ...(focus && { focus }),
        })),
      priorStage: {
        ...stage,
        answers: stage.answers.slice(0, Math.max(0, stage.answers.length - (sourceIds.length - 1))),
      },
      sourceIds,
    },
  );
}

export function answerLiveBatch(workspace, payload) {
  const questions = workspace.pendingQuestions || [];
  const stage = currentDecisionStage(workspace);
  if (
    workspace.closure ||
    !questions.length ||
    questions.length > questionLimit - 1 - stage.answers.length ||
    !Array.isArray(payload?.answers) ||
    payload.answers.length !== questions.length
  )
    return workspace;
  const submitted = new Map(
    payload.answers.map(({ stepId, value, choiceId }) => [
      stepId,
      {
        value: String(value || "")
          .trim()
          .slice(0, 1000),
        choiceId,
      },
    ]),
  );
  if (questions.some(({ id }) => !submitted.get(id)?.value)) return workspace;

  const answeredAt = new Date().toISOString();
  const entries = questions.map(({ id, question, focus }) => {
    const { value } = submitted.get(id);
    return { question, value, answeredAt, ...(focus && { focus }) };
  });
  const sources = entries.map(({ question, value }) => ({
    id: makeId("source"),
    title: question,
    kind: "个人核实",
    date: date(),
    text: value,
  }));
  return appendQuestionNode(
    {
      ...workspace,
      revision: (workspace.revision || 0) + 1,
      decisionStage: { ...stage, answers: [...stage.answers, ...entries], factBatchSubmitted: true },
      sources: [...(workspace.sources || []), ...sources],
      history: [...sources.map(({ title, text }) => event(title, text)), ...(workspace.history || [])],
      clozeRound: {
        questions: workspace.clozeRound?.questions || questions,
        answers: {
          ...workspace.clozeRound?.answers,
          ...Object.fromEntries(questions.map(({ id }, index) => [id, entries[index].value])),
        },
      },
      pendingQuestions: [],
      awaitingNextCard: true,
      activeCard: null,
      question: "",
      questionHint: "",
    },
    {
      card: workspace.activeCard || { kind: "cloze-set", questions },
      answers: questions.map(({ id }, index) => ({
        stepId: id,
        ...entries[index],
        choiceId: submitted.get(id).choiceId,
      })),
      priorStage: stage,
      sourceIds: sources.map(({ id }) => id),
    },
  );
}

export function recordStageAnswer(workspace, question, value, source, details = {}) {
  const stage = currentDecisionStage(workspace);
  return {
    ...workspace,
    revision: (workspace.revision || 0) + 1,
    decisionStage: {
      ...stage,
      ...details.stage,
      answers: [...stage.answers, { question, value, answeredAt: new Date().toISOString(), ...(details.focus && { focus: details.focus }) }].slice(
        0,
        questionLimit,
      ),
    },
    sources: [...(workspace.sources || []), source],
  };
}

export function answerLiveChoice(workspace, payload) {
  const card = workspace.activeCard;
  if (workspace.closure || card?.kind !== "choice" || card.purpose !== "fact") return workspace;
  const choice = card.options.find(({ id }) => id === payload?.choiceId);
  const value = choice?.label || (card.custom && payload?.choiceId === "__custom__" ? payload.customValue?.trim() : "");
  if (!value) return workspace;
  const source = { id: makeId("source"), title: card.question, kind: "个人核实", date: date(), text: value };
  return appendQuestionNode(
    {
      ...recordStageAnswer(workspace, card.question, value, source, {
        focus: card.focus,
        stage: { factBatchSubmitted: true },
      }),
      ...cardFields(null),
      question: "",
      awaitingNextCard: true,
    },
    {
      card,
      answers: [
        { question: card.question, value, choiceId: payload.choiceId, ...(card.focus && { focus: card.focus }) },
      ],
      priorStage: currentDecisionStage(workspace),
      sourceIds: [source.id],
    },
  );
}

export function confirmLiveChoice(workspace, payload) {
  if (
    workspace.decision ||
    workspace.closure ||
    workspace.pendingQuestions?.length ||
    workspace.activeCard?.purpose === "fact"
  )
    return workspace;
  const picked = payload?.choiceId;
  const option =
    workspace.activeCard?.kind === "choice"
      ? (workspace.activeCard.options || []).find((item) => item.id === picked)
      : null;
  const custom = workspace.activeCard?.custom && picked === "__custom__" && payload.customValue?.trim();
  const placeholder = typeof picked === "string" && picked.startsWith("__");
  // 进入下一层有两种情况：用户点了「继续下一层」，或者又选到这条分支上已经确认过的选择。都不再建节点。
  const moveOn =
    option && !custom && (picked === "__continue__" || (!placeholder && confirmedOnBranch(workspace, picked)));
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
  const base =
    !known && option && !custom && !placeholder && scope !== "checkpoint"
      ? addProposedCandidate(workspace, { id: option.id, name: option.label, role: option.explanation || "" })
      : workspace;
  const candidate = (base.candidates || []).find((item) => item.id === picked);
  if (!candidate && !option && !custom) return workspace;
  if (candidate?.blocked) return workspace;
  const failedRedline =
    candidate &&
    (base.criteria || []).some(
      (item) => item.priority === "必须满足" && base.cells?.[candidate.id]?.[item.id]?.status === "不满足",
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
  const updated = candidate
    ? {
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
      }
    : next;
  return appendQuestionNode(updated, {
    card: workspace.activeCard || {
      kind: "choice",
      question,
      explanation: workspace.questionHint,
      options: workspace.candidates.map(({ id, name, role }) => ({ id, label: name, explanation: role })),
    },
    answers: [{ question, value: choiceName, choiceId: picked }],
    priorStage: currentDecisionStage(workspace),
    ...(candidate && {
      priorOptions: {
        candidates: workspace.candidates,
        arenaIds: workspace.arenaIds,
        ...(base !== workspace && { cells: workspace.cells }),
      },
    }),
  });
}

export function crystallize(w, insight) {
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
