import { useState } from "react";
import { Brain } from "lucide-react";
import { entryLimit } from "../lib/memory-config.js";
import { memorySettings, selectMemory } from "../lib/decision-memory.js";
import { MemoryDialog } from "./MemoryDialog.jsx";

export function DecisionMemory({ profile, workspace = {}, message, onChange, busy }) {
  const [draft, setDraft] = useState(null);
  if (!profile?.entries?.length || workspace.showcase || workspace.sampleRun || workspace.archived || !onChange) return null;
  const settings = draft || memorySettings(workspace.memorySettings);
  const match = selectMemory(profile, { ...workspace, memorySettings: settings }, message);
  const selected = new Map(match.map((item) => [item.id, item]));
  const adjust = (id, mode) => {
    const next = { ...settings, corrections: { ...settings.corrections } };
    for (const key of ["included", "excluded"]) {
      next[key] = settings[key].filter((value) => value !== id);
      if (mode === key) next[key].push(id);
    }
    if (mode === "auto") delete next.corrections[id];
    setDraft(next);
  };
  const close = () => setDraft(null);
  return (
    <>
      <button
        type="button"
        className="decision-memory-trigger"
        disabled={busy}
        onClick={() => setDraft(settings)}
        aria-haspopup="dialog"
      >
        <Brain size={14} />
        {settings.disabled ? "记忆已关闭" : "本次参考 · " + selected.size}
      </button>
      {draft && (
        <MemoryDialog title="本次决策的记忆" onClose={close} className="memory-import-dialog">
          <label className="memory-toggle">
            <input
              type="checkbox"
              checked={!settings.disabled}
              onChange={(e) => setDraft({ ...settings, disabled: !e.target.checked })}
            />
            自动匹配相关记忆
          </label>
          <p className="memory-help">只影响本次决策的后续请求，不改动长期记忆或已发出的内容。未匹配的条目不会发送。</p>
          {!settings.disabled && (
            <div className="memory-review-list">
              {profile.entries.map(({ id, section, text, date }) => {
                const item = selected.get(id);
                const corrected = Object.hasOwn(settings.corrections, id);
                const mode = settings.excluded.includes(id)
                  ? "excluded"
                  : settings.included.includes(id)
                    ? "included"
                    : "auto";
                return (
                  <div key={id} className="memory-review-row">
                    <div className="memory-row-tools">
                      <strong>
                        {section} ·{" "}
                        {item ? (item.check ? "待核实" : "本次参考") : mode === "excluded" ? "已排除" : "未选入"}
                      </strong>
                      {date && <time>{date}</time>}
                      <select
                        aria-label={"使用方式 " + text.slice(0, 20)}
                        value={mode}
                        onChange={(e) => adjust(id, e.target.value)}
                      >
                        <option value="auto">自动匹配</option>
                        <option value="included">优先参考</option>
                        <option value="excluded">本次排除</option>
                      </select>
                    </div>
                    <p>{text}</p>
                    {mode !== "excluded" && (
                      <details open={corrected || undefined}>
                        <summary>仅本次纠正</summary>
                        <textarea
                          aria-label="本次纠正内容"
                          rows={2}
                          maxLength={entryLimit}
                          placeholder="填写本次实际条件，清空可恢复原文"
                          value={corrected ? settings.corrections[id] : ""}
                          onChange={(e) => {
                            const corrections = { ...settings.corrections };
                            if (e.target.value.trim()) corrections[id] = e.target.value;
                            else delete corrections[id];
                            setDraft({ ...settings, corrections });
                          }}
                        />
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <footer className="confirmation-actions memory-actions">
            <button type="button" onClick={close}>
              取消
            </button>
            <button
              type="button"
              className="memory-primary"
              onClick={() => {
                onChange(settings);
                close();
              }}
            >
              {settings.disabled ? "本次关闭" : "应用 · " + selected.size + " 条"}
            </button>
          </footer>
        </MemoryDialog>
      )}
    </>
  );
}
