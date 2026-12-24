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
} from "./resume-config.js";

import exploringArt from "../assets/resume-exploring.webp";

const uploadTypes = new Map([
  ["pdf", resumePdfType],
  ["docx", resumeDocxType],
]);

export function ResumeImport({ onImport, onParsing, disabled = false }) {
  const fileInput = useRef(null);
  const pending = useRef(null);
  const [file, setFile] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(
    () => () => {
      const controller = pending.current;
      pending.current = null;
      controller?.abort();
    },
    [],
  );

  function clearDraft() {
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
    onParsing?.(true);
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
      if (result.entries.length) {
        onImport(
          result.entries.map((item) => ({ ...item, origin: "resume" })),
          () => {
            setText("");
            setFile(null);
            if (fileInput.current) fileInput.current.value = "";
          },
        );
      } else setStatus("没有提取到可核对的经历、项目、教育背景或技能。");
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
        onParsing?.(false);
      }
    }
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
                  onParsing?.(false);
                  setStatus("已取消解析。");
                }}
              >
                取消
              </button>
            )}
          </div>
          <p className="resume-import-hint">
            系统会遮蔽可识别的联系方式和证件号，再将文字发送给 AI。请先移除其他隐私。保存记忆会保留对应脱敏片段。
          </p>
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
      </div>
    </section>
  );
}
