import { useEffect, useRef, useState } from "react";
import { toast } from "@heroui/react";
import { Plus, Sparkles } from "lucide-react";
import { getExpert } from "../../../shared/experts.mjs";
import { ExpertAvatar } from "../components/ExpertVisuals.jsx";
import brandIcon from "../assets/whichway-symbol.png";
import {
  DocumentDraft,
  DocumentUploadButton,
  SentDocument,
  documentOnlyMessage,
  useDocumentAttachment,
} from "../documents/DocumentAttachment.jsx";
import { ResearchSources } from "../documents/SourceLibrary.jsx";
import { ComposerSendButton } from "./Composer.jsx";
import { InsightCard } from "./InsightCard.jsx";

export function Icebreaker({
  workspace,
  send,
  onOpenExample,
  initialMessage = "",
  readOnly = false,
  busy = false,
  pendingText = "正在整理…",
}) {
  const [message, setMessage] = useState(initialMessage);
  const document = useDocumentAttachment();
  const canSend = document.ready && Boolean(message.trim() || document.attachment);
  const streamRef = useRef(null);
  const fieldRef = useRef(null);
  const grown = message.length > 0;
  const lastInsight = workspace.chat?.at(-1)?.insight;
  const mustReview = (workspace.coldStartTurns || 0) >= 6 && lastInsight?.foundation && lastInsight.status === "待确认";
  // 收起过一次的草案不整卡弹出，只在输入框上方留一条提示，想看再点开。
  const quietDraft =
    !readOnly && !mustReview && lastInsight?.quiet && lastInsight.status === "待确认" ? lastInsight : null;
  const sendText = () => {
    if (!canSend || busy || mustReview || readOnly) return;
    send("SEND_CHAT", { text: message.trim() || documentOnlyMessage, attachment: document.attachment });
    setMessage("");
    document.clear();
  };
  useEffect(() => {
    streamRef.current?.scrollTo?.({
      top: streamRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [workspace.chat?.length]);
  useEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    if (!message) {
      el.style.height = "22px";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 22), 168)}px`;
  }, [message]);
  return (
    <div className="chat-cabin">
      <header className="cabin-head">
        <div className="cabin-title">
          <div>
            <strong>{workspace.title}</strong>
            <small>
              {workspace.archived ? "已归档 · 只读" : readOnly ? "示例对话 · 只读" : "问径 · 长程决策前期梳理"}
            </small>
          </div>
        </div>
      </header>

      <div className="cabin-stream" ref={streamRef}>
        <div className="cabin-stream-inner">
          {(workspace.chat || []).map((m) => (
            <div className={`cabin-msg ${m.who === "you" ? "you" : "ai"}`} key={m.id}>
              {m.who === "ai" && (
                <div className="cabin-agent-row">
                  {getExpert(m.expertId) ? (
                    <ExpertAvatar expert={getExpert(m.expertId)} compact />
                  ) : (
                    <img src={brandIcon} width="22" height="22" alt="" />
                  )}
                  <span>{getExpert(m.expertId)?.name || "小径AI"}</span>
                </div>
              )}
              <div className="cabin-bubble">
                <p>{m.text}</p>
                <SentDocument attachment={m.attachment} />
                <ResearchSources sources={m.sources} />
              </div>
              {m.insight && !m.insight.quiet && !workspace.archived && (!readOnly || onOpenExample) && (
                <InsightCard
                  insight={m.insight}
                  onAccept={() => {
                    if (readOnly) {
                      onOpenExample(m.insight.foundation);
                      return;
                    }
                    send("ACCEPT_INSIGHT", m.insight.id);
                    toast.success("已开启长程陪跑面板");
                  }}
                  onDismiss={
                    readOnly || (mustReview && m.insight === lastInsight)
                      ? undefined
                      : () => send("DISMISS_INSIGHT", m.insight.id)
                  }
                />
              )}
            </div>
          ))}
          {busy && (
            <div className="cabin-msg ai">
              <div className="cabin-bubble">
                <p>{pendingText}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      <footer className="cabin-dock">
        {readOnly || mustReview ? (
          <div className="cabin-dock-inner">
            <div className="cabin-composer is-locked">
              <button type="button" className="cabin-plus" disabled aria-label="上传资料">
                <Plus size={16} />
              </button>
              <textarea
                rows={1}
                readOnly
                disabled
                aria-label={
                  mustReview
                    ? "开启决策台后继续梳理"
                    : workspace.archived
                      ? "已归档，不能继续对话"
                      : "当前为示例项目，请勿在此对话"
                }
                placeholder={
                  mustReview
                    ? "开启决策台后继续梳理"
                    : workspace.archived
                      ? "已归档，不能继续对话"
                      : "当前为示例项目，请勿在此对话"
                }
                value=""
              />
              <ComposerSendButton disabled />
            </div>
          </div>
        ) : (
          <div className="cabin-dock-inner">
            {quietDraft && (
              <button
                type="button"
                className="cabin-draft-hint"
                aria-label={`查看开场草案：${quietDraft.title}`}
                onClick={() => send("SHOW_QUIET_DRAFT", quietDraft.id)}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>小径AI 整理了一份草案「{quietDraft.title}」，想看看就点开</span>
              </button>
            )}
            <DocumentDraft document={document} />
            <div className={`cabin-composer ${grown ? "is-grown" : ""}`}>
              <DocumentUploadButton document={document} disabled={busy} />
              <textarea
                ref={fieldRef}
                rows={1}
                aria-label="向问径发消息"
                placeholder="说说你目前的处境与顾虑…"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={busy}
                onKeyDown={(e) => {
                  if (busy) return;
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    sendText();
                  }
                }}
              />
              <ComposerSendButton disabled={busy || !canSend} onClick={sendText} />
            </div>
          </div>
        )}
      </footer>
    </div>
  );
}
