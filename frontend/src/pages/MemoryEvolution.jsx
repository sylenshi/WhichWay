import { useEffect, useRef, useState } from "react";
import { toast } from "@heroui/react";
import { ArrowUp, Brain, List, LoaderCircle, Upload } from "lucide-react";
import { entryLimit, memoryImportPrompt, memoryLimit } from "../lib/memory-config.js";
import { MemoryReview } from "../components/MemoryReview.jsx";
import { origins, memoryEditInput, readMemoryImport } from "../lib/memory-profile.js";
import { ResumeImport } from "../documents/ResumeImport.jsx";
import { orchestrationErrorMessage, requestOrchestration } from "../lib/orchestrate.js";
import thinkingArt from "../assets/memory-thinking.webp";
import { MemoryDialog } from "../components/MemoryDialog.jsx";

function MemoryImport({ onClose, onImport }) {
  const [raw, setRaw] = useState("");
  const [error, setError] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(memoryImportPrompt);
      toast.success("已复制提示词");
    } catch {
      setError("无法访问剪贴板，请选中提示词复制。");
    }
  };
  const submit = (event) => {
    event.preventDefault();
    const entries = readMemoryImport(raw);
    if (!entries.length) {
      setError("请粘贴至少一条记忆。");
      return;
    }
    if (entries.length > memoryLimit || entries.some(({ text }) => text.length > entryLimit)) {
      setError(`一次可导入最多 ${memoryLimit} 条记忆，每条不超过 ${entryLimit} 字。`);
      return;
    }
    onImport(entries);
  };
  return (
    <MemoryDialog title="导入其他记忆" onClose={onClose} className="memory-import-dialog">
      <form onSubmit={submit}>
        <section className="memory-import-step">
          <header>
            <span className="memory-step-number">1</span>
            <h3>复制提示词到其他 AI 工具</h3>
            <button type="button" className="memory-primary" onClick={copy}>
              复制
            </button>
          </header>
          <pre tabIndex={0} aria-label="导入提示词">
            {memoryImportPrompt}
          </pre>
        </section>
        <section className="memory-import-step">
          <header>
            <span className="memory-step-number">2</span>
            <label htmlFor="memory-import-content">把整理结果粘贴到问径</label>
          </header>
          <textarea
            id="memory-import-content"
            aria-label="在此粘贴你的记忆"
            placeholder="在此粘贴你的记忆"
            value={raw}
            maxLength={memoryLimit * (entryLimit + 20)}
            onChange={(event) => {
              setRaw(event.target.value);
              setError("");
            }}
          />
        </section>
        {error && (
          <p className="memory-error" role="alert">
            {error}
          </p>
        )}
        <footer className="confirmation-actions memory-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="memory-primary" disabled={!raw.trim()}>
            预览导入
          </button>
        </footer>
      </form>
    </MemoryDialog>
  );
}

export function MemoryEvolution({ profile, navigation, onUpdate }) {
  const [dialog, setDialog] = useState("");
  const [parsing, setParsing] = useState(false);
  const [review, setReview] = useState(null);
  const [undo, setUndo] = useState(null);
  const [editing, setEditing] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const pendingRef = useRef(null);
  const profileRef = useRef(profile);
  const fieldRef = useRef(null);
  const titleRef = useRef(null);
  const entries = profile.entries;
  profileRef.current = profile;

  useEffect(
    () => () => {
      const pending = pendingRef.current;
      pendingRef.current = null;
      pending?.abort();
    },
    [],
  );

  useEffect(() => {
    titleRef.current.scrollIntoView({ block: "start" });
  }, [navigation]);

  const toggleEdit = () => {
    setEditing(!editing);
    setInstruction("");
    setMessage("");
    if (!editing) requestAnimationFrame(() => fieldRef.current?.focus({ preventScroll: true }));
  };
  const preview = (changes, done) => {
    setDialog("");
    setReview({ changes, done, revision: profileRef.current.revision });
  };
  const importEntries = (items, done) =>
    preview(
      items.map((item) => ({ ...item, operation: "add" })),
      done,
    );
  const change = async (operation, payload = {}) => {
    if (busy) return;
    if (
      (review && review.revision !== profile.revision) ||
      (operation === "undo" && undo.revision !== profile.revision)
    ) {
      toast.danger("记忆已经变更，请重新操作。");
      setReview(null);
      return;
    }
    setBusy(true);
    setDialog("");
    setReview(null);
    setMessage("");
    try {
      const saved = await onUpdate({ operation, revision: profile.revision, ...payload });
      if (!saved) {
        setUndo(null);
        toast.danger("未能确认保存，请检查账号保存提示。");
        return;
      }
      setUndo(operation === "edit" ? { entries, revision: profile.revision + 1 } : null);
      review?.done?.();
      setInstruction("");
      toast.success(
        operation === "reset"
          ? "记忆已重置"
          : operation === "undo"
            ? "已撤销上次变更"
            : "已保存 " + payload.edits.length + " 项变更",
      );
    } catch {
      toast.danger("保存失败，请检查网络或重新加载。");
    } finally {
      setBusy(false);
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    const text = instruction.trim();
    if (!text || parsing || pendingRef.current) return;
    const controller = new AbortController();
    const revision = String(profile.revision);
    pendingRef.current = controller;
    setBusy(true);
    setMessage("");
    try {
      const result = await requestOrchestration(
        {
          revision,
          trigger: { type: "memory-edit", instruction: text, entries: memoryEditInput(entries) },
          workspace: {},
        },
        AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
      );
      if (pendingRef.current !== controller) return;
      if (result.revision !== revision || !Array.isArray(result.memoryEdits))
        throw new Error("这次没有收到有效的记忆更新，请重试。");
      const edits = result.memoryEdits;
      if (!edits.length) {
        setMessage(result.note || "请说明要添加、修改或删除哪一条记忆。");
        return;
      }
      const removals = new Set(edits.filter(({ operation }) => operation === "remove").map(({ id }) => id));
      if (
        entries.length > 1 &&
        entries.every(({ id }) => removals.has(id)) &&
        !edits.some(({ operation }) => operation === "add")
      ) {
        setMessage("请使用「重置」清空全部个人画像。");
        return;
      }
      if (String(profileRef.current.revision) !== revision) {
        setMessage("记忆已在这次更新期间发生变化，这次没有写入。请按当前内容重试。");
        return;
      }
      preview(edits.map((edit) => ({ ...edit, origin: "assistant" })));
    } catch (error) {
      if (pendingRef.current === controller) setMessage(orchestrationErrorMessage(error));
    } finally {
      if (pendingRef.current === controller) {
        pendingRef.current = null;
        setBusy(false);
      }
    }
  };

  return (
    <section className="memory-evolution" aria-labelledby="memory-evolution-title">
      <header className="memory-page-header">
        <h1 ref={titleRef} id="memory-evolution-title">
          <Brain size={20} strokeWidth={1.75} aria-hidden="true" />
          记忆偏好
        </h1>
      </header>
      <section className="memory-section memory-personal" aria-labelledby="personal-memories-title">
        <header className="memory-section-header">
          <div>
            <h2 id="personal-memories-title">
              <span className="memory-section-icon">
                <List size={18} aria-hidden="true" />
              </span>
              我的记忆
            </h2>
            <p>共 {entries.length} 条记忆</p>
          </div>
          <img className="memory-header-character" src={thinkingArt} alt="" />
        </header>
        <div className="memory-panel memory-management" inert={parsing}>
          <div className="memory-actions memory-management-actions">
            {undo?.revision === profile.revision && (
              <button type="button" disabled={busy} onClick={() => change("undo", { entries: undo.entries })}>
                撤销上次变更
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => preview([{ operation: "add", section: "偏好", text: "", origin: "manual" }])}
            >
              手动添加
            </button>
            {!!entries.length && (
              <button type="button" className="memory-reset-action" disabled={busy} onClick={() => setDialog("reset")}>
                重置
              </button>
            )}
            <button type="button" disabled={busy} onClick={toggleEdit} aria-expanded={editing}>
              {editing ? "取消" : "AI 编辑"}
            </button>
            <button type="button" className="memory-primary" disabled={busy} onClick={() => setDialog("import")}>
              <Upload size={14} aria-hidden="true" />
              导入
            </button>
          </div>
          {entries.length ? (
            <ul className="memory-entries" aria-label="已保存的记忆" aria-busy={busy}>
              {entries.map(({ id, date, text, section, origin, evidence, modified }) => (
                <li key={id}>
                  <span className="memory-entry-section">{section}</span>
                  <div className="memory-entry-text">
                    {text}
                    <div className="memory-meta">
                      {evidence ? (
                        <details>
                          <summary>简历 · 查看脱敏原文{modified && " · 已修改"}</summary>
                          <blockquote>{evidence}</blockquote>
                        </details>
                      ) : (
                        <span>
                          {origins[origin] || "来源未记录"}
                          {modified && " · 已修改"}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => preview([{ operation: "replace", id, section, text, evidence }])}
                      >
                        编辑
                      </button>
                      <button type="button" disabled={busy} onClick={() => preview([{ operation: "remove", id }])}>
                        删除
                      </button>
                    </div>
                  </div>
                  {date && <time dateTime={date}>{date}</time>}
                </li>
              ))}
            </ul>
          ) : (
            <div className="memory-empty">
              <span className="memory-empty-icon">
                <Brain size={22} aria-hidden="true" />
              </span>
              <strong>还没有保存的记忆</strong>
              <p>添加你的经历或偏好，或从其他 AI 工具导入。</p>
            </div>
          )}
          {editing && (
            <form className="memory-edit" onSubmit={submit}>
              <p className="memory-help">AI 将读取现有记忆正文和编辑指令，不包含简历原文片段。核对后再保存。</p>
              {busy && (
                <div className="memory-update-status" role="status">
                  <LoaderCircle size={15} aria-hidden="true" /> 记忆正在更新
                </div>
              )}
              {message && (
                <p className="memory-error" role="status">
                  {message}
                </p>
              )}
              <div>
                <input
                  ref={fieldRef}
                  aria-label="编辑记忆指令"
                  value={instruction}
                  maxLength={2000}
                  disabled={busy}
                  placeholder={"添加或删除一条记忆，例如“以后都用中文回复”"}
                  onChange={(event) => {
                    setInstruction(event.target.value);
                    setMessage("");
                  }}
                />
                <button type="submit" aria-label="提交记忆更新" disabled={busy || !instruction.trim()}>
                  <ArrowUp size={17} />
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
      <ResumeImport onImport={importEntries} onParsing={setParsing} disabled={busy || !!review || !!dialog} />
      {dialog === "import" && <MemoryImport onClose={() => setDialog("")} onImport={importEntries} />}
      {review && (
        <MemoryReview
          revision={review.revision}
          entries={entries}
          changes={review.changes}
          busy={busy}
          onClose={() => setReview(null)}
          onConfirm={(edits) => change("edit", { edits })}
        />
      )}
      {dialog === "reset" && (
        <MemoryDialog title="重置记忆" onClose={() => setDialog("")} className="memory-reset-dialog">
          <p>确认后将清空已导入和编辑的个人画像，这个操作无法撤销。</p>
          <footer className="confirmation-actions memory-actions">
            <button type="button" autoFocus onClick={() => setDialog("")}>
              取消
            </button>
            <button
              type="button"
              className="confirmation-danger"
              onClick={() => {
                change("reset");
                setEditing(false);
                setInstruction("");
                setMessage("");
                setDialog("");
              }}
            >
              重置记忆
            </button>
          </footer>
        </MemoryDialog>
      )}
    </section>
  );
}
