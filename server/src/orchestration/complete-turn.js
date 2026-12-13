import { coldTurns, maxColdTurns } from "../../../shared/cold-start.mjs";
import { guideNextCard, isGuidanceTurn } from "../guidance/index.js";

export const minColdTurns = 2;
const minDecisionRounds = 3;
const maxDecisionRounds = 15;
const decisionTriggers = new Set(["chat", "cloze-answer", "fact-batch", "choice-answer", "choice-confirm"]);

export function wrapUpPolicy({ workspace, trigger }) {
  const nodes = workspace.nodes || [];
  const rounds = workspace.decisionRounds ?? nodes.filter(({ choice, answers }) => choice || answers?.length).length;
  const prior = nodes.filter(({ wrapUp }) => wrapUp?.automatic).length;
  const decisionTurn = decisionTriggers.has(trigger.type) || (trigger.type === "resume" && trigger.advanced);
  const eligible = workspace.formed && !trigger.advice && prior < 2;
  return {
    rounds,
    prior,
    allowed: eligible && decisionTurn && rounds >= minDecisionRounds,
    // 给第一次自动收尾保留至少一轮可继续讨论的空间。
    forced: eligible && (decisionTurn || trigger.type === "resume") && rounds >= maxDecisionRounds - (prior ? 0 : 1),
    final: prior > 0 || rounds >= maxDecisionRounds,
  };
}

function readyDraft(foundation) {
  return foundation?.table && (foundation.card || foundation.guided);
}

function holdOpeningDraft(result, turns, openPanel) {
  if ((openPanel || turns >= minColdTurns) && readyDraft(result.foundation)) {
    return {
      ...result,
      copilot: {
        ...result.copilot,
        text: result.foundation.goal
          ? "打开下方卡片进入面板，先核实关键条件，相关资料会按需补充。"
          : "打开下方卡片进入面板，我们先明确这次决策的目标。",
      },
    };
  }
  const text = result.copilot?.text || "";
  return {
    ...result,
    foundation: null,
    copilot: {
      ...result.copilot,
      text: /[？?]/.test(text) ? text : "先把局面再聊清楚一点：你现在主要在比较哪几种做法？",
    },
  };
}

function continuationCard() {
  return {
    kind: "cloze-set",
    questions: [
      {
        id: "next-round",
        focus: "下一层",
        question: "这一步定了。接下来最需要先看清的是什么？",
        explanation: "先把下一层的关键条件问清楚，再决定要不要收尾。",
        placeholder: "写下接下来最拿不准的一件事",
      },
    ],
  };
}

export function oneStepCard(card) {
  if (card?.kind !== "cloze-set") return card;
  const choosing = (card.questions || []).filter((item) => item.options?.length >= 2);
  if (!choosing.length) return card;
  const item = choosing[0];
  return {
    kind: "choice",
    ...(card.title && { title: card.title }),
    purpose: "decision",
    custom: item.custom !== false,
    question: item.question,
    explanation: item.explanation || "",
    ...(item.focus && { focus: item.focus }),
    options: item.options,
  };
}

function groundFoundation(foundation) {
  if (!foundation || typeof foundation !== "object") return foundation;
  const table = foundation.table;
  const cells = Array.isArray(table?.cells)
    ? table.cells.map((cell) => (cell?.status && cell.status !== "待核实" ? { ...cell, status: "待核实" } : cell))
    : table?.cells;
  return {
    ...foundation,
    ...(foundation.card && { card: oneStepCard(foundation.card) }),
    ...(table && { table: { ...table, cells } }),
  };
}

function repeatsRecordedFact(card, trigger) {
  if (card?.kind !== "choice" || card.purpose === "fact") return false;
  if (!["fact-batch", "cloze-answer", "choice-answer"].includes(trigger?.type)) return false;
  const values = trigger.type === "fact-batch" ? (trigger.answers || []).map(({ value }) => value) : [trigger.value];
  const question = card.question || "";
  return values.some((value) => {
    const token = String(value || "").replace(/\s+/g, "");
    const fact = token.replace(/^(大概|大约|约|差不多)/, "").replace(/[。！]$/, "");
    // 只拦截把单个事实直接变成分配题的情况。验证行动可以引用原有底线。
    return (
      card.scope !== "checkpoint" &&
      fact.length >= 2 &&
      question.replace(/\s+/g, "").includes(fact) &&
      /怎么(?:投|用|分|安排)|如何(?:分配|安排)|优先做什么/.test(question)
    );
  });
}

function stageCandidates(turn, workspace) {
  const card = turn.card;
  if (!workspace?.formed || card?.kind !== "choice" || card.purpose === "fact" || card.scope === "checkpoint")
    return turn;
  const known = new Set((workspace.candidates || []).map(({ id }) => id));
  const fresh = (card.options || []).filter(({ id }) => id && !id.startsWith("__") && !known.has(id));
  if (!fresh.length) return turn;
  const additions = fresh.map((option) => ({
    addCandidate: { id: option.id, label: option.label, explanation: option.explanation || "" },
    reason: "这一层要比较的方案",
  }));
  return { ...turn, tableProposals: [...additions, ...(turn.tableProposals || [])] };
}

function settle(turn, workspace, trigger) {
  let next = turn.foundation ? { ...turn, foundation: groundFoundation(turn.foundation) } : turn;
  if (next.card) next = { ...next, card: oneStepCard(next.card) };
  if (repeatsRecordedFact(next.card, trigger)) {
    next = { ...next, card: continuationCard(), nextStageTitle: next.nextStageTitle || "下一层" };
  }
  if (!next.wrapUp && isGuidanceTurn({ workspace, trigger })) {
    next = {
      ...next,
      card: guideNextCard(next.card, { workspace, trigger }),
      ...(trigger.type === "guide-start" && { nextStageTitle: "核实关键条件" }),
    };
  }
  return stageCandidates(next, workspace);
}

export function acceptAdvice(turn, workspace, trigger) {
  if (!trigger?.advice) return turn;
  const card = adviceCard(workspace, trigger);
  const options = card?.kind === "choice" ? card.options : [];
  const optionId = turn.recommendation?.optionId;
  let matched = options.find((item) => item.id === optionId);
  if (!matched && !optionId) {
    const firstLine = turn.copilot?.text.split(/[。！？\n]/, 1)[0] || "";
    const recommendation = firstLine.match(/(?:建议|推荐|更倾向于)[^「『“"。]{0,20}[「『“"]([^」』”"]+)[」』”"]/u);
    matched = options.find(({ label }) => label === recommendation?.[1]);
  }
  const supplied = [...(turn.recommendations || []), ...(turn.recommendation?.stepId ? [turn.recommendation] : [])];
  const drafts =
    card?.kind === "cloze-set"
      ? card.questions.flatMap(({ id, options }) => {
          const draft = supplied.find(
            (item) =>
              item.stepId === id &&
              (options?.length
                ? options.some(({ id: option }) => option !== "__custom__" && option === item.optionId)
                : item.answer),
          );
          return draft ? [draft] : [];
        })
      : [];
  return {
    revision: turn.revision,
    copilot: turn.copilot,
    nodeTitle: "",
    card: null,
    tableProposals: [],
    foundation: null,
    advice: true,
    researchOnly: true,
    ...(turn.researched && { researched: true }),
    ...(matched && { recommendation: { optionId: matched.id } }),
    ...(drafts.length && (trigger.adviceStepId ? { recommendation: drafts[0] } : { recommendations: drafts })),
  };
}

export function adviceCard(workspace, trigger) {
  const card = workspace.card;
  if (card?.kind === "choice") {
    return {
      ...card,
      options: card.options.filter(
        ({ id }) =>
          id !== "__custom__" &&
          (card.purpose === "fact" ||
            !workspace.cells?.some(
              (cell) =>
                cell.candidateId === id &&
                cell.status === "不满足" &&
                workspace.criteria?.some((item) => item.id === cell.criterionId && item.hardLine),
            )),
      ),
    };
  }
  if (card?.kind !== "cloze-set") return null;
  const questions = card.questions.filter(({ id }) => !trigger.adviceStepId || id === trigger.adviceStepId);
  return questions.length ? { ...card, questions } : null;
}

export function finalizeResearch(result, parsed, request, research) {
  if (!research?.responses.length) return result;
  const knownIds = (ids = []) => [...new Set(ids)].filter((id) => research.sources.has(id));
  const proposal = parsed.evidenceProposal;
  const context = request.trigger.context;
  const evidenceIds = proposal ? knownIds(proposal.sourceIds) : [];
  const validProposal =
    request.workspace.formed &&
    evidenceIds.length > 0 &&
    (!context || (proposal.candidateId === context.candidateId && proposal.criterionId === context.criterionId)) &&
    request.workspace.candidates?.some(({ id }) => id === proposal.candidateId) &&
    request.workspace.criteria?.some(({ id }) => id === proposal.criterionId);
  const selectedIds = [...new Set([...(validProposal ? evidenceIds : []), ...knownIds(parsed.copilot.sourceIds)])];
  const sources = [...new Set([...selectedIds, ...research.sources.keys()])].map((id) => research.sources.get(id));
  // 话里实际参考的来源：前端据此在气泡里出角标，与 sources 的全量列表分开。
  const citedIds = knownIds(parsed.copilot.sourceIds);
  const limitations = [...new Set(research.responses.map(({ message }) => message).filter(Boolean))];
  const text = sources.length ? result.copilot.text : limitations.join(" ") || "这次没有找到可引用的资料。";
  const researchOnly = ["chat", "research"].includes(request.trigger.type);
  return {
    ...result,
    copilot: {
      text,
      ...(sources.length && { sources }),
      ...(citedIds.length && { citedIds }),
    },
    tableProposals: [],
    researched: true,
    ...(researchOnly && { foundation: null, card: null, nodeTitle: "", researchOnly: true }),
    ...(validProposal && {
      evidenceProposal: {
        ...proposal,
        sourceIds: evidenceIds,
        consultedSourceIds: sources
          .filter(({ id }) => !evidenceIds.includes(id))
          .slice(0, 8)
          .map(({ id }) => id),
      },
    }),
  };
}

export function completeTurn(result, { workspace, trigger }) {
  if (trigger?.advice) return acceptAdvice(result, workspace, trigger);
  let turn = result;
  if (
    !workspace.formed &&
    (trigger.openPanel || coldTurns(workspace) >= maxColdTurns) &&
    !readyDraft(turn.foundation)
  ) {
    const firstTopic = (workspace.chat || []).find(({ who }) => who === "you")?.text || trigger.text || "";
    const title = firstTopic.trim().replace(/\s+/gu, "").slice(0, 8) || "我的决策";
    turn = {
      ...turn,
      copilot: { text: "先开一份决策单。还没确定的条件可以在决策台内继续梳理。" },
      foundation: {
        title,
        goal: "",
        nodeTitle: "明确当前选择",
        card: {
          kind: "cloze-set",
          questions: [
            {
              id: "first-boundary",
              question: "这次选择最重要的判断标准是什么？",
              explanation: "先记下会影响几种方案取舍的条件。",
              placeholder: "输入最在意的条件",
            },
          ],
        },
        table: { candidates: [], criteria: [], cells: [] },
      },
    };
  } else if (!workspace.formed && turn.foundation) {
    turn = holdOpeningDraft(turn, coldTurns(workspace), trigger.openPanel);
  }
  if (trigger.type === "research" && !turn.researched) {
    return {
      ...turn,
      copilot: { text: "这次未取得可展示的公开依据。" },
      tableProposals: [],
      card: null,
      nodeTitle: "",
      researchOnly: true,
    };
  }
  if (!workspace.formed) return settle(turn, workspace, trigger);
  const policy = wrapUpPolicy({ workspace, trigger });
  const waiting = trigger.type === "choice-confirm" && trigger.choiceId === "__wait__";
  const summaryOnly = trigger.type === "summary";
  if (summaryOnly || policy.forced || (policy.allowed && (turn.wrapUp || waiting))) {
    const wrapUp = turn.wrapUp || fallbackSummary(workspace, trigger, waiting);
    return settle(
      {
        ...turn,
        card: null,
        copilot: {
          ...turn.copilot,
          text: summaryOnly
            ? "已整理当前分支的决策纪要。"
            : policy.final
              ? "已整理最终决策纪要，本次决策讨论到这里。"
              : "已整理这次的决策纪要，可以在主页面查看。",
        },
        ...(summaryOnly ? { tableProposals: [], nodeTitle: "" } : { automaticWrapUp: { final: policy.final } }),
        wrapUp:
          waiting || wrapUp.state === "waiting"
            ? { ...wrapUp, state: "waiting", reviewCondition: wrapUp.reviewCondition || "关键信息有变化时回看" }
            : wrapUp,
      },
      workspace,
      trigger,
    );
  }
  const { wrapUp, ...continuing } = turn;
  if (wrapUp) {
    continuing.copilot = { text: "这轮信息已记下。我们先继续核实会影响选择的条件。" };
  }
  if (!continuing.card && (trigger.type === "choice-confirm" || trigger.type === "resume")) {
    continuing.card = continuationCard();
    continuing.nextStageTitle ||= "下一步核实";
  }
  return settle(continuing, workspace, trigger);
}

function fallbackSummary(workspace, trigger, waiting) {
  const short = (value, max = 76) =>
    String(value || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max);
  const bullet = (items) => items.map((item) => `- ${item}`).join("\n");
  const path = workspace.nodes || [];
  const choices = [
    ...new Set(
      path
        .filter(({ choice }) => choice)
        .map(
          ({ title, choice, rationale }) =>
            `${short(title, 22)}：${short(choice, 36)}${rationale ? `（${short(rationale, 40)}）` : ""}`,
        ),
    ),
  ].slice(-4);
  if (!choices.length && trigger.choiceLabel) choices.push(short(trigger.choiceLabel));
  const facts = [...path.flatMap(({ answers }) => answers || []), ...(workspace.decisionStage?.answers || [])].map(
    ({ question, value }) => `${short(question, 30)} ${short(value)}`,
  );
  const lastMessage = workspace.chat?.at(-1);
  const latestInput = trigger.text || (lastMessage?.who === "you" ? lastMessage.text : "");
  if (latestInput) facts.push(`最后补充：${short(latestInput, 140)}`);
  const candidates = new Map((workspace.candidates || []).map(({ id, label }) => [id, label]));
  const criteria = new Map((workspace.criteria || []).map(({ id, label }) => [id, label]));
  const cells = (workspace.cells || []).filter(({ summary }) => summary?.trim());
  const tradeoffs = cells
    .filter(({ status }) => status !== "待核实")
    .slice(0, 4)
    .map(({ candidateId, summary }) => `${short(candidates.get(candidateId), 20)}：${short(summary)}`);
  const unknowns = cells
    .filter(({ status }) => status === "待核实")
    .slice(0, 3)
    .map(
      ({ candidateId, criterionId, summary }) =>
        `${short(candidates.get(candidateId), 18)} · ${short(criteria.get(criterionId), 18)}：${short(summary, 50)}`,
    );
  return {
    state: waiting ? "waiting" : "ready",
    fallback: true,
    markdown: [
      "## 当前进展",
      ...(workspace.goal ? [`这次决定最看重的是「${short(workspace.goal, 150)}」。`] : []),
      choices.length ? bullet(choices) : "当前分支尚无已确认的选择。",
      "## 已知事实与关键取舍",
      bullet([...new Set(facts)].slice(-3).concat(tradeoffs)) || "暂时没有已记录的事实或取舍。",
      "## 待核实与下一步",
      bullet(unknowns),
      waiting
        ? "等关键条件有变化后，沿本分支继续评估。"
        : unknowns.length
          ? "先核实上面仍会影响选择的条件，再确认下一步安排。"
          : "确认下一步行动和需要回看的条件。",
    ]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 1800),
  };
}
