import { authenticatedFetch } from "../lib/authenticated-fetch.js";
import { useEffect, useRef, useState } from "react";
import { FileText, LoaderCircle } from "lucide-react";
import {
  resumeDocxType,
  resumeEndpoint,
  resumeFileLimit,
  resumeFileTooLargeMessage,
  resumePdfType,
  resumeTextLimit,
  resumeTextTooLongMessage,
} from "../../../shared/resume.mjs";

import exploringArt from "../assets/resume-exploring.png";

const uploadTypes = new Map([
  ["pdf", resumePdfType],
  ["docx", resumeDocxType],
]);

export function ResumeImport({ onImport, disabled = false }) {
  const fileInput = useRef(null);
  const pending = useRef(null);
  const [file, setFile] = useState(null);
  const [text, setText] = useState("");
  const [draft, setDraft] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const selected = draft.filter((entry) => entry.selected);

  useEffect(
    () => () => {
      const controller = pending.current;
      pending.current = null;
      controller?.abort();
    },
    [],
  );

  function clearDraft() {
    setDraft([]);
    setError("");
    setStatus("");
  }

  async function parse(event) {
    event.preventDefault();
    if (disabled || pending.current || (!file && !text.trim())) return;
    clearDraft();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      if (file && !file.size) throw new Error("这份简历是空文件。");
      if (file?.size > resumeFileLimit) throw new Error(resumeFileTooLargeMessage);
      const extension = file?.name.split(".").pop().toLowerCase();
      const type = uploadTypes.get(extension) || "application/json";
      let body = file;
      if (type === "application/json") {
        let content = text;
        if (file) {
          if (!/\.(txt|md|markdown|tex)$/i.test(file.name)) {
            throw new Error("请选择 PDF、DOCX、TXT、Markdown 或 TeX 文件。");
          }
          content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
        }
        if (!content.trim()) throw new Error("简历里没有可读文字。");
        if (content.length > resumeTextLimit) throw new Error(resumeTextTooLongMessage);
        body = JSON.stringify({ text: content });
      }
      const response = await authenticatedFetch(resumeEndpoint, {
        method: "POST",
        headers: { "Content-Type": type },
        body,
        signal: controller.signal,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(result?.entries)) {
        throw new Error(result?.error || "无法连接简历解析服务，请稍后再试。");
      }
      if (pending.current !== controller) return;
      setDraft(result.entries.map((entry) => ({ ...entry, selected: true })));
      setStatus(
        result.entries.length
          ? `已提取 ${result.entries.length} 条候选记忆，请对照原文确认。`
          : "没有提取到可核对的经历、项目、教育背景或技能。",
      );
    } catch (failure) {
      if (pending.current === controller) {
        setError(
          failure instanceof TypeError
            ? "无法读取文件或连接解析服务。请使用 UTF-8 文本，或检查服务是否已启动。"
            : failure.message,
        );
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  function save() {
    if (disabled) return;
    const result = onImport(selected.map(({ section, text }) => ({ section, text })));
    if (result.error) {
      setError(result.error);
      return;
    }
    setDraft([]);
    setText("");
    setFile(null);
    fileInput.current.value = "";
    setError("");
    setStatus(result.count ? `已将 ${result.count} 条简历记录保存到我的记忆。` : "这些记录已在我的记忆中。");
  }

  return (
    <section className="memory-section resume-import" aria-labelledby="resume-import-title">
      <header className="memory-section-header">
        <div>
          <h2 id="resume-import-title">
            <span className="memory-section-icon">
              <FileText size={18} aria-hidden="true" />
            </span>
            简历解析
          </h2>
          <p>提取教育背景、经历、技能和项目，核对后存入「我的记忆」。</p>
        </div>
        <img className="memory-header-character" src={exploringArt} alt="" />
      </header>
      <div className="memory-panel resume-import-panel" aria-busy={busy || disabled}>
        <form className="resume-import-form" onSubmit={parse}>
          <div className="resume-import-field">
            <label htmlFor="resume-file">上传简历文件</label>
            <input
              id="resume-file"
              ref={fileInput}
              type="file"
              disabled={busy || disabled}
              accept=".pdf,.docx,.txt,.md,.markdown,.tex"
              aria-describedby="resume-formats"
              onChange={(event) => {
                const chosen = event.target.files[0] || null;
                setFile(chosen);
                if (chosen) setText("");
                clearDraft();
              }}
            />
            <p id="resume-formats">PDF、DOCX、TXT、Markdown 或 TeX，最多 10 MB。PDF 需要可复制的文字层。</p>
          </div>
          <div className="resume-import-field">
            <label htmlFor="resume-text">或粘贴简历正文</label>
            <textarea
              id="resume-text"
              rows={4}
              maxLength={resumeTextLimit}
              value={text}
              disabled={busy || disabled}
              onChange={(event) => {
                setText(event.target.value);
                setFile(null);
                fileInput.current.value = "";
                clearDraft();
              }}
            />
          </div>
          <div className="memory-actions">
            <button className="memory-primary" type="submit" disabled={busy || disabled || (!file && !text.trim())}>
              {busy ? (
                <>
                  <LoaderCircle className="resume-parse-spinner" size={14} aria-hidden="true" />
                  正在解析
                </>
              ) : (
                "解析简历"
              )}
            </button>
            {busy && (
              <button
                type="button"
                onClick={() => {
                  const controller = pending.current;
                  pending.current = null;
                  controller?.abort();
                  setBusy(false);
                  setStatus("已取消解析。");
                }}
              >
                取消
              </button>
            )}
          </div>
          <p className="resume-import-hint">点击解析后，简历文字会发送给问径配置的 AI 服务。可先移除不想分享的内容。</p>
        </form>
        {status && (
          <p className="resume-import-hint" role="status">
            {status}
          </p>
        )}
        {error && (
          <p className="memory-error" role="alert">
            {error}
          </p>
        )}
        {draft.length > 0 && (
          <fieldset className="resume-draft">
            <legend>选择要保存的记录</legend>
            {draft.map((entry, index) => (
              <label className="resume-draft-entry" key={index}>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={entry.selected}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setDraft((current) =>
                      current.map((item, i) => (i === index ? { ...item, selected: checked } : item)),
                    );
                    setError("");
                  }}
                />
                <span>
                  <strong>{entry.section}</strong> {entry.text}
                  <small>原文 · {entry.evidence}</small>
                </span>
              </label>
            ))}
            <div className="memory-actions">
              <button type="button" className="memory-primary" onClick={save} disabled={disabled || !selected.length}>
                保存 {selected.length} 条到记忆
              </button>
              <button type="button" onClick={clearDraft}>
                丢弃草稿
              </button>
            </div>
          </fieldset>
        )}
      </div>
    </section>
  );
}
