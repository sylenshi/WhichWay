import { useEffect, useRef, useState } from "react";
import { entryLimit, memorySections } from "../lib/memory-config.js";
import { reviewedChanges, reviewRows } from "../lib/memory-review.js";
import { requestOrchestration } from "../lib/orchestrate.js";
import { MemoryDialog } from "./MemoryDialog.jsx";

const labels = { remove: "删除", replace: "更新", add: "新增" };

export function MemoryReview({ entries, changes, onClose, onConfirm, busy, revision }) {
  const [rows, setRows] = useState(() => reviewRows(entries, changes));
  const pending = useRef(null);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => () => pending.current?.abort(), []);
  const compare = async () => {
    const controller = new AbortController();
    pending.current = controller;
    setChecking(true);
    setNotice("");
    const describe = (item) => (item.section + " · " + item.text).slice(0, 240);
    try {
      const result = await requestOrchestration(
        {
          revision: String(revision),
          workspace: {},
          trigger: { type: "memory-compare", existing: entries.map(describe), candidates: rows.map(describe) },
        },
        AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
      );
      if (controller.signal.aborted) return;
      if (result.revision !== String(revision) || !Array.isArray(result.matches)) throw new Error();
      const matches = new Map(result.matches.map((item) => [item.candidate, item]));
      const all = [...entries, ...rows];
      setRows(
        rows.map((row, i) => {
          const found = matches.get(entries.length + i);
          if (!found || !all[found.against] || row.note === "内容重复") return row;
          const { text, section } = all[found.against];
          const id = entries[found.against]?.id;
          return {
            ...row,
            id: undefined,
            operation: "add",
            selected: false,
            match: { id, text, section },
            note: "AI 提示 · 可能" + found.relation,
          };
        }),
      );
      setNotice("AI 提示 " + matches.size + " 处相似或冲突，请核对后选择。");
    } catch {
      if (!controller.signal.aborted) setNotice("AI 比对未完成，可继续手动核对。");
    } finally {
      setChecking(false);
    }
  };
  const update = (index, fields) =>
    setRows((list) => list.map((row, i) => (index === i ? { ...row, ...fields } : row)));
  const { edits, error } = reviewedChanges(entries, rows);
  return (
    <MemoryDialog title="核对记忆变更" onClose={onClose} className="memory-import-dialog">
      <p className="memory-help">只保存勾选的变更。相似和冲突项默认跳过，可修改后新增或更新已有记录。</p>
      {changes.every((change) => change.operation === "add") && rows.length + entries.length > 1 && (
        <div className="memory-actions memory-compare">
          <button type="button" disabled={checking || busy} onClick={compare}>
            {checking ? "正在比对…" : "AI 语义查重"}
          </button>
          <small>可选，会将新旧记忆各前 240 字发送给 AI，消耗积分。{notice}</small>
        </div>
      )}
      <div className="memory-review-list" inert={checking}>
        {rows.map((row, i) => (
          <div className="memory-review-row" key={i}>
            <div className="memory-row-tools">
              <label>
                <input
                  type="checkbox"
                  checked={row.selected}
                  disabled={busy}
                  onChange={(e) => update(i, { selected: e.target.checked })}
                />
                {labels[row.operation]} · {i + 1}
              </label>
              {row.operation !== "remove" && (
                <select
                  aria-label={"分类 " + (i + 1)}
                  value={row.section}
                  onChange={(e) => update(i, { section: e.target.value })}
                >
                  {memorySections.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              )}
              {row.date && <small>{row.date}</small>}
            </div>
            {row.old && <p>原记录 · {row.old.text}</p>}
            {row.note && (
              <p className="memory-note">
                {row.note}
                {row.match && " · " + row.match.text}
              </p>
            )}
            {!row.old && row.match?.id && row.note !== "内容重复" && (
              <label>
                <input
                  type="checkbox"
                  checked={row.operation === "replace"}
                  onChange={(e) =>
                    update(i, {
                      operation: e.target.checked ? "replace" : "add",
                      id: e.target.checked ? row.match.id : undefined,
                      selected: true,
                    })
                  }
                />
                用本条更新上方记录
              </label>
            )}
            {row.operation !== "remove" && (
              <textarea
                rows={2}
                maxLength={entryLimit}
                value={row.text}
                aria-label={"记忆正文 " + (i + 1)}
                placeholder="填写记忆内容"
                onChange={(e) => update(i, { text: e.target.value, selected: true, checked: false })}
              />
            )}
            {row.evidence && <blockquote>简历原文 · {row.evidence}</blockquote>}
            {row.warning && (
              <label className="memory-note">
                <input
                  type="checkbox"
                  checked={!!row.checked}
                  onChange={(e) => update(i, { checked: e.target.checked })}
                />
                {row.warning} 我已核对
              </label>
            )}
          </div>
        ))}
      </div>
      {error && (
        <p className="memory-error" role="alert">
          {error}
        </p>
      )}
      <footer className="confirmation-actions memory-actions">
        <button type="button" onClick={onClose} disabled={busy}>
          取消
        </button>
        <button
          type="button"
          className="memory-primary"
          disabled={checking || busy || !edits?.length}
          onClick={() => onConfirm(edits)}
        >
          确认保存 {edits?.length || 0} 项
        </button>
      </footer>
    </MemoryDialog>
  );
}
