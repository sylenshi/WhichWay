import { timeExpressions } from "./time-expressions.js";
import { coldTurns } from "../chat/cold-start.js";
import { authenticatedFetch } from "./authenticated-fetch.js";
import { documentContextLimit } from "../documents/document-config.js";
import { activeDecisionPath, currentDecisionStage, decisionRoundCount } from "./decision-stage.js";

const recentChat = 12;

function recentDocuments(chat) {
  const documents = (chat || [])
    .slice(-recentChat)
    .reverse()
    .filter(({ who, attachment }) => who === "you" && attachment?.text)
    .slice(0, 2);
  const limit = Math.floor(documentContextLimit / Math.max(documents.length, 1));
  return documents.reverse().map(({ attachment: { name, text, truncated } }) => ({
    name,
    text: text.slice(0, limit),
    truncated: Boolean(truncated || text.length > limit),
  }));
}

export function publicSourceUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function snapshotWorkspace(workspace) {
  const sources = (workspace.sources || [])
    .filter((source) => source.id && source.title && publicSourceUrl(source.url))
    .slice(-48)
    .map(({ id, title, kind, url, text, excerpt, sourceType, author, date, retrievedAt }) => ({
      id,
      title,
      kind,
      url,
      text,
      author,
      date,
      ...(excerpt && { excerpt: excerpt.slice(0, 900) }),
      ...(sourceType && { sourceType }),
      retrievedAt,
    }));
  const sourceIds = new Set(sources.map(({ id }) => id));
  const cells = [];
  for (const candidate of workspace.candidates || []) {
    const row = workspace.cells?.[candidate.id] || {};
    for (const criterion of workspace.criteria || []) {
      const cell = row[criterion.id];
      if (!cell) continue;
      const ids = [...new Set(cell.sourceIds || [])].filter((id) => sourceIds.has(id));
      cells.push({
        candidateId: candidate.id,
        criterionId: criterion.id,
        summary: cell.summary || cell.text || "",
        status: cell.status || "待核实",
        ...(cell.nextCheck && { nextCheck: cell.nextCheck }),
        ...(ids.length && { sourceIds: ids }),
        ...(cell.consultedSourceIds?.length && {
          consultedSourceIds: cell.consultedSourceIds.filter((id) => sourceIds.has(id) && !ids.includes(id)),
        }),
      });
    }
  }
  let card = null;
  if ((workspace.pendingQuestions || []).length) {
    card = {
      kind: "cloze-set",
      questions: workspace.pendingQuestions.map((item) => ({
        id: item.id,
        question: item.question,
        explanation: item.hint || "",
        placeholder: item.placeholder || "",
        focus: item.focus,
        options: item.options,
        custom: item.custom,
      })),
    };
  } else if (workspace.activeCard?.kind === "choice") {
    card = workspace.activeCard;
  } else if (workspace.question && (workspace.candidates || []).length) {
    card = {
      kind: "choice",
      question: workspace.question,
      explanation: workspace.questionHint || "",
      options: workspace.candidates.map((item) => ({
        id: item.id,
        label: item.name,
        explanation: item.role || "",
      })),
    };
  }
  const seenAnswers = new Set();
  const nodes = activeDecisionPath(workspace).map((node) => {
    const { decision, decisionStage, closure } = node.snapshot || {};
    const answers = (decisionStage?.answers || []).filter(({ question, value, answeredAt }) => {
      const key = JSON.stringify([question, value, answeredAt]);
      if (seenAnswers.has(key)) return false;
      seenAnswers.add(key);
      return true;
    });
    return {
      id: node.id,
      ...(node.confirmedAt && { confirmedAt: node.confirmedAt }),
      parentId: node.parentId || null,
      title: node.title,
      choice: decision?.choiceName,
      choiceId: decision?.choiceId,
      scope: decision?.scope,
      rationale: decision?.rationale,
      ...(answers.length && { answers }),
      ...(closure && {
        wrapUp: {
          markdown: closure.markdown,
          reviewCondition: closure.reviewCondition,
          reviewDate: closure.reviewDate,
          ...(closure.automatic && { automatic: true }),
        },
      }),
    };
  });
  return {
    ...(workspace.memoryContext && { memoryContext: workspace.memoryContext }),
    ...(workspace.createdAt && { createdAt: workspace.createdAt }),
    title: workspace.title || "",
    goal: workspace.goal || "",
    formed: Boolean(workspace.formed),
    ...(workspace.guided && { guided: true, ...(workspace.background && { background: workspace.background }) }),
    ...(!workspace.formed && {
      coldStartTurns: coldTurns(workspace),
    }),
    // 用户刚收起过开场草案：服务端据此不再把同一份草案原样送回来。
    ...(!workspace.formed && workspace.foundationDismissed && { draftDismissed: workspace.foundationDismissed }),
    ...(workspace.formed && {
      ...(workspace.stageGuide && { stageGuide: workspace.stageGuide }),
      decisionStage: currentDecisionStage(workspace),
      decisionRounds: decisionRoundCount(workspace),
    }),
    nodeTitle: workspace.activeStepLabel || "",
    nodes,
    candidates: (workspace.candidates || []).map((item) => ({
      id: item.id,
      label: item.name,
      explanation: item.role || "",
    })),
    criteria: (workspace.criteria || []).map((item) => ({
      id: item.id,
      label: item.name,
      hardLine: item.priority === "必须满足",
    })),
    cells,
    ...(sources.length && { sources }),
    card,
    attachments: recentDocuments(workspace.chat),
    // 旧消息不重复发送正文，只保留相对日期及其原始发言时间。
    timeMentions: (workspace.chat || []).slice(0, -recentChat)
      .filter(m => m.who === "you" && m.sentAt)
      .flatMap(m => timeExpressions(m.text)
        .map(expression => ({ expression, sentAt: m.sentAt })))
      .slice(-12),
    chat: (workspace.chat || []).slice(-recentChat).map((item) => ({
      who: item.who,
      ...(item.sentAt && { sentAt: item.sentAt }),
      text: item.text || "",
    })),
  };
}

export function triggerFrom(type, payload, workspace) {
  if (type === "START_DECISION_GUIDANCE" || (type === "REQUEST_NEXT_STAGE_CARD" && workspace.guidancePending))
    return { type: "guide-start", ...(workspace.initialPanelPending && { initialPanel: true }) };
  if (type === "REQUEST_RESEARCH") {
    return { type: "research", context: payload?.candidateId && payload?.criterionId ? payload : null };
  }
  if (type === "REQUEST_WRAP_UP") return { type: "summary" };
  if (type === "RESUME_WRAP_UP") return { type: "resume" };
  if (type === "REQUEST_NEXT_STAGE_CARD") {
    if (workspace.pendingNodeTitle && workspace.decision) {
      const { choiceId, choiceName, rationale, scope } = workspace.decision;
      return { type: "choice-confirm", choiceId, choiceLabel: choiceName, rationale, ...(scope && { scope }) };
    }
    if (!workspace.awaitingNextCard) return { type: "resume" };
    const batch = workspace.decisionNodes?.find(({ id }) => id === workspace.headDecisionId)?.questionBatch;
    const latest = currentDecisionStage(workspace).answers.at(-1);
    if (batch?.card.kind === "cloze-set" && latest?.question === batch.answers.at(-1)?.question) {
      return {
        type: "fact-batch",
        answers: batch.answers.map(({ question, value, focus }) => ({ question, value, ...(focus && { focus }) })),
      };
    }
    return latest ? { type: "choice-answer", ...latest } : { type: "resume" };
  }
  if (type === "SEND_CHAT") {
    const text = typeof payload === "string" ? payload : payload?.text;
    const context = typeof payload === "object" && payload ? payload.context : null;
    const candidate = (workspace.candidates || []).find((item) => item.id === context?.candidateId);
    const criterion = (workspace.criteria || []).find((item) => item.id === context?.criterionId);
    return {
      type: "chat",
      ...(payload?.openPanel && !workspace.formed && { openPanel: true }),
      text: String(text || "").trim(),
      context:
        candidate && criterion
          ? {
              candidateId: candidate.id,
              criterionId: criterion.id,
              candidateLabel: candidate.name,
              criterionLabel: criterion.name,
            }
          : null,
      ...(payload?.advice && { advice: true }),
    };
  }
  if (type === "ANSWER_CLOZE_STEP") {
    return {
      type: "cloze-answer",
      stepId: payload?.stepId || "",
      question: payload?.question || "",
      value: String(payload?.value || "").trim(),
    };
  }
  if (type === "ANSWER_QUESTION_BATCH") {
    return { type: "fact-batch", answers: currentDecisionStage(workspace).answers.slice(-payload.answers.length) };
  }
  if (type === "MAKE_DECISION") {
    // 「继续下一层」没有可确认的选择，让模型直接提出下一阶段。
    if (payload?.choiceId === "__continue__") return { type: "resume", advanced: true };
    return {
      type: "choice-confirm",
      choiceId: workspace.decision?.choiceId || payload?.choiceId || "",
      choiceLabel: workspace.decision?.choiceName || "",
      rationale: payload?.rationale || "",
      ...(workspace.decision?.scope && { scope: workspace.decision.scope }),
    };
  }
  if (type === "ANSWER_CHOICE") {
    return { type: "choice-answer", ...currentDecisionStage(workspace).answers.at(-1) };
  }
  return null;
}

const progressType = "application/x-ndjson";

function requestError(code, message) {
  return Object.assign(new Error(message), { code });
}

export function orchestrationErrorMessage(error) {
  if (error?.name === "AbortError" || error?.name === "TimeoutError") return "等待服务回复超时，请重试。";
  return (
    {
      "invalid-request": "编排服务不支持这次请求，请确认前后端已更新到同一版本。",
      "service-unavailable": "连接不到编排服务，请检查后端是否已启动。",
      "connection-lost": "与编排服务的连接已断开，请重试。",
      revision: "这次回复与当前进度不匹配，请重试。",
      "insufficient-credits": "积分不足，暂时无法使用 AI，请联系管理员充值。",
      banned: "账号已被封禁，如有疑问请联系管理员。",
    }[error?.code] ||
    error?.message ||
    "服务暂时无法完成这次请求，请重试。"
  );
}

export async function requestOrchestration(body, signal, { onProgress, onTurn } = {}) {
  const response = await authenticatedFetch("/orchestrate", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: progressType },
    body: JSON.stringify(body),
    signal,
  }).catch((error) => {
    if (signal?.aborted) throw error;
    throw requestError("service-unavailable");
  });
  if (!response.ok || !response.headers.get("Content-Type")?.includes(progressType) || !response.body) {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (data.reason) throw requestError(data.reason, data.error);
      if ([400, 404, 405, 422].includes(response.status)) throw requestError("invalid-request");
      throw requestError("service-unavailable");
    }
    if (typeof data.revision !== "string") throw requestError("invalid-request");
    return data;
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          throw requestError("connection-lost");
        }
        if (event.type === "progress") onProgress?.(event.stage, event.detail);
        if (event.type === "turn") onTurn?.(event.result);
        if (event.type === "result") return event.result;
        if (event.type === "error") throw requestError(event.reason, event.error);
      }
    }
    throw requestError("connection-lost");
  } catch (error) {
    if (error instanceof TypeError && !signal?.aborted) throw requestError("connection-lost");
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export function referenceDetailRequest(workspace, { candidateId, criterionId }, sources) {
  const candidate = workspace.candidates.find(({ id }) => id === candidateId);
  const criterion = workspace.criteria.find(({ id }) => id === criterionId);
  const cell = workspace.cells?.[candidateId]?.[criterionId];
  if (!cell || !candidate || !criterion || !(cell.text || cell.summary || criterion.description || sources.length))
    return null;
  return {
    revision: "reference",
    trigger: { type: "cell-detail", context: { candidateId, criterionId } },
    workspace: {
      ...(workspace.memoryContext && { memoryContext: workspace.memoryContext }),
      createdAt: workspace.createdAt,
      formed: true,
      candidates: [{ id: candidateId, label: candidate.name }],
      criteria: [{ id: criterionId, label: criterion.name, description: criterion.description }],
      cells: [
        {
          candidateId,
          criterionId,
          status: cell.status,
          summary: cell.summary,
          text: cell.text,
          sourceIds: cell.sourceIds,
          consultedSourceIds: cell.consultedSourceIds,
        },
      ],
      sources: sources
        .slice(-48)
        .map(({ id, title, kind, url, text, excerpt, sourceType, author, date, retrievedAt }) => ({
          id,
          title: (title || "补充记录").slice(0, 180),
          kind: (kind || "").slice(0, 30),
          url: publicSourceUrl(url)?.href,
          text: (text || "").slice(0, 900),
          author: author?.slice(0, 80),
          date: date?.slice(0, 40),
          ...(excerpt && { excerpt: excerpt.slice(0, 900) }),
          ...(sourceType && { sourceType }),
          retrievedAt,
        })),
    },
  };
}

// 请求体内容变了缓存就对不上，所以用内容指纹当键，而不是整段请求体。
export function detailKey(body) {
  let hash = 2166136261;
  for (let index = 0; index < body.length; index += 1) {
    hash ^= body.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${body.length}:${(hash >>> 0).toString(36)}`;
}
