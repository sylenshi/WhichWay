import { DecisionMemory } from "../components/DecisionMemory.jsx";
import { useState } from "react";
import { Button } from "@heroui/react";
import { ArrowRight, BookOpen, Brain, ChevronRight, History, Sparkles } from "lucide-react";
import { DecisionScenarioCarousel } from "./DecisionScenarioCarousel.jsx";
import { Xiaojing } from "../components/Xiaojing.jsx";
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
      <div className="home-content">
        <header className="home-head">
          <h1>
            最近，有什么<span>拿不准</span>的事？
          </h1>
          <p>
            和小径聊聊，一起理清思路，
            <wbr />
            比较选择，找到下一步。
          </p>
        </header>

        <section className="home-compose" aria-label="直接开始">
          <Xiaojing />
          <textarea
            rows={2}
            value={draft}
            aria-label="你正在考虑的决定"
            placeholder="比如，两个 Offer，一个薪资高，一个成长快，该怎么选？"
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
            <DecisionMemory
              workspace={{ memorySettings }}
              profile={memoryProfile}
              message={draft}
              onChange={setSettings}
            />
            <span className="home-send-hint">按 Enter 发送</span>
            <Button className="home-send" variant="primary" onPress={start} isDisabled={!canSend}>
              <Sparkles size={16} aria-hidden="true" /> 开始梳理
            </Button>
          </div>
        </section>

        <DecisionScenarioCarousel onStart={(message) => onStartDecision(message, memorySettings)} />

        <section className="home-section" aria-labelledby="home-samples-title">
          <div className="home-section-head">
            <h2 id="home-samples-title">
              <BookOpen size={20} aria-hidden="true" />
              决策示例
            </h2>
            <span className="home-muted">虚构场景 · 只读体验</span>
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
                      {isDecision ? "有了转组机会，留下还是换个团队？" : "直接秋招还是申请港硕，这学期该怎么安排？"}
                    </small>
                    <span className="home-sample-cta">
                      查看示例 <ArrowRight size={14} aria-hidden="true" />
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
              <Brain className="home-panel-icon" size={19} aria-hidden="true" />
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
                <p>添加偏好或导入简历，让小径了解你的经历和目标。</p>
              </div>
            )}
          </section>

          <section className="home-panel" aria-labelledby="home-recent-title">
            <div className="home-panel-head">
              <History className="home-panel-icon" size={19} aria-hidden="true" />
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
    </div>
  );
}
