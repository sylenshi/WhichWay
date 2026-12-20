import { DecisionMemory } from "../components/DecisionMemory.jsx";
import { useState } from "react";
import { Button } from "@heroui/react";
import { ArrowRight, Brain, ChevronRight, ClipboardList } from "lucide-react";
import { DecisionScenarioCarousel } from "./DecisionScenarioCarousel.jsx";
import mascotArt from "../assets/home-xiaojing-brand.webp";
import brandIcon from "../assets/whichway-symbol.png";
import educationArt from "../assets/home-sample-education-coral.webp";
import careerArt from "../assets/home-sample-career-wheat.webp";

import { sortRecentWorkspaces } from "../lib/recent-workspaces.js";
import {
  DocumentDraft,
  DocumentUploadButton,
  documentOnlyMessage,
  useDocumentAttachment,
} from "../documents/DocumentAttachment.jsx";
import "./home.css";

export function HomePage({
  memoryProfile,
  workspaces = [],
  showcases = [],
  onStartDecision,
  onSubmitDecision,
  onOpenMemory,
  onOpenWorkspace,
}) {
  const entries = memoryProfile?.entries || [];
  const [memorySettings, setSettings] = useState();
  const [draft, setDraft] = useState("");
  const document = useDocumentAttachment();
  const canSend = document.ready && Boolean(draft.trim() || document.attachment);
  const recent = sortRecentWorkspaces(
    workspaces.filter(
      (item) =>
        !item.showcase &&
        !item.archived &&
        (item.id !== "ws-live" ||
          item.formed ||
          item.title !== "新决策" ||
          item.chat?.some(({ who }) => who === "you")),
    ),
  ).slice(0, 2);
  const preview = entries.slice(0, 3);

  const start = () => {
    if (!canSend) return;
    onSubmitDecision({ memorySettings, text: draft.trim() || documentOnlyMessage, attachment: document.attachment });
    setDraft("");
    document.clear();
  };

  return (
    <div className="home-page">
      <header className="home-head">
        <h1>
          拿不准的决策，
          <span className="home-slogan-quote">
            「
            <span className="home-slogan-name">
              小径
              <span className="home-mascot" aria-hidden="true">
                <img src={mascotArt} alt="" width="360" height="276" draggable="false" />
                <img className="home-mascot-symbol" src={brandIcon} width="64" height="64" alt="" />
                <span className="home-mascot-eyelid" />
                <span className="home-mascot-eyelid" />
              </span>
            </span>
            」
          </span>
          陪你捋清楚
        </h1>
      </header>

      <section className="home-compose" aria-label="直接开始">
        <textarea
          rows={2}
          value={draft}
          aria-label="你正在考虑的决定"
          placeholder="比如，拿到两个 Offer，不知道选哪个…"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              start();
            }
          }}
        />
        <DocumentDraft document={document} />
        <div className="home-compose-foot">
          <DocumentUploadButton document={document} />
          <DecisionMemory workspace={{ memorySettings }} profile={memoryProfile} message={draft} onChange={setSettings} />
          <span className="home-muted">按 Enter 发送</span>
          <Button variant="primary" onPress={start} isDisabled={!canSend}>
            开始梳理 <ArrowRight size={14} />
          </Button>
        </div>
      </section>

      <section className="home-section" aria-labelledby="home-scenes-title">
        <div className="home-section-head">
          <h2 id="home-scenes-title">从这些场景开始</h2>
          <span className="home-muted">升学、实习、Offer，点一下就能开始</span>
        </div>
        <DecisionScenarioCarousel onStart={(message) => onStartDecision(message, memorySettings)} />
      </section>

      <section className="home-section" aria-labelledby="home-samples-title">
        <div className="home-section-head">
          <h2 id="home-samples-title">决策示例</h2>
          <span className="home-muted">虚构场景 · 可交互的只读示例</span>
        </div>
        <div className="home-samples">
          {showcases.map((item) => {
            const isDecision = item.showcase === "decision";
            return (
              <button
                key={item.id}
                type="button"
                className={`home-sample home-sample--${isDecision ? "career" : "education"}`}
                onClick={() => onOpenWorkspace?.(item.id)}
              >
                <img className="home-sample-art" src={isDecision ? careerArt : educationArt} alt="" loading="lazy" />
                <span className="home-sample-copy">
                  <span className="home-sample-badge">{isDecision ? "分支与画板" : "对话与查证"}</span>
                  <strong>{item.title}</strong>
                  <small>
                    {isDecision ? "出现转组机会后，回到原来的选择，对比两条路径。" : "直接秋招还是申请港硕，这学期该怎么安排？"}
                  </small>
                  <span className="home-sample-cta">
                    打开 <ArrowRight size={13} aria-hidden="true" />
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="home-overview">
        <section className="home-panel" aria-labelledby="home-memory-title">
          <div className="home-panel-head">
            <Brain className="home-panel-icon" size={16} aria-hidden="true" />
            <h2 id="home-memory-title">小径记住的你</h2>
            <button type="button" className="home-link" onClick={onOpenMemory}>
              全部记忆 <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
          {entries.length ? (
            <div className="home-list">
              {preview.map((entry) => (
                <div key={entry.id} className="home-memory">
                  <span className="home-memory-type">{entry.section}</span>
                  <span className="home-memory-text">{entry.text}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="home-empty">
              <p>还没有记忆。上传一份简历，或先聊两句，我会记住关键信息。</p>
            </div>
          )}
        </section>

        <section className="home-panel" aria-labelledby="home-recent-title">
          <div className="home-panel-head">
            <ClipboardList className="home-panel-icon" size={16} aria-hidden="true" />
            <h2 id="home-recent-title">最近决策</h2>
            {recent.length > 0 && <span className="home-panel-count">{recent.length} 个</span>}
          </div>
          <div className="home-list">
            {recent.length ? (
              recent.map((item) => (
                <button key={item.id} type="button" className="home-row" onClick={() => onOpenWorkspace?.(item.id)}>
                  <span className="home-row-text">
                    <strong>{item.title}</strong>
                    <small>{item.formed ? "决策台" : "梳理中"}</small>
                  </span>
                  <span className="home-row-meta">
                    打开 <ChevronRight size={14} aria-hidden="true" />
                  </span>
                </button>
              ))
            ) : (
              <div className="home-empty">还没有决策。可以在上方输入问题，或从一个场景开始。</div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
