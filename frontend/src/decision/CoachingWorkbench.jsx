import { isFactNode } from "./stage-nodes.js";
import { hasInterruptedCard } from "../lib/card-recovery.js";
import { useState, useEffect, useRef } from "react";
import { Button, toast } from "@heroui/react";
import { ArrowRight, Check, CircleAlert, GitBranch, RotateCcw, Search, Sparkles } from "lucide-react";
import { DecisionWrapUp } from "./DecisionWrapUp.jsx";
import { isLiveWorkspace } from "../state/index.js";

const activityLabels = {
  analyzing: ["综合分析当前取舍", "结合已有对话和资料，找出可能改变判断的条件。"],
  searching: ["补查公开资料", "核实影响选择的公开信息。"],
  generating: ["准备首题和画板", "用同一份分析整理第一道问题和画板。"],
  organizing: ["回顾已确认的信息", "把这一步放回整场决策里。"],
  "research-planning": ["判断是否需要补查资料", "找出会改变选择、可以用公开资料核实的条件。"],
  researching: ["查询相关公开资料", "寻找与当前取舍直接相关的经验和规则。"],
  "research-filtering": ["筛选检索结果", "合并重复资料，检查内容与当前问题的相关性。"],
  "research-summarizing": ["梳理检索所得", "提取公开资料里可参考的条件和限制。"],
  planning: ["拟定下一道决策题", "挑出一件可以推进当前选择的事。"],
  summarizing: ["整理决策纪要", "汇总已经确认的选择、剩余分歧和下一步。"],
  checking: ["核对下一步", "确认卡片、已知事实与参考依据对应。"],
  reconnecting: ["正在重新连接", "连接中断，已保留你的回答，稍后自动重试一次。"],
  retrying: ["重新核对卡片内容", "正在修正这一轮的结构化结果。"],
};

function CardTurnStatus({ turn }) {
  const items = (turn.stages || [])
    .map((item) => (typeof item === "string" ? { stage: item } : item))
    .filter(({ stage }) => Object.hasOwn(activityLabels, stage));
  const current = items.at(-1) || { stage: "organizing" };
  const [label, description] = activityLabels[current.stage];
  const history = items.slice(0, -1);
  const failed = turn.status === "failed";
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (failed || !turn.startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [failed, turn.startedAt]);
  const seconds = Math.max(0, Math.floor((now - (turn.startedAt || now)) / 1000));

  return (
    <section className="single-card card-turn" aria-label="决策卡处理进度">
      <div className="card-turn-heading">
        <div className={`card-turn-icon${failed ? " is-failed" : ""}`} aria-hidden="true">
          {failed ? <CircleAlert size={19} /> : <Sparkles size={19} />}
        </div>
        <div>
          <h2>{failed ? "下一步暂未生成" : "小径AI 正在整理下一步"}</h2>
          {failed ? (
            <p role="alert">
              {turn.type === "MAKE_DECISION" ? "你的选择已保存。" : "当前进度已保存。"}
              {turn.error}
            </p>
          ) : (
            <p>{seconds >= 30 && turn.type !== "START_DECISION_GUIDANCE" ? "这一步用时较长，你可以先查看下方画板。" : "完成后会自动显示下一步，无需重复提交。"}</p>
          )}
        </div>
        {!failed && <span className="card-turn-time" role="timer">已用 {seconds} 秒</span>}
      </div>
      {failed ? (
        <div className="card-turn-actions">
          {items.length > 0 && <span>中断于「{label}」</span>}
          <Button size="sm" variant="secondary" onPress={turn.onRetry}>
            <RotateCcw size={14} aria-hidden="true" /> 重试生成
          </Button>
        </div>
      ) : (
        <ol className="card-activity" aria-label="本轮工作进度">
          {history.map(({ stage, detail }, index) => (
            <li key={`${stage}-${index}`} className="card-activity-done">
              {detail?.text ? (
                <details>
                  <summary>
                    <Check size={13} aria-hidden="true" />
                    {activityLabels[stage][0]}
                  </summary>
                  <p>
                    <span>{detail.label}</span> {detail.text}
                  </p>
                </details>
              ) : (
                <>
                  <Check size={13} aria-hidden="true" />
                  {activityLabels[stage][0]}
                </>
              )}
            </li>
          ))}
          <li className="card-activity-current" aria-current="step">
            <span className="card-activity-mark" aria-hidden="true" />
            <div role="status" aria-live="polite">
              <strong>{label}</strong>
              <p>{description}</p>
              {current.detail?.text && (
                <div className="card-activity-detail">
                  {current.stage === "researching" && <Search size={13} aria-hidden="true" />}
                  <span>{current.detail.label}</span>
                  <b>{current.detail.text}</b>
                </div>
              )}
            </div>
          </li>
        </ol>
      )}
    </section>
  );
}

const customId = "__custom__";

function QuestionBatchCard({ questions, send, busy, locked = false, recommendations, previousAnswers = [] }) {
  const [drafts, setDrafts] = useState(() =>
    Object.fromEntries(previousAnswers.map(({ stepId, value }) => [stepId, value])),
  );
  const [choices, setChoices] = useState(() =>
    Object.fromEntries(previousAnswers.map(({ stepId, choiceId }) => [stepId, choiceId])),
  );
  const lastAdvice = useRef({});
  const currentAdvice = (
    Array.isArray(recommendations) ? recommendations : recommendations ? [recommendations] : []
  ).filter(({ stepId, question }) => questions.some((item) => item.id === stepId && item.question === question));
  useEffect(() => {
    const textAdvice = currentAdvice.filter(({ answer }) => answer);
    if (!textAdvice.length) return;
    const previousAdvice = lastAdvice.current;
    lastAdvice.current = {
      ...previousAdvice,
      ...Object.fromEntries(textAdvice.map(({ stepId, answer }) => [stepId, answer])),
    };
    setDrafts((previous) => ({
      ...previous,
      ...Object.fromEntries(
        textAdvice
          .filter(({ stepId }) => !previous[stepId]?.trim() || previous[stepId] === previousAdvice[stepId])
          .map(({ stepId, answer }) => [stepId, answer]),
      ),
    }));
  }, [recommendations, questions]);
  const views = questions.map((item) => {
    const options = (item.options || []).filter(({ id }) => id !== customId);
    return {
      item,
      options,
      showInput: !options.length || choices[item.id] === customId,
      suggestion: currentAdvice.find(({ stepId }) => stepId === item.id),
    };
  });
  const answers = views.map(({ item, options, showInput }) => ({
    stepId: item.id,
    ...(options.length > 0 && { choiceId: choices[item.id] }),
    value: (
      options.find((option) => option.id === choices[item.id])?.label ||
      (showInput ? drafts[item.id] : "") ||
      ""
    ).trim(),
  }));
  const complete = answers.every(({ value }) => value);
  const submitLabel =
    questions[0]?.id === "decision-goal" ? "确认目标" : questions.length > 1 ? "一并提交回答" : "提交回答";

  return (
    <section className="single-card" aria-label="当前推进问题">
      <h2 className="single-card-question">{questions.length > 1 ? "补充这一阶段的信息" : questions[0].question}</h2>
      <form
        className="single-cloze-form question-batch"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && complete) send("ANSWER_QUESTION_BATCH", { answers });
        }}
      >
        {views.map(({ item, options, showInput, suggestion }, index) => (
          <fieldset className="batch-question" key={item.id} disabled={busy}>
            <legend className={questions.length === 1 ? "sr-only" : undefined}>
              {questions.length > 1 && `${index + 1}. `}
              {item.question}
            </legend>
            {item.hint && <p>{item.hint}</p>}
            {options.length > 0 && (
              <div className="batch-options">
                {[...options, ...(item.custom ? [{ id: customId, label: "自定义" }] : [])].map((option) => (
                  <label key={option.id}>
                    <input
                      type="radio"
                      name={`batch-${item.id}`}
                      value={option.id}
                      checked={choices[item.id] === option.id}
                      onChange={() => setChoices((previous) => ({ ...previous, [item.id]: option.id }))}
                    />
                    <span>
                      {option.label}
                      {suggestion?.optionId === option.id && (
                        <span className="single-option-recommend-tag">小径推荐</span>
                      )}
                      {option.explanation && <small>{option.explanation}</small>}
                    </span>
                  </label>
                ))}
              </div>
            )}
            {showInput && (
              <>
                <div className="single-input-row">
                  <input
                    aria-label={options.length ? `${item.question}的自定义答案` : item.question}
                    placeholder={item.placeholder || "输入实际情况…"}
                    maxLength={1000}
                    value={drafts[item.id] || ""}
                    onChange={(event) => setDrafts((previous) => ({ ...previous, [item.id]: event.target.value }))}
                  />
                </div>
                {!options.length && suggestion?.answer && (
                  <div className="cloze-advice-preview" role="status">
                    <Sparkles size={14} aria-hidden="true" />
                    <span>{drafts[item.id] === suggestion.answer ? "已填入小径建议，可修改" : suggestion.answer}</span>
                    {drafts[item.id] !== suggestion.answer && (
                      <button
                        type="button"
                        onClick={() => setDrafts((previous) => ({ ...previous, [item.id]: suggestion.answer }))}
                      >
                        填入建议
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </fieldset>
        ))}
        {!locked && <div className="single-confirm-row">
          <Button
            size="sm"
            type="button"
            variant="secondary"
            isDisabled={busy}
            onPress={() =>
              send("SEND_CHAT", {
                text:
                  questions.length > 1
                    ? `这批问题该怎么答？\n${questions.map(({ question }, index) => `${index + 1}. ${question}`).join("\n")}`
                    : `「${questions[0].question}」这道题，帮我拟一份可以修改的答法。`,
                advice: true,
              })
            }
          >
            问问小径
          </Button>
          <Button size="sm" type="submit" isDisabled={busy || !complete}>
            {submitLabel}
          </Button>
        </div>}
      </form>
    </section>
  );
}

function LegacyClozeStepCard({ workspace, questions, send, busy = false }) {
  const [drafts, setDrafts] = useState({});
  const round = workspace.clozeRound?.questions?.length ? workspace.clozeRound.questions : questions;
  const answers = workspace.clozeRound?.answers || {};
  const roundKey = round.map((item) => item.id).join("|");

  useEffect(() => {
    setDrafts({});
  }, [workspace.id, roundKey]);

  const total = round.length;
  const openIndex = round.findIndex((item) => !answers[item.id]);
  const currentIndex = openIndex === -1 ? Math.max(total - 1, 0) : openIndex;
  const step = round[currentIndex];
  if (!step) return null;

  const text = drafts[step.id] ?? "";
  const isLast = currentIndex >= total - 1;

  const handleSubmit = (e) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || busy || answers[step.id]) return;
    send("ANSWER_CLOZE_STEP", {
      stepId: step.id,
      question: step.question,
      value: clean,
    });
    toast.success(isLast ? "已保存" : "已保存，继续补充信息");
  };

  return (
    <section className="single-card" aria-label="当前推进问题">
      {total > 1 && (
        <div className="single-card-top">
          <span className="cloze-progress" aria-label={`第 ${currentIndex + 1} 题，共 ${total} 题`}>
            {currentIndex + 1} / {total}
          </span>
        </div>
      )}

      <h2 className="single-card-question">{step.question}</h2>
      {step.hint && <p className="single-card-hint">{step.hint}</p>}

      <form className="single-cloze-form" onSubmit={handleSubmit}>
        <div className="single-input-row">
          <input
            aria-label={step.question}
            placeholder={step.placeholder || "输入实际情况…"}
            value={text}
            onChange={(e) => setDrafts((prev) => ({ ...prev, [step.id]: e.target.value }))}
          />
        </div>
        <div className="single-confirm-row">
          <Button size="sm" type="submit" isDisabled={busy || !text.trim()}>
            {isLast ? "完成并进入抉择" : "下一步"}
          </Button>
        </div>
      </form>
    </section>
  );
}

/**
 * 题型二：单题选择卡（信息齐备后拍板，与上方当前演进节点一一对应）
 */
function ChoiceStepCard({ workspace, send, locked = false, busy = false }) {
  const candidates = workspace.candidates || [];

  const isCandidateBlocked = (c) =>
    c.blocked ||
    (workspace.criteria || []).some(
      (k) => k.priority === "必须满足" && workspace.cells?.[c.id]?.[k.id]?.status === "不满足",
    );

  const sourceOptions =
    workspace.activeCard?.kind === "choice" && workspace.activeCard.options?.length
      ? workspace.activeCard.options
      : candidates.map((candidate) => ({
          id: candidate.id,
          label: candidate.name,
          explanation: candidate.role || "",
        }));
  const fact = workspace.activeCard?.purpose === "fact";
  const rows = sourceOptions
    .filter(({ id }) => id !== customId)
    .map((option) => {
      const candidate = candidates.find((item) => item.id === option.id);
      return {
        id: option.id,
        name: option.label,
        role: option.explanation || "",
        blocked: !fact && candidate ? isCandidateBlocked(candidate) : false,
      };
    });
  if (workspace.activeCard?.custom) rows.push({ id: customId, name: "自定义", role: "", blocked: false });
  const viable = rows.filter((row) => !row.blocked);
  const previousAnswer = workspace.batchReplay?.answers[0];
  const [picked, setPicked] = useState(previousAnswer?.choiceId || "");
  const [customValue, setCustomValue] = useState(previousAnswer?.choiceId === customId ? previousAnswer.value : "");

  useEffect(() => {
    setPicked(previousAnswer?.choiceId || "");
    setCustomValue(previousAnswer?.choiceId === customId ? previousAnswer.value : "");
  }, [workspace.id, workspace.questionId, workspace.question, previousAnswer]);

  const isCustom = picked === customId;
  const canSubmit = viable.some((candidate) => candidate.id === picked) && (!isCustom || !!customValue.trim());
  const advice = workspace.choiceAdvice?.question === workspace.question ? workspace.choiceAdvice : null;
  const askXiaojing = () => {
    if (busy) return;
    const question = workspace.question || "这一题";
    send("SEND_CHAT", {
      text: `「${question}」这一题我不会${fact ? "写" : "选"}，想问问你的意见。`,
      advice: true,
    });
  };
  const handleConfirm = (e) => {
    e.preventDefault();
    if (busy || !canSubmit) return;
    send(fact ? "ANSWER_CHOICE" : "MAKE_DECISION", {
      choiceId: picked,
      customValue: customValue.trim(),
      rationale: "",
    });
    toast.success(fact ? "已保存回答" : "已保存本阶段决定");
  };

  return (
    <section className="single-card" aria-label="当前阶段选择">
      <h2 className="single-card-question">{workspace.question || "这一步你决定怎么选？"}</h2>
      {workspace.questionHint && <p className="single-card-hint">{workspace.questionHint}</p>}

      <form className="single-choice-form" onSubmit={handleConfirm}>
        <div className="single-options-list">
          {rows.map((cand) => {
            const blocked = cand.blocked;
            const selected = !blocked && picked === cand.id;
            const recommended = !blocked && advice?.optionId === cand.id;
            const customRow = cand.id === customId;
            const mark = (
              <>
                <span className={`single-radio ${selected ? "checked" : ""}`} aria-hidden="true" />
                <div className="single-option-text">
                  <div className="single-option-title">
                    <strong>{cand.name}</strong>
                    <span className="single-option-badges">
                      {recommended && (
                        <span className="single-option-recommend-tag">
                          <Sparkles size={12} aria-hidden="true" /> 小径推荐
                        </span>
                      )}
                      {blocked && <span className="single-option-flag">超出硬底线</span>}
                    </span>
                  </div>
                  {cand.role && <p>{cand.role}</p>}
                </div>
              </>
            );
            if (!customRow) {
              return (
                <button
                  key={cand.id}
                  type="button"
                  disabled={blocked || locked}
                  className={`single-option ${selected ? "selected" : ""} ${recommended ? "recommended" : ""} ${blocked ? "blocked" : ""}`}
                  onClick={() => !locked && !blocked && setPicked(cand.id)}
                >
                  {mark}
                </button>
              );
            }
            return (
              <div
                key={cand.id}
                className={`single-option single-option-custom-row ${selected ? "selected" : ""} ${recommended ? "recommended" : ""}`}
              >
                <button
                  type="button"
                  className="single-option-main"
                  disabled={locked}
                  onClick={() => !locked && setPicked(cand.id)}
                >
                  {mark}
                </button>
                {selected && !locked && (
                  <input
                    className="single-option-custom"
                    aria-label="自定义答案"
                    placeholder="写下你的选择"
                    maxLength={300}
                    value={customValue}
                    onChange={(event) => setCustomValue(event.target.value)}
                  />
                )}
              </div>
            );
          })}
        </div>

        {locked ? null : (
          <div className="single-confirm-row">
            {isLiveWorkspace(workspace) && (
              <Button size="sm" type="button" variant="secondary" isDisabled={busy} onPress={askXiaojing}>
                问问小径
              </Button>
            )}
            <Button size="sm" type="submit" isDisabled={busy || !canSubmit}>
              {fact ? "提交回答" : workspace.choiceLabel || "确认选择"}
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}

/**
 * 历史节点联动卡片：
 * - 完整展示该节点当时的全部备选项（当时已选 vs 当时未选一目了然）
 * - 点击任意未选项可直接在同阶段切出平行新分支（若该分支已存在则一键切换，绝不重复造垃圾节点）
 * - 填空型节点支持一键修改边界条件并切出新分支
 */
function HistoricalNodeCard({
  workspace,
  historyWorkspace,
  selectedNodeId,
  send,
  onBeginDraft,
  onViewNode,
  busy = false,
}) {
  const effectiveNodeId = selectedNodeId || (historyWorkspace?.decision ? historyWorkspace.headDecisionId : null);
  const node = (historyWorkspace?.decisionNodes || []).find((n) => n.id === effectiveNodeId);
  const snap = workspace.cardSnapshot;
  const chosenId = snap?.choiceId || workspace.decision?.choiceId || "";
  const isClozeSnap = snap?.kind === "cloze";

  const [pickedId, setPickedId] = useState(chosenId);
  const [note, setNote] = useState("");
  const [editingCloze, setEditingCloze] = useState(false);
  const [clozeText, setClozeText] = useState("");

  useEffect(() => {
    setPickedId(chosenId);
    setNote("");
    setEditingCloze(false);
    setClozeText("");
  }, [effectiveNodeId, chosenId]);

  const hasActiveDraft = !historyWorkspace?.decision && !!selectedNodeId;
  const isHeadConfirmed = !!historyWorkspace?.decision && effectiveNodeId === historyWorkspace.headDecisionId;
  const lockedHistory = (historyWorkspace?.showcase === "decision" || historyWorkspace?.adminPreview);

  const isCandidateBlocked = (c) =>
    c.blocked ||
    (workspace.criteria || []).some(
      (k) => k.priority === "必须满足" && workspace.cells?.[c.id]?.[k.id]?.status === "不满足",
    );

  const checkpoint = workspace.decision?.scope === "checkpoint";
  const options = checkpoint
    ? (snap?.options || []).map(({ id, label, explanation }) => ({
        id,
        name: label,
        role: explanation,
      }))
    : workspace.candidates || [];
  if (checkpoint && chosenId && !options.some(({ id }) => id === chosenId)) {
    options.push({ id: chosenId, name: snap?.chosenTitle || workspace.decision.choiceName });
  }
  const findSiblingForChoice = (cid) => {
    if (!node) return null;
    return (historyWorkspace?.decisionNodes || []).find(
      (n) =>
        n.id !== node.id &&
        (n.parentId || null) === (node.parentId || null) &&
        n.snapshot?.question === node.snapshot?.question &&
        (n.snapshot?.decision?.choiceId === cid || n.snapshot?.cardSnapshot?.choiceId === cid),
    );
  };

  const selectedSibling = pickedId && pickedId !== chosenId ? findSiblingForChoice(pickedId) : null;

  const rationale = snap?.rationale || workspace.decision?.rationale || "";

  return (
    <section className="single-card readonly" aria-label="阶段决策记录">
      <div className="single-card-top single-card-actions">
        {lockedHistory ? null : (
          <div className="single-readonly-actions">
            {!hasActiveDraft && node && !isHeadConfirmed && (
              <Button
                size="sm"
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  send("SWITCH_TO_NODE_BRANCH", { nodeId: node.id });
                  onViewNode(null);
                }}
              >
                切至此分支继续
              </Button>
            )}
            {isHeadConfirmed && (
              <Button
                size="sm"
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  send("REVERT_DECISION", { reason: "重新权衡本步选择" });
                  onViewNode(null);
                  toast.info("已解锁当前决断，可重新选择");
                }}
              >
                <RotateCcw size={12} /> 撤回重选
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                if (isClozeSnap) {
                  setEditingCloze(true);
                  return;
                }
                if (node && !isHeadConfirmed && options.length > 0) {
                  const alt = options.find((c) => c.id !== chosenId && !isCandidateBlocked(c));
                  if (alt) {
                    setPickedId(alt.id);
                    return;
                  }
                }
                onBeginDraft(node?.id || historyWorkspace?.headDecisionId);
              }}
            >
              从这一步重新调整
            </Button>
          </div>
        )}
      </div>

      <h2 className="single-card-question">{snap?.question || workspace.question || node?.title}</h2>
      {rationale ? <p className="single-card-hint">{rationale}</p> : null}
      {workspace.guided && workspace.decisionStage?.answers?.length > 0 && (
        <details className="guided-stage-record">
          <summary>本阶段依据</summary>
          <dl>
            {workspace.decisionStage.answers.map(({ question, value }, index) => (
              <div key={`${index}-${question}`}>
                <dt>{question}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      {isClozeSnap ? (
        <>
          <div className="snapshot-answer-line with-action">
            <div className="snapshot-answer-main">
              <Check size={15} />
              <strong>{snap.filledAnswer}</strong>
            </div>
            {node && !lockedHistory && (
              <button type="button" className="snapshot-inline-btn" onClick={() => setEditingCloze((v) => !v)}>
                <GitBranch size={12} />
                {editingCloze ? "取消修改" : "改条件开新分支"}
              </button>
            )}
          </div>

          {editingCloze && node && (
            <form
              className="single-cloze-form revise-cloze-box"
              onSubmit={(e) => {
                e.preventDefault();
                if (!clozeText.trim()) return;
                send("REVISE_NODE_CLOZE", {
                  nodeId: node.id,
                  value: clozeText.trim(),
                });
                onViewNode(null);
                toast.success("已按新边界切出平行分支");
              }}
            >
              <div className="single-input-row">
                <input
                  aria-label="修改阶段边界条件"
                  placeholder="输入调整后的预算或底线条件…"
                  value={clozeText}
                  onChange={(e) => setClozeText(e.target.value)}
                />
                <Button size="sm" type="submit" isDisabled={!clozeText.trim()}>
                  切出新分支
                </Button>
              </div>
            </form>
          )}
        </>
      ) : options.length > 0 ? (
        <div className="single-choice-form">
          <div className="single-options-list">
            {options.map((cand) => {
              const isOriginal = cand.id === chosenId;
              const blocked = !isOriginal && isCandidateBlocked(cand);
              const selected = pickedId === cand.id;
              const sibling = !isOriginal ? findSiblingForChoice(cand.id) : null;
              return (
                <button
                  key={cand.id}
                  type="button"
                  disabled={blocked || !node || lockedHistory}
                  className={`single-option ${selected ? "selected" : ""} ${isOriginal ? "was-chosen" : ""} ${blocked ? "blocked" : ""}`}
                  onClick={() => !lockedHistory && !blocked && node && setPickedId(cand.id)}
                >
                  <span className={`single-radio ${selected ? "checked" : ""}`} aria-hidden="true" />
                  <div className="single-option-text">
                    <div className="single-option-title">
                      <strong>{cand.name}</strong>
                      {isOriginal ? (
                        <span className="single-option-chosen-tag">{isHeadConfirmed ? "已选方案" : "当时已选"}</span>
                      ) : sibling ? (
                        <span className="single-option-branch-tag">已有分支：{sibling.title}</span>
                      ) : blocked ? (
                        <span className="single-option-flag">超出硬底线</span>
                      ) : node && !lockedHistory ? (
                        <span className="single-option-fork-hint">点此可改选开分支</span>
                      ) : null}
                    </div>
                    {cand.role && <p>{cand.role}</p>}
                  </div>
                </button>
              );
            })}
          </div>

          {!lockedHistory &&
            pickedId &&
            pickedId !== chosenId &&
            node &&
            (selectedSibling ? (
              <div className="single-confirm-row branch-switch-row">
                <span className="branch-switch-text">该选择已在上方演进树建有「{selectedSibling.title}」分支</span>
                <Button
                  size="sm"
                  onPress={() => {
                    send("SWITCH_TO_NODE_BRANCH", { nodeId: selectedSibling.id });
                    onViewNode(null);
                    toast.success(`已切换至「${selectedSibling.title}」分支`);
                  }}
                >
                  切换至该分支 <ArrowRight size={13} />
                </Button>
              </div>
            ) : (
              <form
                className="single-confirm-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  send("REVISE_NODE_CHOICE", {
                    nodeId: node.id,
                    choiceId: pickedId,
                    rationale: note.trim(),
                  });
                  onViewNode(null);
                  toast.success("已在同阶段切出新分支");
                }}
              >
                <input
                  aria-label="改选分支备注"
                  placeholder="选填：记一句为什么改走这条分支…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <Button size="sm" type="submit">
                  <GitBranch size={13} /> 改选此项并开新分支
                </Button>
              </form>
            ))}
        </div>
      ) : (
        <div className="snapshot-answer-line">
          <Check size={15} />
          <strong>已选：{snap?.chosenTitle || workspace.decision?.choiceName || node?.title}</strong>
        </div>
      )}
    </section>
  );
}

/**
 * 决策面板主卡片控制器：同一时刻严格只展示 1 张决策卡
 */
export function SingleDecisionCard({
  workspace,
  historyWorkspace,
  readOnly,
  selectedNodeId,
  send,
  onBeginDraft,
  onViewNode,
  busy = false,
  turn,
}) {
  if (turn) return <CardTurnStatus turn={turn} />;
  const node = historyWorkspace?.decisionNodes?.find(({ id }) => id === selectedNodeId);
  if (readOnly && node?.questionBatch) {
    return (
      <section className="single-card readonly" aria-label="阶段决策记录">
        <h2 className="single-card-question">{node.title}</h2>
        <dl className="batch-record">
          {node.questionBatch.answers.map(({ stepId, question, value }, index) => (
            <div key={stepId || index}>
              <dt>{question}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {workspace.decision?.rationale && <p className="single-card-hint">{workspace.decision.rationale}</p>}
        {historyWorkspace.showcase && node.id === historyWorkspace.sampleFork?.original && (
          <div className="single-confirm-row">
            <Button size="sm" variant="secondary" onPress={() => onViewNode(historyWorkspace.sampleFork.alternative)}>
              <GitBranch size={14} aria-hidden="true" /> 新建分支 · 申请转组
            </Button>
          </div>
        )}
        {!historyWorkspace.adminPreview && !historyWorkspace.archived && !historyWorkspace.showcase && (
          <div className="single-confirm-row">
            {isFactNode(node) && (
              <Button size="sm" variant="secondary" onPress={() => send("TOGGLE_KEY_FACT", { nodeId: node.id })}>
                {historyWorkspace.importantFacts?.includes(node.id) ? "取消关键标记" : "标为关键条件"}
              </Button>
            )}
            {node.id === historyWorkspace.headDecisionId && historyWorkspace.decision && (
              <Button size="sm" variant="secondary" onPress={() => onViewNode(null)}>
                返回当前进度
              </Button>
            )}
            {node.id !== historyWorkspace.headDecisionId && (
              <Button
                size="sm"
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  send("SWITCH_TO_NODE_BRANCH", { nodeId: node.id });
                  onViewNode(null);
                }}
              >
                切至此分支继续
              </Button>
            )}
            <Button size="sm" isDisabled={busy} onPress={() => onBeginDraft(node.id)}>
              <GitBranch size={14} aria-hidden="true" /> 重做这批问题
            </Button>
          </div>
        )}
      </section>
    );
  }
  if (workspace.closure) {
    const canResume =
      !historyWorkspace?.adminPreview && !historyWorkspace?.showcase && !historyWorkspace?.archived && !workspace.closure.final && (!workspace.closure.automatic || !selectedNodeId);
    const onResume = canResume
      ? () => {
          send("RESUME_WRAP_UP", { nodeId: selectedNodeId || null });
          if (selectedNodeId) onViewNode(null);
        }
      : undefined;
    return (
      <DecisionWrapUp
        key={`${workspace.id}:${workspace.closure.status}`}
        workspace={workspace}
        send={send}
        readOnly={readOnly}
        onResume={onResume}
        busy={busy}
      />
    );
  }
  if (readOnly && (historyWorkspace?.showcase === "decision" || historyWorkspace?.adminPreview) && !selectedNodeId && !historyWorkspace.decision) {
    if (workspace.pendingQuestions?.length)
      return <QuestionBatchCard questions={workspace.pendingQuestions} send={send} busy locked />;
    return <ChoiceStepCard workspace={workspace} send={send} locked busy={busy} />;
  }

  if (readOnly) {
    return (
      <HistoricalNodeCard
        workspace={workspace}
        historyWorkspace={historyWorkspace}
        selectedNodeId={selectedNodeId}
        send={send}
        busy={busy}
        onBeginDraft={onBeginDraft}
        onViewNode={onViewNode}
      />
    );
  }

  const pending = workspace.pendingQuestions || [];
  if (pending.length > 0) {
    if (isLiveWorkspace(workspace)) {
      return (
        <QuestionBatchCard
          key={JSON.stringify([workspace.batchReplay?.nodeId, pending.map(({ id, question }) => [id, question])])}
          questions={pending}
          send={send}
          busy={busy}
          recommendations={workspace.clozeAdvice}
          previousAnswers={workspace.batchReplay?.answers}
        />
      );
    }
    return <LegacyClozeStepCard workspace={workspace} questions={pending} send={send} busy={busy} />;
  }

  if (hasInterruptedCard(workspace)) {
    return (
      <section className="single-card" aria-label="已保存的回答">
        <h2 className="single-card-question">下一步尚未生成</h2>
        <p role="status">
          {workspace.pendingNodeTitle ? "你的选择已保存。" : "你的回答已保存。"}可以从这里继续，无需重新提交。
        </p>
        <Button size="sm" isDisabled={busy} onPress={() => send("REQUEST_NEXT_STAGE_CARD")}>
          重试生成
        </Button>
      </section>
    );
  }
  if (workspace.awaitingNextCard || workspace.pendingNodeTitle) {
    return (
      <section className="single-card" aria-label="已保存的回答">
        <h2 className="single-card-question">
          {workspace.guidancePending
            ? "准备决策背景"
            : workspace.pendingNodeTitle
              ? "本阶段决定已保存"
              : "这组事实已经记下"}
        </h2>
        <Button size="sm" isDisabled={busy} onPress={() => send("REQUEST_NEXT_STAGE_CARD")}>
          生成下一步
        </Button>
      </section>
    );
  }

  return <ChoiceStepCard workspace={workspace} send={send} busy={busy} />;
}
