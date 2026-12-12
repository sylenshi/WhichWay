import { useEffect, useState } from "react";
import { toast } from "@heroui/react";
import { ChevronDown, Copy, LoaderCircle, ThumbsDown, ThumbsUp, UsersRound } from "lucide-react";
import { getExpert } from "../../../shared/experts.mjs";
import { ExpertAvatar } from "../components/ExpertVisuals.jsx";
import brandIcon from "../assets/whichway-symbol.png";

const progressLabels = {
  organizing: ["正在整理上下文", "正在结合当前决策和已确认的信息。"],
  "waiting-model": ["等待模型响应", "正在根据这段对话准备回复。"],
  "consulting-select": ["正在匹配会诊专家", "小径正在根据当前议题挑选相关专家。"],
  "consulting-experts": ["专家团正在会诊", "多位专家正从各自专业视角并行分析当前局面。"],
  "consulting-synthesizing": ["小径正在汇总意见", "正在整合各位专家的共识与分歧，整理结论。"],
  "research-planning": ["正在规划资料查询", "正在确定哪些条件可以用公开资料核实。"],
  researching: ["正在查找公开资料", "正在查询与当前问题相关的资料。"],
  "research-summarizing": ["正在梳理检索结果", "正在整理找到的资料与适用条件。"],
  planning: ["正在拟定下一步", "正在整理可以推进当前决策的问题。"],
  summarizing: ["正在整理纪要", "正在汇总已有选择与待确认事项。"],
  checking: ["正在核对结果", "正在检查答案与当前决策条件是否一致。"],
  retrying: ["正在重新检查", "正在重试本轮的处理。"],
};

export function ChatProgress({ turn }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const item = turn.stages?.findLast(({ stage }) => Object.hasOwn(progressLabels, stage));
  const [label, description] = progressLabels[item?.stage || "waiting-model"];
  const seconds = Math.max(0, Math.floor((now - turn.startedAt) / 1000));

  return (
    <div className="chat-progress">
      <div className="chat-progress-heading">
        <img src={brandIcon} width="17" height="17" alt="" />
        <strong>小径</strong>
        <span className="chat-progress-elapsed">已处理 {seconds}s</span>
      </div>
      <div className="chat-progress-stage" role="status">
        <span>
          <LoaderCircle size={14} aria-hidden="true" />
          {label}
        </span>
        <span>{description}</span>
        {item?.detail?.text && (
          <span className="chat-progress-detail">
            {item.detail.label} · {item.detail.text}
          </span>
        )}
      </div>
    </div>
  );
}

export function ChatReplyActions({ id, text }) {
  const key = `whichway-chat-vote:${id}`;
  const [vote, setVote] = useState(() => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  });

  const rate = (value) => {
    const next = vote === value ? null : value;
    setVote(next);
    try {
      if (next) localStorage.setItem(key, next);
      else localStorage.removeItem(key);
    } catch {
      /* 不影响在当前窗口反馈。 */
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("已复制回复");
    } catch {
      toast.danger("无法访问剪贴板，请选中文字复制。");
    }
  };

  return (
    <div className="chat-reply-actions" role="group" aria-label="回复操作">
      <button type="button" aria-label="点赞" title="点赞" aria-pressed={vote === "up"} onClick={() => rate("up")}>
        <ThumbsUp size={14} />
      </button>
      <button type="button" aria-label="点踩" title="点踩" aria-pressed={vote === "down"} onClick={() => rate("down")}>
        <ThumbsDown size={14} />
      </button>
      <button type="button" aria-label="复制" title="复制" onClick={copy}>
        <Copy size={14} />
      </button>
    </div>
  );
}

export function ExpertConsultations({ consultations }) {
  if (!Array.isArray(consultations) || !consultations.length) return null;
  return (
    <details className="expert-consultations" open>
      <summary className="expert-consultations-summary">
        <UsersRound size={13} aria-hidden="true" />
        <span>专家会诊 · {consultations.length} 位专家参与</span>
        <ChevronDown size={13} className="expert-consultations-chevron" aria-hidden="true" />
      </summary>
      <ul className="expert-consultations-list">
        {consultations.map((item, index) => {
          const expert = getExpert(item.expertId);
          return (
            <li key={[item.expertId, index].join("-")}>
              <details className="expert-consultation-card">
                <summary className="expert-consultation-toggle">
                  <span className="expert-consultation-head">
                    {expert && <ExpertAvatar expert={expert} compact />}
                    <strong>{expert?.name || item.expertId}</strong>
                    <span className="expert-consultation-action">
                      <span className="expert-consultation-expand">展开全文</span>
                      <span className="expert-consultation-collapse">收起</span>
                      <ChevronDown size={13} aria-hidden="true" />
                    </span>
                  </span>
                  <span className="expert-consultation-preview" aria-hidden="true">
                    {[item.stance, item.analysis].filter(Boolean).join("\n")}
                  </span>
                </summary>
                <div className="expert-consultation-body">
                  {item.stance && <p className="expert-consultation-stance">{item.stance}</p>}
                  {item.analysis && <p className="expert-consultation-analysis">{item.analysis}</p>}
                  {item.blindSpot && (
                    <p className="expert-consultation-blindspot">
                      <span>盲区提醒</span>
                      {item.blindSpot}
                    </p>
                  )}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
