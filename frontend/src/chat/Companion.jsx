import { useEffect, useRef, useState } from "react";
import { Button, ScrollShadow } from "@heroui/react";
import { PanelRight, UsersRound, X } from "lucide-react";
import { getExpert } from "../../../shared/experts.mjs";
import { ExpertAvatar } from "../components/ExpertVisuals.jsx";
import brandIcon from "../assets/whichway-symbol.png";
import { SentDocument, documentOnlyMessage } from "../documents/DocumentAttachment.jsx";
import { InlineCitations } from "../documents/SourceLibrary.jsx";
import { isLiveWorkspace } from "../state/index.js";
import { ChatProgress, ChatReplyActions, ExpertConsultations } from "./ChatResponse.jsx";
import { SideComposer } from "./Composer.jsx";

export function Companion({
  workspace,
  readOnly = false,
  busy = false,
  showPending,
  turn,
  selection,
  onClearSelection,
  onToggleConsultation,
  onCloseRight,
  send,
}) {
  const [message, setMessage] = useState("");
  const chatRef = useRef(null);
  const chat = workspace.chat || [];
  const candidate = (workspace.candidates || []).find((c) => c.id === selection?.candidateId);
  const criterion = (workspace.criteria || []).find((c) => c.id === selection?.criterionId);
  const lockedCopy = workspace.archived
    ? "已归档，不能继续对话"
    : workspace.showcase
      ? "当前为示例项目，请勿在此对话"
      : workspace.closure?.final
        ? "本次讨论已结束"
        : workspace.closure?.automatic
          ? "纪要已生成，可在主页面选择继续讨论"
          : workspace.closure?.status === "waiting"
            ? "等待回看条件，可以从纪要继续"
            : workspace.closure
              ? "已保存决策纪要，可以从纪要继续"
              : "正在回看历史，不能在此对话";
  useEffect(() => {
    chatRef.current?.scrollTo?.({ top: chatRef.current.scrollHeight });
  }, [workspace.chat?.length, showPending]);
  const sendMessage = (attachment) => {
    const text = message.trim();
    if ((!text && !attachment) || busy || readOnly) return;
    send("SEND_CHAT", {
      text: text || documentOnlyMessage,
      attachment,
      context: candidate && criterion ? { candidateId: candidate.id, criterionId: criterion.id } : null,
    });
    setMessage("");
  };
  return (
    <>
      <div className="agent-head">
        <div className="agent-heading">
          <span className="agent-accent" aria-hidden="true" />
          <strong>小径</strong>
          <span>决策 Copilot</span>
        </div>
        <div className="agent-head-actions">
          {!readOnly && isLiveWorkspace(workspace) && onToggleConsultation && (
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(workspace.expertConsultation)}
              disabled={busy}
              className={`agent-consult-toggle${workspace.expertConsultation ? " is-on" : ""}`}
              onClick={onToggleConsultation}
              title={workspace.expertConsultation ? "专家会诊已开启，点击关闭" : "开启专家会诊"}
            >
              <UsersRound size={12} aria-hidden="true" />
              <span>{workspace.expertConsultation ? "会诊已开" : "专家会诊"}</span>
            </button>
          )}
          <Button
            isIconOnly
            variant="ghost"
            size="sm"
            className="agent-close"
            aria-label="收起右侧栏"
            onPress={onCloseRight}
          >
            <PanelRight size={16} />
          </Button>
        </div>
      </div>
      <ScrollShadow
        ref={chatRef}
        className="project-chat-stream pure-chat-scroll"
        id="copilot-panel"
        role="region"
        aria-label="小径 对话"
      >
        {!chat.length && <p className="copilot-empty-guide">随时聊聊刚收到的新消息或你的犹豫。</p>}
        {chat.map((m) => (
          <div
            className={`chat-message ${m.who === "you" ? "user" : "assistant"}`}
            key={m.id}
            aria-label={m.who === "you" ? "你" : getExpert(m.expertId)?.name || "小径"}
          >
            {m.who !== "you" && (
              <div className="chat-who">
                {getExpert(m.expertId) ? (
                  <ExpertAvatar expert={getExpert(m.expertId)} compact />
                ) : (
                  <img src={brandIcon} width="16" height="16" alt="" />
                )}
                <span>{getExpert(m.expertId)?.name || "小径"}</span>
              </div>
            )}
            {m.who !== "you" && <ExpertConsultations consultations={m.consultations} />}
            <p>{m.text}</p>
            <SentDocument attachment={m.attachment} />
            <InlineCitations workspace={workspace} ids={m.citedIds} />
            {m.who !== "you" && <ChatReplyActions id={`${m.id}:${m.regeneratedAt || 0}`} text={m.text} />}
          </div>
        ))}
        {showPending && <ChatProgress turn={turn} />}
      </ScrollShadow>
      <div className="project-chat-compose">
        {!readOnly && candidate && criterion && (
          <div className="copilot-context-bar">
            <span>
              围绕：
              <strong>
                {candidate.name} · {criterion.name}
              </strong>
            </span>
            <button type="button" aria-label="清除选中格点" onClick={onClearSelection}>
              <X size={12} />
            </button>
          </div>
        )}
        <SideComposer
          locked={readOnly}
          placeholder={readOnly ? lockedCopy : "跟问径聊聊新情况或你的纠结…"}
          label={readOnly ? lockedCopy : "向问径发消息"}
          value={message}
          onChange={setMessage}
          onSend={sendMessage}
          disabled={busy}
        />
      </div>
    </>
  );
}
