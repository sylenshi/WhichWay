import React, { useEffect, useState } from "react";
import { Button, toast } from "@heroui/react";
import { ChevronDown } from "lucide-react";

export function DecisionChoice({ candidate, workspace, send, canRemove }) {
  const [editing, setEditing] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [reason, setReason] = useState("");
  const [fallback, setFallback] = useState("");
  const [showFallback, setShowFallback] = useState(false);
  const decision = workspace.decision;
  const selected = decision?.choiceId === candidate.id;
  const primary = ["当前主线", "重点推进"].includes(candidate.status);
  const reset = () => {
    setEditing(false);
    setReason("");
    setFallback("");
    setShowFallback(false);
  };
  useEffect(() => {
    reset();
    setViewing(false);
  }, [decision?.choiceId]);
  const canSetPrimary = !primary && !decision;
  const removable = canRemove && !selected;
  return (
    <div className="candidate-choice">
      <div className="candidate-choice-tools">
        {candidate.blocked && !decision && (
          <button
            type="button"
            className="choice-trigger blocked"
            onClick={() =>
              toast.info(
                "该机会未达到已确认的硬门槛，已移出可选主选。原因见对应引用详情。",
              )
            }
          >
            已排除，查看原因
          </button>
        )}
        {(!decision || selected) && !candidate.blocked && (
          <button
            type="button"
            className="choice-trigger"
            aria-expanded={selected ? viewing || editing : editing}
            onClick={() => {
              if (editing) {
                reset();
                setViewing(false);
              } else if (selected) setViewing((v) => !v);
              else setEditing(true);
            }}
          >
            {editing || viewing ? "收起" : selected ? "查看决定" : "选择此项"}
            <ChevronDown size={11} />
          </button>
        )}
        {(canSetPrimary || removable) && (
          <details className="candidate-options">
            <summary aria-label={`${candidate.name}的更多操作`}>···</summary>
            <div>
              {canSetPrimary && (
                <button
                  type="button"
                  onClick={(e) => {
                    send("SET_PRIMARY_CANDIDATE", candidate.id);
                    e.currentTarget.closest("details").open = false;
                  }}
                >
                  设为主线
                </button>
              )}
              {removable && (
                <button
                  type="button"
                  onClick={() => send("TOGGLE_ARENA_CANDIDATE", candidate.id)}
                >
                  移出比较
                </button>
              )}
            </div>
          </details>
        )}
      </div>
      {selected && viewing && !editing && (
        <div className="choice-details">
          <span>{decision.decidedAt}</span>
          <p>{decision.rationale}</p>
          {decision.fallback && <p>备选安排：{decision.fallback}</p>}
          <button
            type="button"
            className="field-edit"
            onClick={() => setEditing(true)}
          >
            撤回重选
          </button>
        </div>
      )}
      {editing && (
        <form
          className="choice-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (selected && !reason.trim()) return;
            if (selected) {
              send("REVERT_DECISION", { reason: reason.trim() });
              toast.info("已撤回，原决定保留在分支树中");
            } else {
              send("MAKE_DECISION", {
                choiceId: candidate.id,
                rationale: reason.trim(),
                fallback: fallback.trim(),
              });
              toast.success("决定已保存");
            }
            reset();
          }}
        >
          <label>
            {selected ? "撤回原因" : "选择理由"}
            <textarea
              autoFocus
              required={selected}
              aria-label={`${candidate.name}的${selected ? "撤回原因" : "选择理由"}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                selected ? "什么变化影响了原决定？" : "可选：补充这次取舍的理由"
              }
            />
          </label>
          {!selected &&
            (showFallback ? (
              <label>
                备选安排
                <input
                  value={fallback}
                  onChange={(e) => setFallback(e.target.value)}
                  placeholder="如果前提变化，如何调整"
                />
              </label>
            ) : (
              <button
                type="button"
                className="field-edit"
                onClick={() => setShowFallback(true)}
              >
                补充备选安排
              </button>
            ))}
          <div className="choice-form-actions">
            <Button size="sm" type="submit" isDisabled={selected && !reason.trim()}>
              {selected ? "确认撤回" : "确认选择"}
            </Button>
            <Button size="sm" variant="ghost" onPress={reset}>
              取消
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

// The same result editor handles cell-linked questions and legacy unassigned questions.
export function VerificationItem({
  action,
  send,
  candidateName,
  readOnly = false,
  draft: suppliedDraft,
  onDraftChange,
}) {
  const [local, setLocal] = useState({});
  const draft = suppliedDraft || local;
  const setDraft = onDraftChange || setLocal;
  const patch = (values) => setDraft({ ...draft, ...values });
  return (
    <div className="verification-item">
      <div>
        <span className="verification-title">{action.title}</span>
        <span className="verification-meta">
          {candidateName}
          {candidateName && action.due ? " · " : ""}
          {action.due}
        </span>
      </div>
      {!readOnly && (
        <div className="verification-tools">
          <button
            type="button"
            onClick={() => patch({ editing: !draft.editing })}
            aria-expanded={!!draft.editing}
          >
            {draft.editing ? "收起" : "记结果"}
          </button>
          <button
            type="button"
            onClick={() => send("COMPLETE_ACTION", action.id)}
          >
            标为完成
          </button>
        </div>
      )}
      {!readOnly && draft.editing && (
        <form
          className="result-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.text?.trim()) return;
            send("NOTE_RESULT", {
              id: action.id,
              text: draft.text.trim(),
              status: draft.status || "待核实",
            });
            setDraft({});
            toast.success("核实结果已保存");
          }}
        >
          <textarea
            autoFocus
            aria-label="核实结果"
            placeholder="记录问到的实际情况"
            value={draft.text || ""}
            onChange={(e) => patch({ text: e.target.value })}
            required
          />
          <label>
            更新判定
            <select
              aria-label="核实后的判定"
              value={draft.status || "待核实"}
              onChange={(e) => patch({ status: e.target.value })}
            >
              {["待核实", "满足", "部分满足", "不满足"].map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          <div>
            <Button size="sm" type="submit" isDisabled={!draft.text?.trim()}>
              保存结果
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onPress={() => patch({ editing: false })}
            >
              取消
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
