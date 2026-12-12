export const questionLimit = 4;

export function questionBatchTitle(card, fallback = "当前推进") {
  const first = card?.kind === "cloze-set" ? card.questions?.[0] : card;
  const full = (card?.title || first?.question || fallback).trim();
  const title = full.replace(/[？?。]+$/u, "") || "当前推进";
  return title.length > 18 ? `${title.slice(0, 17)}…` : title;
}

function questionKey(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function sameQuestion(a, b) {
  if (!a || !b) return false;
  if (a === b || (Math.min(a.length, b.length) >= 5 && (a.includes(b) || b.includes(a)))) return true;
  const pairs = (key) => new Set(Array.from({ length: key.length - 1 }, (_, index) => key.slice(index, index + 2)));
  const left = pairs(a);
  const right = pairs(b);
  const overlap = [...left].filter((pair) => right.has(pair)).length;
  return overlap >= 4 && overlap / Math.min(left.size, right.size) >= 0.8;
}

export function currentDecisionStage(workspace) {
  if (workspace.decisionStage) return workspace.decisionStage;
  const round = workspace.clozeRound;
  return {
    id: `stage:${workspace.draftBaseId || workspace.headDecisionId || workspace.id}`,
    answers: (round?.questions || [])
      .flatMap(({ id, question }) => (round.answers?.[id] ? [{ question, value: round.answers[id] }] : []))
      .slice(0, questionLimit - 1),
  };
}

export function activeDecisionPath(workspace) {
  const nodes = new Map((workspace.decisionNodes || []).map((node) => [node.id, node]));
  const path = [];
  let id = workspace.draftBaseId || workspace.headDecisionId;
  while (nodes.has(id)) {
    const node = nodes.get(id);
    path.unshift(node);
    nodes.delete(id);
    id = node.parentId;
  }
  return path;
}

export function decisionRoundCount(workspace) {
  return (
    workspace.decisionRounds ??
    activeDecisionPath(workspace).filter((node) => node.questionBatch || node.snapshot?.decision?.choiceId).length
  );
}

export function automaticWrapUpDue(workspace) {
  if (!workspace.formed || workspace.closure) return false;
  const summaries = activeDecisionPath(workspace).filter(({ snapshot }) => snapshot?.closure?.automatic).length;
  return summaries < 2 && decisionRoundCount(workspace) >= (summaries ? 15 : 14);
}

// 当前分支上已经确认过的选择。
const confirmedChoices = (workspace) =>
  new Set(
    activeDecisionPath(workspace)
      .map((node) => node.snapshot?.decision?.choiceId)
      .filter(Boolean),
  );

// 同一条分支上，同一个选择只记一次。
export function confirmedOnBranch(workspace, choiceId) {
  return typeof choiceId === "string" && !choiceId.startsWith("__") && confirmedChoices(workspace).has(choiceId);
}

const continueOption = () => ({ id: "__continue__", label: "继续下一层", explanation: "" });
const waitOption = () => ({ id: "__wait__", label: "暂缓，等待更多信息", explanation: "" });

export function confirmationCard(workspace, { resettled = false } = {}) {
  const confirmed = confirmedChoices(workspace);
  // 模型把定过的选择又拿出来问时，这张卡只做一件事：让用户直接进入下一层。
  if (resettled) {
    return {
      kind: "choice",
      purpose: "decision",
      custom: false,
      question: "这一层已经定过，继续往下一层走？",
      explanation: "已经确认的选择留在演进树里，不需要再选一次。",
      options: [continueOption()],
    };
  }
  if (workspace.guided) {
    const { id } = currentDecisionStage(workspace);
    return {
      kind: "choice",
      purpose: "decision",
      scope: "checkpoint",
      custom: true,
      question: "接下来想先验证哪条路的可行性？",
      explanation: "先选一项可以核实的行动，结果可以用于后面的比较。",
      options: [
        ...(workspace.candidates || []).slice(0, 3).map(({ id: candidateId, name }) => ({
          id: `verify-${id}-${candidateId}`,
          label: `先核实「${name}」`,
          explanation: "",
        })),
        waitOption(),
      ],
    };
  }
  const options = (workspace.candidates || [])
    .filter(
      ({ id, blocked }) =>
        !blocked &&
        !confirmed.has(id) &&
        !(workspace.criteria || []).some(
          ({ id: criterionId, priority }) =>
            priority === "必须满足" && workspace.cells?.[id]?.[criterionId]?.status === "不满足",
        ),
    )
    .slice(0, 4)
    .map(({ id, name, role }) => ({ id, label: name, explanation: role || "" }));
  return {
    kind: "choice",
    purpose: "decision",
    custom: true,
    question: "这一阶段怎么推进？",
    explanation: "已知条件已记下。你可以确认方向，也可以补充自己的选项。",
    options: [...options, continueOption(), waitOption()],
  };
}

export function limitStageCard(workspace, card) {
  const { answers, factBatchSubmitted } = currentDecisionStage(workspace);
  const asked = [
    ...answers,
    ...activeDecisionPath(workspace).flatMap(({ snapshot }) => [
      ...(snapshot?.decisionStage?.answers || []),
      ...[snapshot?.cardSnapshot?.question || snapshot?.question].filter(Boolean).map((question) => ({ question })),
    ]),
  ];
  const repeats = (question, focus) =>
    asked.some(
      (item) =>
        (focus && questionKey(focus) === questionKey(item.focus)) ||
        sameQuestion(questionKey(item.question), questionKey(question)),
    );
  if (card?.kind === "choice" && card.purpose !== "fact") {
    // 已经定过的选择不再拿出来确认：模型的确认卡里又出现它，就换成直接进入下一层的卡。
    const resettles = (card.options || []).some(({ id }) => confirmedOnBranch(workspace, id));
    return resettles
      ? confirmationCard(workspace, { resettled: true })
      : repeats(card.question)
        ? confirmationCard(workspace)
        : card;
  }
  if (factBatchSubmitted && !workspace.guided) return confirmationCard(workspace);
  const remainingFacts = Math.max(0, questionLimit - 1 - answers.length);
  if (remainingFacts === 0) return confirmationCard(workspace);
  if (card?.kind === "choice") return repeats(card.question, card.focus) ? confirmationCard(workspace) : card;
  if (card?.kind === "cloze-set") {
    const ids = new Set();
    const questions = card.questions
      .filter((item) => {
        if (repeats(item.question, item.focus) || ids.has(item.id)) return false;
        asked.push(item);
        ids.add(item.id);
        return true;
      })
      .slice(0, remainingFacts);
    if (questions.length) return { ...card, questions };
  }
  return confirmationCard(workspace);
}
