import { useEffect, useState } from "react";
import { toast } from "@heroui/react";
import { Copy, LoaderCircle, ThumbsDown, ThumbsUp } from "lucide-react";
import brandIcon from "../assets/whichway-symbol.png";

const progressLabels = {
  organizing: ["正在整理上下文", "正在结合当前决策和已确认的信息。"],
  "waiting-model": ["等待模型响应", "正在根据这段对话准备回复。"],
  "research-planning": ["正在规划资料查询", "正在确定哪些条件可以用公开资料核实。"],
  researching: ["正在查找公开资料", "正在查询与当前问题相关的资料。"],
  "research-filtering": ["正在筛选资料", "正在合并重复资料并核对相关性。"],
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
